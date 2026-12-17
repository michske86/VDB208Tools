import { DurableObject } from "cloudflare:workers";
import { handleReports, initReports, isDay } from "../meldingen/storage.mjs";
import { handleFollowup, initFollowup } from "../meldingen/followup.mjs";
import { nextRecurringDeadline, recurrenceLabels } from "./date.mjs";

const SESSION_SECONDS = 12 * 60 * 60;
const TASK_FIELDS = "id, title, assignee, done, version, deadline, recurrence";
const COMPLETED_PAGE_SIZE = 40;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const encoder = new TextEncoder();

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function body(request, maxBytes = 2048) {
  try {
    if (!request.body) return null;
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let size = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch {
    return null;
  }
}

async function signingKey(secret, use) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [use]);
}

async function createSession(secret) {
  const expiry = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const message = expiry + "." + crypto.randomUUID();
  const signature = await crypto.subtle.sign("HMAC", await signingKey(secret, "sign"), encoder.encode(message));
  const hex = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, "0")).join("");
  return { token: message + "." + hex, expiry };
}

async function validSession(request, secret) {
  const token = request.headers.get("Authorization") || "";
  const parts = token.match(/^Bearer (\d{10})\.([a-f0-9-]{36})\.([a-f0-9]{64})$/);
  if (!parts) return false;
  const [, expiry, nonce, hex] = parts;
  if (!uuid.test(nonce) || Number(expiry) <= Math.floor(Date.now() / 1000)) return false;
  const signature = fromHex(hex);
  return crypto.subtle.verify("HMAC", await signingKey(secret, "verify"), signature, encoder.encode(expiry + "." + nonce));
}

function fromHex(hex) {
  return Uint8Array.from(hex.match(/../g), byte => parseInt(byte, 16));
}

const hash = value => crypto.subtle.digest("SHA-256", encoder.encode(value));

async function sameCode(attempt, secret) {
  const [presented, expected] = await Promise.all([hash(attempt), hash(secret)]);
  return crypto.subtle.timingSafeEqual(presented, expected);
}

async function adminLogin(request, digest, secret) {
  if (!secret) return json({ message: "Admin-aanmelding is tijdelijk niet beschikbaar." }, 503);
  const input = await body(request);
  if (typeof input?.code !== "string" || input.code.length > 128 ||
      !crypto.subtle.timingSafeEqual(await hash(input.code), fromHex(digest))) {
    return json({ message: "Dat wachtwoord klopt niet." }, 401);
  }
  return json(await createSession(secret));
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== env.APP_ORIGIN) return json({ error: "origin" }, 403);
    const headers = {
      "Access-Control-Allow-Origin": env.APP_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Vary": "Origin",
      "Cache-Control": "no-store"
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });

    const path = new URL(request.url).pathname;
    let response;
    try {
      const management = path.startsWith("/management/");
      const adminDigest = env.ADMIN_PASSWORD_SHA256;
      const adminSecret = env.SESSION_SECRET && /^[a-f0-9]{64}$/.test(adminDigest || "")
        ? env.SESSION_SECRET + ":admin:" + adminDigest : null;
      const schemaRequest = path === "/management/meldingstypes" && ["GET", "POST"].includes(request.method);
      const publicReportRequest = (request.method === "GET" &&
        (["/meldingen/types", "/meldingen/open-count"].includes(path) || /^\/meldingen\/types\/[a-z0-9][a-z0-9-]{0,63}$/.test(path))) ||
        (path === "/meldingen" && request.method === "POST");
      const taskRequest = (path === "/tasks" && (request.method === "GET" || request.method === "POST")) ||
        (request.method === "PATCH" && path.startsWith("/tasks/") && uuid.test(path.slice("/tasks/".length)));
      const code = management ? env.MANAGEMENT_CODE : env.TEAM_CODE;
      const secret = management ? env.SESSION_SECRET + ":management:" + code : env.SESSION_SECRET;
      if (path === "/admin/session" && request.method === "POST") {
        response = await adminLogin(request, adminDigest, adminSecret);
      } else if (taskRequest || publicReportRequest || (schemaRequest && adminSecret && await validSession(request, adminSecret))) {
        const storage = env.TASKS.get(env.TASKS.idFromName("diest-208"));
        response = await storage.fetch(request);
      } else if (!env.SESSION_SECRET || !code) {
        response = json({ error: "configuration" }, 503);
      } else if (path === (management ? "/management/session" : "/session") && request.method === "POST") {
        const input = await body(request);
        if (typeof input?.code !== "string" || input.code.length > 128 || !await sameCode(input.code.trim(), code)) {
          response = json({ error: "code" }, 401);
        } else {
          response = json(await createSession(secret));
        }
      } else if (!await validSession(request, secret)) {
        response = json({ error: "session" }, 401);
      } else if (path === "/management/overurenlog" && request.method === "GET") {
        const params = new URL(request.url).searchParams;
        const from = params.get("from");
        const to = params.get("to");
        const after = Number(params.get("after"));
        if ((from && !isDay(from)) || (to && !isDay(to)) || (from && to && from > to) ||
            !Number.isSafeInteger(after) || after < 0) {
          response = json({ message: "Controleer de datums en probeer opnieuw." }, 400);
        } else {
          response = json(await env.OVERTIME_AUDIT.list({ from, to, after }));
        }
      } else {
        const storage = env.TASKS.get(env.TASKS.idFromName("diest-208"));
        response = await storage.fetch(request);
      }
    } catch {
      response = json({ error: "service" }, 502);
    }
    const result = new Response(response.body, response);
    for (const [name, value] of Object.entries(headers)) result.headers.set(name, value);
    return result;
  }
};

function taskFields(data) {
  if (typeof data?.title !== "string" || typeof data?.assignee !== "string" || typeof data?.done !== "boolean") return null;
  const title = data.title.trim();
  const assignee = data.assignee.trim();
  if (!title || title.length > 180 || assignee.length > 60) return null;
  const { deadline } = data;
  if (deadline !== undefined && deadline !== null && deadline !== "" && !isDay(deadline)) return null;
  const recurrence = data.recurrence;
  if (recurrence !== undefined && recurrence !== "" && (typeof recurrence !== "string" || !Object.hasOwn(recurrenceLabels, recurrence))) return null;
  return { title, assignee, done: Number(data.done), deadline: deadline === undefined ? undefined : deadline || null, recurrence };
}

export class StoreTasks extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.overtime = env.OVERTIME_AUDIT;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS tasks (" +
      "id TEXT PRIMARY KEY, title TEXT NOT NULL, assignee TEXT NOT NULL, done INTEGER NOT NULL, " +
      "version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, deadline TEXT, completed_at INTEGER)"
    );
    const columns = new Set(this.sql.exec("PRAGMA table_info(tasks)").toArray().map(column => column.name));
    if (!columns.has("deadline")) this.sql.exec("ALTER TABLE tasks ADD COLUMN deadline TEXT");
    if (!columns.has("completed_at")) this.sql.exec("ALTER TABLE tasks ADD COLUMN completed_at INTEGER");
    if (!columns.has("recurrence")) this.sql.exec("ALTER TABLE tasks ADD COLUMN recurrence TEXT NOT NULL DEFAULT ''");
    if (!columns.has("recurrence_anchor")) this.sql.exec("ALTER TABLE tasks ADD COLUMN recurrence_anchor INTEGER");
    if (!columns.has("next_id")) this.sql.exec("ALTER TABLE tasks ADD COLUMN next_id TEXT");
  }

  task(id) {
    return this.sql.exec("SELECT " + TASK_FIELDS + " FROM tasks WHERE id = ?", id).toArray()[0];
  }

  insertTask(id, fields, now, anchor = null) {
    this.sql.exec("INSERT INTO tasks (id, title, assignee, done, created_at, deadline, completed_at, recurrence, recurrence_anchor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, fields.title, fields.assignee, fields.done, now, fields.deadline, fields.done ? now : null, fields.recurrence, anchor);
  }

  scheduleNext(task, now) {
    if (!task.recurrence) return null;
    const deadline = nextRecurringDeadline(task.deadline, task.recurrence, now, task.recurrence_anchor);
    if (!isDay(deadline)) throw new Error("Ongeldige herhaalde deadline");
    const id = crypto.randomUUID();
    this.insertTask(id, { ...task, done: 0, deadline }, now, task.recurrence_anchor);
    this.sql.exec("UPDATE tasks SET next_id = ? WHERE id = ?", id, task.id);
    return this.task(id);
  }

  async taskFromReport(request) {
    const id = new URL(request.url).pathname.split("/").at(-2);
    const input = await body(request);
    const fields = taskFields({ ...input, done: false, recurrence: "" });
    if (!uuid.test(id) || !fields) return json({ message: "Controleer de taakgegevens." }, 400);
    return this.ctx.storage.transactionSync(() => {
      const existing = this.sql.exec("SELECT task_id FROM report_tasks WHERE report_id = ?", id).toArray()[0];
      if (existing) return json({ task: this.task(existing.task_id) });
      const report = this.sql.exec("SELECT id FROM reports WHERE id = ? AND done_at IS NULL", id).toArray()[0];
      if (!report) return json({ message: "Deze melding is intussen afgewerkt of werd niet gevonden." }, 409);
      const taskId = crypto.randomUUID();
      this.insertTask(taskId, { ...fields, deadline: fields.deadline ?? null }, Date.now());
      this.sql.exec("INSERT INTO report_tasks (report_id, task_id) VALUES (?, ?)", id, taskId);
      return json({ task: this.task(taskId) }, 201);
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/management/afgewerkte-taken" && request.method === "GET") {
      const offset = Number(url.searchParams.get("offset") || 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) return json({ message: "Ongeldige pagina." }, 400);
      const tasks = this.sql.exec(
        "SELECT id, title, assignee, deadline, completed_at AS completedAt FROM tasks WHERE done = 1 " +
        "ORDER BY completed_at DESC, created_at DESC, id LIMIT ? OFFSET ?", COMPLETED_PAGE_SIZE + 1, offset
      ).toArray();
      return json({ tasks: tasks.slice(0, COMPLETED_PAGE_SIZE), more: tasks.length > COMPLETED_PAGE_SIZE });
    }
    if (path === "/meldingen" || path.startsWith("/meldingen/") || path.startsWith("/management/")) {
      if (!this.reportsReady) {
        initReports(this.sql);
        initFollowup(this.sql);
        this.reportsReady = true;
      }
      if (request.method === "POST" && /^\/management\/meldingen\/[^/]+\/task$/.test(path)) return this.taskFromReport(request);
      if (path === "/management/opvolging") return handleFollowup(request, this.sql, this.overtime, json, body);
      return handleReports(request, this.sql, json, body);
    }
    if (path === "/tasks" && request.method === "GET") {
      const tasks = this.sql.exec("SELECT " + TASK_FIELDS + " FROM tasks ORDER BY done, created_at DESC, id").toArray();
      return json({ tasks });
    }
    if (path === "/tasks" && request.method === "POST") {
      const data = await body(request);
      const fields = taskFields(data);
      if (!fields || typeof data.id !== "string" || !uuid.test(data.id)) return json({ error: "fields" }, 400);
      fields.deadline ??= null;
      fields.recurrence ??= "";
      if (fields.recurrence && !fields.deadline) return json({ error: "deadline" }, 400);
      return this.ctx.storage.transactionSync(() => {
        const previous = this.task(data.id);
        if (previous) {
          if (previous.title !== fields.title || previous.assignee !== fields.assignee || previous.done !== fields.done ||
              previous.deadline !== fields.deadline || previous.recurrence !== fields.recurrence) {
            return json({ error: "conflict", task: previous }, 409);
          }
          const { next_id } = this.sql.exec("SELECT next_id FROM tasks WHERE id = ?", data.id).one();
          return json({ task: previous, nextTask: next_id ? this.task(next_id) : null }, 201);
        }
        const now = Date.now();
        const anchor = fields.recurrence === "monthly" ? Number(fields.deadline.slice(-2)) : null;
        this.insertTask(data.id, fields, now, anchor);
        const nextTask = fields.done ? this.scheduleNext({ ...fields, id: data.id, recurrence_anchor: anchor }, now) : null;
        return json({ task: this.task(data.id), nextTask }, 201);
      });
    }
    if (request.method === "PATCH" && path.startsWith("/tasks/")) {
      const id = path.slice("/tasks/".length);
      const data = await body(request);
      const fields = taskFields(data);
      if (!uuid.test(id) || !fields || !Number.isSafeInteger(data.version) || data.version < 1) return json({ error: "fields" }, 400);
      return this.ctx.storage.transactionSync(() => {
        const current = this.sql.exec("SELECT * FROM tasks WHERE id = ?", id).toArray()[0];
        if (!current || current.version !== data.version) return json({ error: "conflict", task: this.task(id) }, 409);
        const deadline = fields.deadline === undefined ? current.deadline : fields.deadline;
        const recurrence = fields.recurrence ?? current.recurrence;
        if (recurrence && !deadline) return json({ error: "deadline" }, 400);
        const anchor = recurrence === "monthly"
          ? (current.recurrence === recurrence && current.deadline === deadline ? current.recurrence_anchor : Number(deadline.slice(-2)))
          : null;
        const reopening = current.done && !fields.done;
        let removedTaskId = null;
        if (reopening && current.next_id) {
          const next = this.task(current.next_id);
          if (!next || next.done || next.version !== 1) return json({ error: "successor-changed" }, 409);
          this.sql.exec("DELETE FROM tasks WHERE id = ?", next.id);
          removedTaskId = next.id;
        }
        const now = Date.now();
        const completedAt = fields.done ? (current.done ? current.completed_at : now) : null;
        this.sql.exec("UPDATE tasks SET title = ?, assignee = ?, done = ?, deadline = ?, recurrence = ?, recurrence_anchor = ?, completed_at = ?, next_id = ?, version = version + 1 WHERE id = ?",
          fields.title, fields.assignee, fields.done, deadline, recurrence, anchor, completedAt, reopening ? null : current.next_id, id);
        const nextTask = !current.done && fields.done ? this.scheduleNext({ id, ...fields, deadline, recurrence, recurrence_anchor: anchor }, now) : null;
        return json({ task: this.task(id), nextTask, removedTaskId });
      });
    }
    return json({ error: "path" }, 404);
  }
}
