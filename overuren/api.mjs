import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const validId = value => typeof value === "string" && uuid.test(value);
const encoder = new TextEncoder();
const adminDuration = 30 * 60;
const invalid = "Controleer de ingevulde gegevens.";
const missing = "Deze personeelskaart is niet beschikbaar.";

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function error(message, status) {
  return json({ message }, status);
}

async function readInput(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let value = "";
  try {
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) return JSON.parse(value + decoder.decode());
      size += chunk.length;
      if (size > 4096) {
        await reader.cancel();
        return null;
      }
      value += decoder.decode(chunk, { stream: true });
    }
  } catch {
    return null;
  }
}

const digest = value => crypto.subtle.digest("SHA-256", encoder.encode(value));
const hex = buffer => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, "0")).join("");
const unhex = value => Uint8Array.from(value.match(/../g), byte => parseInt(byte, 16));
const nowSeconds = () => Math.floor(Date.now() / 1000);

function signingKey(env) {
  return crypto.subtle.importKey("raw", encoder.encode(env.SESSION_SECRET + ":admin:" + env.ADMIN_PASSWORD), {
    name: "HMAC", hash: "SHA-256"
  }, false, ["sign", "verify"]);
}

async function adminSession(env) {
  const message = (nowSeconds() + adminDuration) + "." + crypto.randomUUID();
  const signature = await crypto.subtle.sign("HMAC", await signingKey(env), encoder.encode(message));
  return message + "." + hex(signature);
}

async function permitted(env, header) {
  const match = header?.match(/^Bearer (\d{10})\.([a-f0-9-]{36})\.([a-f0-9]{64})$/);
  if (!match || !uuid.test(match[2]) || Number(match[1]) <= nowSeconds()) return false;
  return crypto.subtle.verify("HMAC", await signingKey(env), unhex(match[3]), encoder.encode(match[1] + "." + match[2]));
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== env.APP_ORIGIN) return error("Deze herkomst is niet toegestaan.", 403);
    const cors = {
      "Access-Control-Allow-Origin": env.APP_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "X-Admin-Session, Content-Type",
      "Vary": "Origin"
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    let response;
    try {
      const path = new URL(request.url).pathname;
      const adminPath = path.startsWith("/admin/");
      const adminLogin = path === "/admin/session" && request.method === "POST";
      if (adminPath && (!env.SESSION_SECRET || !env.ADMIN_PASSWORD)) {
        response = error("De adminmodule is tijdelijk niet beschikbaar.", 503);
      } else if (adminPath && !adminLogin && !await permitted(env, request.headers.get("X-Admin-Session"))) {
        response = error("Open de adminmodule opnieuw.", 403);
      } else {
        const ledger = env.OVERTIME.get(env.OVERTIME.idFromName("diest-208"));
        response = await ledger.fetch(request);
      }
    } catch (issue) {
      console.error("Overuren API:", issue.name);
      response = error("Overuren is tijdelijk niet beschikbaar. Probeer opnieuw.", 503);
    }
    const result = new Response(response.body, response);
    for (const [header, value] of Object.entries(cors)) result.headers.set(header, value);
    return result;
  }
};

const overview = `SELECT p.id, p.name, p.archived_at, COALESCE(SUM(m.minutes), 0) AS balance
  FROM people AS p LEFT JOIN movements AS m ON m.person = p.id`;

export class OvertimeAudit extends WorkerEntrypoint {
  list(query) {
    const ledger = this.env.OVERTIME.get(this.env.OVERTIME.idFromName("diest-208"));
    return ledger.listAudit(query);
  }

  entry(sequence) {
    const ledger = this.env.OVERTIME.get(this.env.OVERTIME.idFromName("diest-208"));
    return ledger.auditEntry(sequence);
  }
}

const brusselsHour = new Intl.DateTimeFormat("nl-BE", {
  timeZone: "Europe/Brussels", hour: "2-digit", hourCycle: "h23"
});

function brusselsMidnight(day, next = false) {
  const utc = Date.parse(day + "T00:00:00Z") + (next ? 86_400_000 : 0);
  return utc - Number(brusselsHour.format(utc)) * 3_600_000;
}

export class OvertimeLedger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, name TEXT NOT NULL, archived_at INTEGER);
      CREATE TABLE IF NOT EXISTS movements (
        sequence INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, person TEXT NOT NULL REFERENCES people(id),
        minutes INTEGER NOT NULL CHECK (minutes <> 0), reason TEXT NOT NULL, recorded_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS movements_person ON movements (person, sequence DESC);
      CREATE TABLE IF NOT EXISTS attempts (
        key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL
      );
    `);
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS overtime_audit (
          sequence INTEGER PRIMARY KEY,
          person_name TEXT NOT NULL,
          action TEXT NOT NULL,
          minutes INTEGER,
          reason TEXT,
          recorded_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS overtime_audit_recorded ON overtime_audit (recorded_at DESC, sequence DESC);
        CREATE TABLE IF NOT EXISTS overtime_audit_migrated (version INTEGER PRIMARY KEY);

        CREATE TRIGGER IF NOT EXISTS overtime_audit_create AFTER INSERT ON people BEGIN
          INSERT INTO overtime_audit (person_name, action, recorded_at)
          VALUES (NEW.name, 'created', CAST(unixepoch('subsec') * 1000 AS INTEGER));
        END;

        CREATE TRIGGER IF NOT EXISTS overtime_audit_booking AFTER INSERT ON movements BEGIN
          INSERT INTO overtime_audit (person_name, action, minutes, reason, recorded_at)
          SELECT name, 'booking', NEW.minutes, NEW.reason, NEW.recorded_at FROM people WHERE id = NEW.person;
        END;

        CREATE TRIGGER IF NOT EXISTS overtime_audit_archive AFTER UPDATE OF archived_at ON people
        WHEN OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL BEGIN
          INSERT INTO overtime_audit (person_name, action, recorded_at) VALUES (NEW.name, 'archived', NEW.archived_at);
        END;

        CREATE TRIGGER IF NOT EXISTS overtime_audit_delete AFTER DELETE ON people BEGIN
          INSERT INTO overtime_audit (person_name, action, recorded_at)
          VALUES (OLD.name, 'deleted', CAST(unixepoch('subsec') * 1000 AS INTEGER));
        END;
      `);
      if (this.sql.exec("INSERT OR IGNORE INTO overtime_audit_migrated VALUES (1) RETURNING version").toArray().length) {
        this.sql.exec(`
          INSERT INTO overtime_audit (person_name, action, minutes, reason, recorded_at)
          SELECT p.name, 'booking', m.minutes, m.reason, m.recorded_at
          FROM movements AS m JOIN people AS p ON p.id = m.person ORDER BY m.sequence;
          INSERT INTO overtime_audit (person_name, action, recorded_at)
          SELECT name, 'archived', archived_at FROM people WHERE archived_at IS NOT NULL;
        `);
      }
    });
  }

  auditEntry(sequence) {
    return this.sql.exec(
      "SELECT sequence, person_name, action, minutes, reason, recorded_at FROM overtime_audit WHERE sequence = ?",
      sequence
    ).toArray()[0] ?? null;
  }

  listAudit({ from, to, after }) {
    const cursor = after && this.sql.exec(
      "SELECT sequence, recorded_at FROM overtime_audit WHERE sequence = ?", after
    ).toArray()[0];
    const conditions = [];
    const args = [];
    if (from) {
      conditions.push("recorded_at >= ?");
      args.push(brusselsMidnight(from));
    }
    if (to) {
      conditions.push("recorded_at < ?");
      args.push(brusselsMidnight(to, true));
    }
    if (cursor) {
      conditions.push("(recorded_at, sequence) < (?, ?)");
      args.push(cursor.recorded_at, cursor.sequence);
    }
    const where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";
    const pageSize = 40;
    const rows = this.sql.exec(
      "SELECT sequence, person_name, action, minutes, reason, recorded_at FROM overtime_audit" + where +
      " ORDER BY recorded_at DESC, sequence DESC LIMIT ?", ...args, pageSize + 1
    ).toArray();
    const events = rows.slice(0, pageSize);
    return { events, next: rows.length > pageSize ? events.at(-1).sequence : null };
  }

  async login(request) {
    const input = await readInput(request);
    if (typeof input?.code !== "string" || !input.code || input.code.length > 200) return error(invalid, 400);
    const key = "admin:" + (request.headers.get("CF-Connecting-IP") || "local");
    const time = nowSeconds();
    this.sql.exec("DELETE FROM attempts WHERE expires <= ?", time);
    const attempt = this.sql.exec(`INSERT INTO attempts VALUES (?, 1, ?)
      ON CONFLICT(key) DO UPDATE SET count = MIN(count + 1, 9) RETURNING count`, key, time + 900).one();
    if (attempt.count > 8) return error("Te veel aanmeldpogingen. Probeer over een kwartier opnieuw.", 429);
    const [received, expected] = await Promise.all([digest(input.code), digest(this.env.ADMIN_PASSWORD)]);
    if (!crypto.subtle.timingSafeEqual(received, expected)) return error("Deze code klopt niet.", 400);
    this.sql.exec("DELETE FROM attempts WHERE key = ?", key);
    return json({ token: await adminSession(this.env) });
  }

  people(archived) {
    const filter = archived ? "IS NOT NULL" : "IS NULL";
    return this.sql.exec(overview + ` WHERE p.archived_at ${filter} GROUP BY p.id`).toArray();
  }

  card(id, archived) {
    const filter = archived ? "IS NOT NULL" : "IS NULL";
    const person = this.sql.exec(overview + ` WHERE p.id = ? AND p.archived_at ${filter} GROUP BY p.id`, id).toArray()[0];
    if (!person) return error(missing, 404);
    const movements = this.sql.exec(
      "SELECT minutes, reason, recorded_at FROM movements WHERE person = ? ORDER BY sequence DESC", id
    ).toArray();
    return json({ person, movements });
  }

  async addPerson(request) {
    const input = await readInput(request);
    const name = typeof input?.name === "string" ? input.name.trim().replace(/\s+/gu, " ") : "";
    if (!name || name.length > 100 || !validId(input?.id)) return error(invalid, 400);
    const person = this.sql.exec("SELECT name FROM people WHERE id = ?", input.id).toArray()[0];
    if (person) return person.name === name ? json({ id: input.id }) : error("Er is een conflict. Probeer opnieuw.", 409);
    this.sql.exec("INSERT INTO people (id, name) VALUES (?, ?)", input.id, name);
    return json({ id: input.id }, 201);
  }

  async addMovement(request, id) {
    const input = await readInput(request);
    const reason = typeof input?.reason === "string" ? input.reason.trim() : "";
    const minutes = input?.minutes;
    if (!validId(input?.id) || !Number.isInteger(minutes) || minutes === 0 ||
        Math.abs(minutes) > 999 * 60 + 59 || !reason || reason.length > 500) return error(invalid, 400);
    const previous = this.sql.exec("SELECT person, minutes, reason FROM movements WHERE id = ?", input.id).toArray()[0];
    if (previous) {
      if (previous.person === id && previous.minutes === minutes && previous.reason === reason) return json({ id: input.id });
      return error("Er is een conflict. Probeer opnieuw.", 409);
    }
    const changed = this.sql.exec(`INSERT INTO movements (id, person, minutes, reason, recorded_at)
      SELECT ?, id, ?, ?, ? FROM people WHERE id = ? AND archived_at IS NULL RETURNING id`,
      input.id, minutes, reason, Date.now(), id).toArray();
    return changed.length ? json({ id: input.id }, 201) : error(missing, 404);
  }

  deleteArchivedPerson(id) {
    return this.ctx.storage.transactionSync(() => {
      const person = this.sql.exec("SELECT archived_at FROM people WHERE id = ?", id).toArray()[0];
      if (person?.archived_at === null) return error("Archiveer dit personeelslid eerst.", 409);
      if (person) {
        this.sql.exec("DELETE FROM movements WHERE person = ?", id);
        this.sql.exec("DELETE FROM people WHERE id = ?", id);
      }
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    });
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    const method = request.method;
    if (path === "/admin/session" && method === "POST") return this.login(request);
    if (path === "/people" && method === "GET") {
      const people = this.people(false);
      return json({ people, balance: people.reduce((sum, person) => sum + person.balance, 0) });
    }
    if (path === "/admin/people" && method === "POST") return this.addPerson(request);
    if (path === "/admin/people" && method === "GET") return json({ people: this.people(true) });
    const match = path.match(/^(\/admin)?\/people\/([a-f0-9-]+)(?:\/(movements|archive))?$/);
    if (!match || !uuid.test(match[2])) return error(missing, 404);
    const [, admin, id, action] = match;
    if (method === "GET" && !action) return this.card(id, Boolean(admin));
    if (admin && method === "DELETE" && !action) return this.deleteArchivedPerson(id);
    if (!admin && method === "POST" && action === "movements") return this.addMovement(request, id);
    if (admin && method === "POST" && action === "archive") {
      const person = this.sql.exec("UPDATE people SET archived_at = COALESCE(archived_at, ?) WHERE id = ? RETURNING id", Date.now(), id).toArray()[0];
      return person ? json(person) : error(missing, 404);
    }
    return error(missing, 404);
  }
}
