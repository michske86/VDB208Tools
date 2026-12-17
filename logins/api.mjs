import { DurableObject } from "cloudflare:workers";

const encode = value => new TextEncoder().encode(value);
const digest = async value => new Uint8Array(await crypto.subtle.digest("SHA-256", encode(value)));
const base64 = bytes => btoa(String.fromCharCode(...bytes));
const unbase64 = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));
const sessionDuration = 15 * 60_000;
const attemptWindow = 5 * 60_000;
const sessionRequired = "Ontgrendel Logins opnieuw.";
const invalid = "Vul platform, login en wachtwoord in.";
const unavailable = "Logins is tijdelijk niet beschikbaar. Probeer opnieuw.";
const notFound = "Deze login is niet meer beschikbaar.";
const changed = "Deze login is intussen gewijzigd. Open de login opnieuw.";
const idPattern = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";

function json(data, status = 200) {
  return Response.json(data, { status, headers: {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  } });
}

const error = (message, status) => json({ message }, status);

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
      if (size > 24_000) {
        await reader.cancel();
        return null;
      }
      value += decoder.decode(chunk, { stream: true });
    }
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== env.APP_ORIGIN) return error("Deze herkomst is niet toegestaan.", 403);
    const cors = {
      "Access-Control-Allow-Origin": env.APP_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Vary": "Origin"
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    let response;
    try {
      if (!env.ACCESS_PASSWORD || unbase64(env.CREDENTIALS_KEY ?? "").length !== 32) {
        response = error(unavailable, 503);
      } else {
        response = await env.LOGINS.get(env.LOGINS.idFromName("diest-208")).fetch(request);
      }
    } catch (issue) {
      console.error("Logins API:", issue.name);
      response = error(unavailable, 503);
    }
    const result = new Response(response.body, response);
    for (const [header, value] of Object.entries(cors)) result.headers.set(header, value);
    return result;
  }
};

const listFields = "id, platform, login, notes, revision";

function credentialFields(input) {
  if (!input || typeof input.platform !== "string" || typeof input.login !== "string" ||
      typeof input.password !== "string" || typeof input.notes !== "string") return null;
  const platform = input.platform.trim();
  const login = input.login.trim();
  if (!platform || platform.length > 120 || !login || login.length > 300 ||
      !input.password || input.password.length > 500 || input.notes.length > 2000 ||
      /[\r\n]/.test(platform + login + input.password)) return null;
  return { platform, login, password: input.password, notes: input.notes.trim() };
}

export class LoginStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.key = crypto.subtle.importKey("raw", unbase64(env.CREDENTIALS_KEY), "AES-GCM", false, ["encrypt", "decrypt"]);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS credentials (
        id TEXT PRIMARY KEY, platform TEXT NOT NULL, login TEXT NOT NULL, notes TEXT NOT NULL,
        nonce TEXT NOT NULL, ciphertext TEXT NOT NULL, revision TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS attempts (
        key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL
      );
    `);
  }

  async unlock(request) {
    const input = await readInput(request);
    if (typeof input?.password !== "string" || !input.password || input.password.length > 200) {
      return error("Vul het toegangswachtwoord in.", 400);
    }
    const client = "ip:" + (request.headers.get("CF-Connecting-IP") ?? "local");
    const now = Date.now();
    this.sql.exec("DELETE FROM attempts WHERE expires <= ?", now);
    for (const [key, limit] of [[client, 10], ["total", 100]]) {
      const attempt = this.sql.exec("SELECT count FROM attempts WHERE key = ?", key).toArray()[0];
      if (attempt?.count >= limit) return error("Te veel pogingen. Probeer over enkele minuten opnieuw.", 429);
    }
    for (const key of [client, "total"]) {
      this.sql.exec(`INSERT INTO attempts VALUES (?, 1, ?)
        ON CONFLICT(key) DO UPDATE SET count = count + 1`, key, now + attemptWindow);
    }
    const [provided, expected] = await Promise.all([digest(input.password), digest(this.env.ACCESS_PASSWORD)]);
    let mismatch = 0;
    for (let index = 0; index < expected.length; index++) mismatch |= provided[index] ^ expected[index];
    if (mismatch) return error("Fout wachtwoord. Probeer opnieuw.", 401);

    const token = base64(crypto.getRandomValues(new Uint8Array(32)));
    const tokenHash = base64(await digest(token));
    const expires = Date.now() + sessionDuration;
    this.sql.exec("DELETE FROM sessions WHERE expires <= ?", now);
    this.sql.exec("INSERT INTO sessions VALUES (?, ?)", tokenHash, expires);
    return json({ token, duration: sessionDuration });
  }

  list() {
    return json(this.sql.exec("SELECT " + listFields + " FROM credentials").toArray());
  }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    const method = request.method;
    if (pathname === "/session" && method === "POST") return this.unlock(request);

    const authorization = request.headers.get("Authorization");
    const token = authorization?.match(/^Bearer ([A-Za-z0-9+/]{43}=)$/)?.[1];
    if (!token) return error(sessionRequired, 401);
    const tokenHash = base64(await digest(token));
    if (!this.sql.exec("SELECT 1 FROM sessions WHERE token = ? AND expires > ?", tokenHash, Date.now()).toArray().length) {
      return error(sessionRequired, 401);
    }
    if (pathname === "/session" && method === "DELETE") {
      this.sql.exec("DELETE FROM sessions WHERE token = ?", tokenHash);
      return json({ ok: true });
    }
    if (pathname === "/credentials" && method === "GET") return this.list();
    const match = pathname.match(new RegExp(`^/credentials/(${idPattern})(/password)?$`));
    if (!match) return error(notFound, 404);
    const [, id, passwordPath] = match;
    if (passwordPath) return method === "GET" ? this.password(id) : error(notFound, 404);
    if (method === "PUT") return this.save(id, await readInput(request));
    if (method === "DELETE") {
      const input = await readInput(request);
      if (!input?.revision) return error(changed, 409);
      const result = this.sql.exec("DELETE FROM credentials WHERE id = ? AND revision = ?", id, input.revision);
      return result.rowsWritten ? this.list() : error(changed, 409);
    }
    return error(notFound, 404);
  }

  async password(id) {
    const row = this.sql.exec("SELECT nonce, ciphertext, revision FROM credentials WHERE id = ?", id).toArray()[0];
    if (!row) return error(notFound, 404);
    const plaintext = await crypto.subtle.decrypt({
      name: "AES-GCM", iv: unbase64(row.nonce), additionalData: encode(id)
    }, await this.key, unbase64(row.ciphertext));
    return json({ password: new TextDecoder().decode(plaintext), revision: row.revision });
  }

  async save(id, input) {
    const fields = credentialFields(input);
    if (!fields || !(input.revision === null || typeof input.revision === "string")) return error(invalid, 400);
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({
      name: "AES-GCM", iv: nonce, additionalData: encode(id)
    }, await this.key, encode(fields.password));
    const revision = crypto.randomUUID();
    const values = [fields.platform, fields.login, fields.notes, base64(nonce), base64(new Uint8Array(ciphertext)), revision];
    if (input.revision === null) {
      this.sql.exec("INSERT OR IGNORE INTO credentials VALUES (?, ?, ?, ?, ?, ?, ?)", id, ...values);
      return this.list();
    }
    const result = this.sql.exec(`
      UPDATE credentials SET platform = ?, login = ?, notes = ?, nonce = ?, ciphertext = ?, revision = ?
      WHERE id = ? AND revision = ?`, ...values, id, input.revision);
    return result.rowsWritten ? this.list() : error(changed, 409);
  }
}
