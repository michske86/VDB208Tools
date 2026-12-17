import { unpackReport } from "./storage.mjs";

const taskId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const taskColumns = "tasks.id, tasks.title, tasks.assignee, tasks.deadline, tasks.created_at, tasks.completed_at, tasks.recurrence, report_tasks.report_id";
const taskJoin = " FROM tasks LEFT JOIN report_tasks ON report_tasks.task_id = tasks.id";

export function initFollowup(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS report_tasks (report_id TEXT PRIMARY KEY, task_id TEXT NOT NULL UNIQUE)");
  sql.exec(`CREATE TABLE IF NOT EXISTS followup_done (
    source TEXT NOT NULL, item_key TEXT NOT NULL, snapshot TEXT NOT NULL,
    done_at INTEGER NOT NULL, comment TEXT NOT NULL,
    PRIMARY KEY (source, item_key)
  )`);
}

function taskKey(task) {
  return task.id + "/" + (task.completed_at ?? "legacy");
}

async function listOvertime(overtime) {
  const events = [];
  let after = null;
  do {
    const page = await overtime.list({ after });
    events.push(...page.events);
    after = page.next;
  } while (after !== null);
  return events;
}

export async function handleFollowup(request, sql, overtime, json, body) {
  if (request.method === "GET") {
    const [audit, overtimeUnavailable] = await listOvertime(overtime)
      .then(events => [events, false], () => [[], true]);
    const archived = sql.exec("SELECT * FROM followup_done").toArray().map(row => ({
      source: row.source, key: row.item_key, item: JSON.parse(row.snapshot), doneAt: row.done_at, comment: row.comment
    }));
    const done = new Set(archived.map(entry => entry.source + "/" + entry.key));
    const tasks = sql.exec("SELECT " + taskColumns + taskJoin + " WHERE tasks.done = 1").toArray()
      .filter(task => !done.has("task/" + taskKey(task)));
    const events = audit.filter(event => !done.has("overtime/" + event.sequence));
    const reports = sql.exec("SELECT reports.*, tasks.id AS task_id, tasks.title AS task_title, tasks.done AS task_done FROM reports LEFT JOIN report_tasks ON report_tasks.report_id = reports.id LEFT JOIN tasks ON tasks.id = report_tasks.task_id")
      .toArray().map(row => ({ ...unpackReport(row), linkedTask: row.task_id ? { id: row.task_id, title: row.task_title, done: Boolean(row.task_done) } : null }));
    return json({ reports, tasks, events, archived, overtimeUnavailable });
  }

  if (request.method !== "PATCH") return json({ message: "Onbekende actie." }, 405);
  const input = await body(request, 16 * 1024);
  if (!input || typeof input.comment !== "string" || input.comment.length > 2000) {
    return json({ message: "Controleer de afhandelopmerking." }, 400);
  }

  const { source } = input;
  let item;
  let key;
  if (source === "task" && typeof input.id === "string" && taskId.test(input.id) &&
      (input.completedAt === null || Number.isSafeInteger(input.completedAt))) {
    item = sql.exec("SELECT " + taskColumns + taskJoin + " WHERE tasks.id = ? AND tasks.done = 1 AND tasks.completed_at IS ?",
      input.id, input.completedAt).toArray()[0];
    if (item) key = taskKey(item);
  } else if (source === "overtime" && Number.isSafeInteger(input.id) && input.id > 0) {
    item = await overtime.entry(input.id);
    key = String(input.id);
  } else {
    return json({ message: "Ongeldige melding." }, 400);
  }

  if (!item) return json({ message: "Deze melding is intussen gewijzigd. Vernieuw het overzicht." }, 409);
  const doneAt = Date.now();
  const comment = input.comment.trim();
  const saved = sql.exec(
    "INSERT OR IGNORE INTO followup_done (source, item_key, snapshot, done_at, comment) VALUES (?, ?, ?, ?, ?) RETURNING done_at",
    source, key, JSON.stringify(item), doneAt, comment
  ).toArray()[0];
  return saved ? json({ doneAt, comment }) : json({ message: "Deze melding is intussen al afgewerkt." }, 409);
}
