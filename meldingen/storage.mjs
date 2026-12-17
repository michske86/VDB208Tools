import { initialTypes, fieldTypes, optionsFor, matches } from "./schema.mjs";

const dateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Brussels", dateStyle: "short" });
const keyPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const reportId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
const isText = (value, limit) => typeof value === "string" && value.trim().length > 0 && value.length <= limit;
export const isDay = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

function validRule(rule, fields) {
  return isRecord(rule) && optionsFor(fields.get(rule.field)).includes(rule.value);
}

function checkTypes(types) {
  if (!Array.isArray(types) || types.length > 30) return "Gebruik maximaal 30 meldingstypes.";
  const ids = new Set();
  for (const type of types) {
    if (!isRecord(type) || typeof type.id !== "string" || !keyPattern.test(type.id) || ids.has(type.id) ||
        !isText(type.name, 80) || typeof type.enabled !== "boolean") return "Controleer de naam van elk meldingstype.";
    ids.add(type.id);
    if (!Array.isArray(type.fields) || type.fields.length > 30 || (type.enabled && !type.fields.length)) {
      return type.name + ": gebruik 1 tot 30 vragen voor een actief type.";
    }
    const seen = new Map();
    for (const field of type.fields) {
      if (!isRecord(field) || typeof field.id !== "string" || !keyPattern.test(field.id) || seen.has(field.id) ||
          !isText(field.label, 150) || !Object.hasOwn(fieldTypes, field.kind) || typeof field.required !== "boolean") {
        return type.name + ": controleer de vragen.";
      }
      if (field.kind === "choice" && (!Array.isArray(field.options) || field.options.length < 2 ||
          field.options.length > 25 || new Set(field.options).size !== field.options.length ||
          field.options.some(option => !isText(option, 100)))) return field.label + ": geef 2 tot 25 unieke opties op.";
      if (field.when && !validRule(field.when, seen)) {
        return field.label + ": kies een bestaand antwoord uit een eerdere vraag.";
      }
      seen.set(field.id, field);
    }
    if (type.infoWhen && !validRule(type.infoWhen, seen)) return type.name + ": controleer de regel voor Ter info.";
  }
  return "";
}

function normalizeValue(field, value) {
  if (value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length)) return undefined;
  switch (field.kind) {
    case "text":
    case "textarea": {
      if (typeof value !== "string" || value.length > (field.kind === "text" ? 180 : 3000)) throw new Error();
      return value.trim() || undefined;
    }
    case "choice":
    case "yesno":
      if (!optionsFor(field).includes(value)) throw new Error();
      return value;
    case "number":
      if (!Number.isSafeInteger(value) || value < 1 || value > 999999) throw new Error();
      return value;
    case "money":
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 9999999 ||
          Math.abs(Math.round(value * 100) - value * 100) > 0.00001) throw new Error();
      return value;
    case "date":
      if (!isDay(value)) throw new Error();
      return value;
    case "products":
      if (!Array.isArray(value) || value.length > 30) throw new Error();
      return value.map(product => {
        if (!isRecord(product) || !isText(product.codic, 60) || !Number.isSafeInteger(product.aantal) ||
            product.aantal < 1 || product.aantal > 999999 || (product.datum && !isDay(product.datum))) throw new Error();
        return { codic: product.codic.trim(), aantal: product.aantal, datum: product.datum || "" };
      });
    default:
      throw new Error();
  }
}

function snapshot(type, input) {
  const values = Object.create(null);
  const answers = [];
  for (const field of type.fields) {
    if (!matches(field.when, values)) continue;
    let value;
    try {
      value = normalizeValue(field, input[field.id]);
    } catch {
      return { error: "Controleer het antwoord bij ‘" + field.label + "’." };
    }
    if (value === undefined) {
      if (field.required) return { error: "Vul ‘" + field.label + "’ in." };
      continue;
    }
    values[field.id] = value;
    answers.push({ label: field.label, kind: field.kind, value });
  }
  return { answers, contact: typeof values.contact === "string" ? values.contact : "",
    informational: Boolean(type.infoWhen && matches(type.infoWhen, values)) };
}

export function unpackReport(row) {
  return { id: row.id, typeId: row.type_id, category: row.category, submittedAt: row.created_at,
    contact: row.contact, informational: Boolean(row.informational), answers: JSON.parse(row.answers),
    doneAt: row.done_at, comment: row.comment };
}

export function initReports(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS report_schema (id INTEGER PRIMARY KEY, version INTEGER NOT NULL, schema TEXT NOT NULL)");
  sql.exec("INSERT OR IGNORE INTO report_schema (id, version, schema) VALUES (1, 1, ?)", JSON.stringify(initialTypes));
  sql.exec("CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, type_id TEXT NOT NULL, category TEXT NOT NULL, contact TEXT NOT NULL, " +
    "informational INTEGER NOT NULL, answers TEXT NOT NULL, request_data TEXT NOT NULL, created_at INTEGER NOT NULL, local_date TEXT NOT NULL, " +
    "done_at INTEGER, comment TEXT NOT NULL DEFAULT '')");
  sql.exec("CREATE INDEX IF NOT EXISTS reports_recent ON reports (done_at, created_at, id)");
}

export async function handleReports(request, sql, json, body) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const schema = () => {
    const row = sql.exec("SELECT version, schema FROM report_schema WHERE id = 1").one();
    return { version: row.version, types: JSON.parse(row.schema) };
  };

  if (path === "/meldingen/open-count" && method === "GET") {
    const { count } = sql.exec("SELECT COUNT(*) AS count FROM reports WHERE done_at IS NULL AND informational = 0").one();
    return json({ count });
  }
  if (path === "/meldingen/types" && method === "GET") {
    return json({ types: schema().types.filter(type => type.enabled).map(({ id, name }) => ({ id, name })) });
  }
  if (path.startsWith("/meldingen/types/") && method === "GET") {
    const { version, types } = schema();
    const type = types.find(item => item.enabled && item.id === path.slice("/meldingen/types/".length));
    return type ? json({ version, type }) : json({ message: "Dit meldingstype is niet meer beschikbaar." }, 404);
  }
  if (path === "/meldingen" && method === "POST") {
    const input = await body(request, 96 * 1024);
    if (!isRecord(input) || typeof input.id !== "string" || !reportId.test(input.id) ||
        typeof input.typeId !== "string" || !isRecord(input.answers)) return json({ message: "Controleer de melding." }, 400);
    const requestData = JSON.stringify([input.typeId, input.version, input.answers]);
    const old = sql.exec("SELECT request_data FROM reports WHERE id = ?", input.id).toArray()[0];
    if (old) return old.request_data === requestData
      ? json({ id: input.id }, 201) : json({ message: "Deze melding is al opgeslagen." }, 409);
    const { version, types } = schema();
    const type = types.find(item => item.id === input.typeId && item.enabled);
    if (!type || version !== input.version) return json({ message: "Het formulier is gewijzigd. Open het opnieuw om de laatste vragen te zien." }, 409);
    const submitted = snapshot(type, input.answers);
    if (submitted.error) return json({ message: submitted.error }, 400);
    const now = Date.now();
    sql.exec("INSERT INTO reports (id, type_id, category, contact, informational, answers, request_data, created_at, local_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      input.id, type.id, type.name, submitted.contact, Number(submitted.informational), JSON.stringify(submitted.answers), requestData, now, dateFormat.format(now));
    return json({ id: input.id }, 201);
  }
  if (path === "/management/meldingstypes" && method === "GET") return json(schema());
  if (path === "/management/meldingstypes" && method === "POST") {
    const input = await body(request, 512 * 1024);
    if (!Number.isSafeInteger(input?.version)) return json({ message: "Het formulier kon niet worden opgeslagen." }, 400);
    const message = checkTypes(input.types);
    if (message) return json({ message }, 400);
    const changed = sql.exec("UPDATE report_schema SET schema = ?, version = version + 1 WHERE id = 1 AND version = ? RETURNING version",
      JSON.stringify(input.types), input.version).toArray()[0];
    return changed ? json(schema()) : json({ message: "Iemand heeft de types intussen gewijzigd. Laad de laatste versie voor je opnieuw publiceert." }, 409);
  }
  if (path === "/management/meldingen" && method === "GET") {
    const status = url.searchParams.get("status");
    const conditions = [status === "archive" ? "done_at IS NOT NULL" : "done_at IS NULL"];
    const values = [];
    if (status === "info") conditions.push("informational = 1");
    else if (status !== "archive") conditions.push("informational = 0");
    const type = url.searchParams.get("type");
    if (type) { conditions.push("type_id = ?"); values.push(type); }
    for (const [param, operator] of [["from", ">="], ["to", "<="]]) {
      const day = url.searchParams.get(param);
      if (day && !isDay(day)) return json({ message: "Controleer de datumfilter." }, 400);
      if (day) { conditions.push("local_date " + operator + " ?"); values.push(day); }
    }
    const offset = Number(url.searchParams.get("offset") || 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) return json({ message: "Ongeldige pagina." }, 400);
    const rows = sql.exec("SELECT * FROM reports WHERE " + conditions.join(" AND ") +
      " ORDER BY created_at DESC, id LIMIT 41 OFFSET ?", ...values, offset).toArray();
    const types = new Map(sql.exec("SELECT type_id, category FROM reports GROUP BY type_id ORDER BY category").toArray()
      .map(row => [row.type_id, row.category]));
    for (const item of schema().types) types.set(item.id, item.name);
    return json({ reports: rows.slice(0, 40).map(unpackReport), more: rows.length > 40,
      types: [...types].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "nl-BE")) });
  }
  if (method === "PATCH" && /^\/management\/meldingen\/[^/]+$/.test(path)) {
    const id = path.split("/").at(-1);
    const input = await body(request, 16 * 1024);
    if (!reportId.test(id) || typeof input?.comment !== "string" || input.comment.length > 2000) {
      return json({ message: "Controleer de afhandelopmerking." }, 400);
    }
    const changed = sql.exec("UPDATE reports SET done_at = ?, comment = ? WHERE id = ? AND done_at IS NULL RETURNING *",
      Date.now(), input.comment.trim(), id).toArray()[0];
    return changed ? json({ report: unpackReport(changed) }) : json({ message: "Deze melding is intussen afgehandeld of kan niet meer worden geopend." }, 409);
  }
  return json({ message: "Onbekende actie." }, 404);
}
