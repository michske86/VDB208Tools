import { DurableObject } from "cloudflare:workers";
import { handleReports, initReports } from "../meldingen/storage.mjs";

const SESSION_SECONDS = 12 * 60 * 60;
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
        (path === "/meldingen/types" || /^\/meldingen\/types\/[a-z0-9][a-z0-9-]{0,63}$/.test(path))) ||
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
  return { title, assignee, done: Number(data.done) };
}

export class StoreTasks extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS tasks (" +
      "id TEXT PRIMARY KEY, title TEXT NOT NULL, assignee TEXT NOT NULL, done INTEGER NOT NULL, " +
      "version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)"
    );
  }

  task(id) {
    return this.sql.exec("SELECT id, title, assignee, done, version FROM tasks WHERE id = ?", id).toArray()[0];
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/meldingen" || path.startsWith("/meldingen/") || path.startsWith("/management/")) {
      if (!this.reportsReady) {
        initReports(this.sql);
        this.reportsReady = true;
      }
      return handleReports(request, this.sql, json, body);
    }
    if (path === "/tasks" && request.method === "GET") {
      const tasks = this.sql.exec("SELECT id, title, assignee, done, version FROM tasks ORDER BY done, created_at DESC, id").toArray();
      return json({ tasks });
    }
    if (path === "/tasks" && request.method === "POST") {
      const data = await body(request);
      const fields = taskFields(data);
      if (!fields || typeof data.id !== "string" || !uuid.test(data.id)) return json({ error: "fields" }, 400);
      this.sql.exec(
        "INSERT INTO tasks (id, title, assignee, done, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
        data.id, fields.title, fields.assignee, fields.done, Date.now()
      );
      const task = this.task(data.id);
      if (task.title !== fields.title || task.assignee !== fields.assignee || task.done !== fields.done) {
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
        "UPDATE tasks SET title = ?, assignee = ?, done = ?, version = version + 1 WHERE id = ? AND version = ? RETURNING id, title, assignee, done, version",
        fields.title, fields.assignee, fields.done, id, data.version
      ).toArray()[0];
      if (!changed) return json({ error: "conflict", task: this.task(id) }, 409);
      return json({ task: changed });
    }
    return json({ error: "path" }, 404);
  }
}
