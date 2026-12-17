import { DurableObject } from "cloudflare:workers";
import { handleReports, initReports, isDay } from "../meldingen/storage.mjs";
import { handleFollowup, initFollowup } from "../meldingen/followup.mjs";

const SESSION_SECONDS = 12 * 60 * 60;
const TASK_FIELDS = "id, title, assignee, done, version, deadline";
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
  return { title, assignee, done: Number(data.done), deadline: deadline === undefined ? undefined : deadline || null };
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
  }

  task(id) {
    return this.sql.exec("SELECT " + TASK_FIELDS + " FROM tasks WHERE id = ?", id).toArray()[0];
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
      const now = Date.now();
      this.sql.exec(
        "INSERT INTO tasks (id, title, assignee, done, created_at, deadline, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
        data.id, fields.title, fields.assignee, fields.done, now, fields.deadline ?? null, fields.done ? now : null
      );
      const task = this.task(data.id);
      if (task.title !== fields.title || task.assignee !== fields.assignee || task.done !== fields.done ||
          (fields.deadline !== undefined && task.deadline !== fields.deadline)) {
        return json({ error: "conflict", task }, 409);
      }
      return json({ task }, 201);
    }
    if (request.method === "PATCH" && path.startsWith("/tasks/")) {
      const id = path.slice("/tasks/".length);
      const data = await body(request);
      const fields = taskFields(data);
      if (!uuid.test(id) || !fields || !Number.isSafeInteger(data.version) || data.version < 1) return json({ error: "fields" }, 400);
      const changed = this.sql.exec(
        "UPDATE tasks SET title = ?, assignee = ?, done = ?, " +
        "deadline = CASE WHEN ? THEN ? ELSE deadline END, " +
        "completed_at = CASE WHEN ? = 0 THEN NULL WHEN done = 0 THEN ? ELSE completed_at END, " +
        "version = version + 1 WHERE id = ? AND version = ? RETURNING " + TASK_FIELDS,
        fields.title, fields.assignee, fields.done, Number(fields.deadline !== undefined), fields.deadline ?? null,
        fields.done, Date.now(), id, data.version
      ).toArray()[0];
      if (!changed) return json({ error: "conflict", task: this.task(id) }, 409);
      return json({ task: changed });
    }
    return json({ error: "path" }, 404);
  }
}
