import { $, call, dateTime, formatAnswer, labelled, managementKey, node, readSession, saveSession, sessionGate } from "./ui.mjs";
import { formatAmount } from "../overuren/shared.mjs";
import { formatTaskDate, recurrenceLabels } from "../todo/date.mjs?v=3";

const gate = $("#management-gate");
const status = $("#management-status");
const board = $("#management-board");
const list = $("#management-list");
const listStatus = $("#management-list-status");
const filterPanel = $("#management-filter-panel");
const filters = $("#management-filters");
const filterCount = $("#management-filter-count");
const tabs = $("#management-tabs");
const refresh = $("#management-refresh");

const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Brussels", dateStyle: "short" });
const month = new Intl.DateTimeFormat("nl-BE", { timeZone: "Europe/Brussels", month: "long", year: "numeric" });
const preciseTime = new Intl.DateTimeFormat("nl-BE", { timeZone: "Europe/Brussels", dateStyle: "medium", timeStyle: "medium" });
const collator = new Intl.Collator("nl-BE", { sensitivity: "base" });
const normalized = text => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

const overtimeLabels = {
  booking: "Overurenboeking",
  created: "Personeelskaart toegevoegd",
  archived: "Personeelskaart gearchiveerd",
  deleted: "Personeelskaart verwijderd"
};
const sourceLabels = { report: "Formulier", task: "To Do", overtime: "Overuren" };
const openMonths = new Map();
const drafts = new Map();
let entries = [];
let view = "open";
let requestNumber = 0;
let ready = false;
let overtimeUnavailable = false;

function formEntry(report) {
  return {
    key: "report/" + report.id, source: "report", id: report.id,
    origin: report.informational ? "info" : "open",
    category: report.category, categoryKey: "report/" + report.typeId + "/" + report.category,
    person: report.contact, at: report.submittedAt, doneAt: report.doneAt, comment: report.comment, linkedTask: report.linkedTask,
    title: report.answers.find(answer => answer.label === "Onderwerp")?.value || report.category,
    fields: report.answers.map(answer => [answer.label, formatAnswer(answer)])
  };
}

function taskEntry(task) {
  return {
    key: "task/" + task.id + "/" + (task.completed_at ?? "legacy"), source: "task", id: task.id, origin: "info",
    category: "Afgewerkte To Do", categoryKey: "task/completed", person: task.assignee,
    at: task.completed_at ?? task.created_at, completedAt: task.completed_at, legacyDate: task.completed_at === null,
    deadline: task.deadline, title: task.title, reportId: task.report_id,
    fields: [
      ...(task.deadline ? [["Deadline", formatTaskDate(task.deadline)]] : []),
      ...(recurrenceLabels[task.recurrence] ? [["Herhaling", recurrenceLabels[task.recurrence]]] : [])
    ]
  };
}

function overtimeEntry(event) {
  const category = event.action === "booking"
    ? event.minutes > 0 ? "Overuren bijgeboekt" : "Overuren afgeboekt"
    : overtimeLabels[event.action] || "Overurenwijziging";
  return {
    key: "overtime/" + event.sequence, source: "overtime", id: event.sequence, origin: "info",
    category, categoryKey: "overtime/" + (event.action === "booking" ? Math.sign(event.minutes) : event.action),
    person: event.person_name, at: event.recorded_at,
    title: event.action === "booking" ? category + " · " + formatAmount(event.minutes, true) : category,
    fields: event.reason ? [["Reden", event.reason]] : []
  };
}

function prepareEntries(data) {
  const items = [
    ...data.reports.map(formEntry),
    ...data.tasks.map(taskEntry),
    ...data.events.map(overtimeEntry),
    ...data.archived.map(entry => ({
      ...(entry.source === "task" ? taskEntry(entry.item) : overtimeEntry(entry.item)),
      doneAt: entry.doneAt, comment: entry.comment
    }))
  ];
  for (const entry of items) {
    entry.day = day.format(entry.at);
    entry.month = entry.day.slice(0, 7);
    entry.doneDay = entry.doneAt ? day.format(entry.doneAt) : "";
    entry.search = normalized([
      entry.title, entry.category, entry.person, sourceLabels[entry.source], entry.comment, entry.day,
      ...entry.fields.flat()
    ].join(" "));
  }
  return items.sort((a, b) => b.at - a.at || a.key.localeCompare(b.key));
}

function options(name, all, values) {
  const select = filters.elements[name];
  const selected = select.value;
  select.replaceChildren(new Option(all, ""), ...[...values].map(([value, label]) => new Option(label, value)));
  select.value = [...select.options].some(option => option.value === selected) ? selected : "";
}

function updateOptions() {
  const categories = new Map();
  const people = new Map();
  const months = new Map();
  for (const entry of entries) {
    categories.set(entry.categoryKey, entry.category);
    if (entry.person) people.set(normalized(entry.person), entry.person);
    if (!months.has(entry.month)) months.set(entry.month, month.format(entry.at));
  }
  const byLabel = (a, b) => collator.compare(a[1], b[1]);
  options("category", "Alle categorieën", [...categories].sort(byLabel));
  options("person", "Iedereen", [...people].sort(byLabel));
  options("month", "Alle maanden", months);
}

const archiveFilters = new Set(["origin", "comment", "doneFrom", "doneTo"]);
const dateRanges = [
  ["from", "to", "meldingsdatum"],
  ["deadlineFrom", "deadlineTo", "deadline"],
  ["doneFrom", "doneTo", "afhandeldatum"]
];

function matches(entry, values, words) {
  if (values.source && entry.source !== values.source ||
      values.category && entry.categoryKey !== values.category ||
      values.person && normalized(entry.person) !== values.person ||
      values.month && entry.month !== values.month ||
      values.from && entry.day < values.from ||
      values.to && entry.day > values.to) return false;

  if (values.deadline || values.deadlineFrom || values.deadlineTo) {
    if (entry.source !== "task" || values.deadline === "with" && !entry.deadline ||
        values.deadline === "without" && entry.deadline ||
        values.deadlineFrom && (!entry.deadline || entry.deadline < values.deadlineFrom) ||
        values.deadlineTo && (!entry.deadline || entry.deadline > values.deadlineTo)) return false;
  }
  if (entry.doneAt && (values.origin && entry.origin !== values.origin ||
      values.comment && Boolean(entry.comment) !== (values.comment === "with") ||
      values.doneFrom && entry.doneDay < values.doneFrom || values.doneTo && entry.doneDay > values.doneTo)) return false;
  return words.every(word => entry.search.includes(word));
}

function stamp(timestamp, detail = false) {
  const time = node("time", (detail ? preciseTime : dateTime).format(timestamp));
  time.dateTime = new Date(timestamp).toISOString();
  return time;
}

function linkedTaskNote(task) {
  return node("p", "To Do gekoppeld: " + task.title + (task.done ? " (afgewerkt)" : " (openstaand)"), "meld-note");
}

function renderTaskConversion(entry) {
  const box = node("details", undefined, "meld-card meld-convert-task");
  box.append(node("summary", "＋ Maak To Do"));
  const form = node("form", undefined, "meld-stack");
  const title = node("input");
  title.required = true;
  title.maxLength = 180;
  title.value = String(entry.title).slice(0, 180);
  const assignee = node("input");
  assignee.maxLength = 60;
  const deadline = node("input");
  deadline.type = "date";
  const submit = node("button", "Maak To Do", "meld-button meld-primary");
  const message = node("p", "", "meld-status");
  message.setAttribute("role", "status");
  form.append(labelled("Taaknaam", title), labelled("Wie neemt dit op?", assignee), labelled("Deadline (optioneel)", deadline), submit, message);
  box.append(form);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    const token = readSession(managementKey);
    try {
      const response = await call("/management/meldingen/" + encodeURIComponent(entry.id) + "/task", {
        token, method: "POST", data: { title: title.value, assignee: assignee.value, deadline: deadline.value || null }
      });
      if (token !== readSession(managementKey)) return;
      const task = { ...response.task, done: Boolean(response.task.done) };
      const updated = entries.find(item => item.key === entry.key) || entry;
      updated.linkedTask = task;
      requestNumber++;
      refresh.disabled = false;
      if (box.isConnected) box.replaceWith(linkedTaskNote(task));
      status.textContent = "To Do aangemaakt en gekoppeld aan deze melding.";
    } catch (error) {
      if (token !== readSession(managementKey)) return;
      if (error.status === 401) showGate("Je managementsessie is verlopen.");
      else message.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  return box;
}

function showOriginalReport(id) {
  const original = entries.find(entry => entry.source === "report" && entry.id === id);
  if (!original) return;
  filters.reset();
  selectView(original.doneAt ? "archive" : original.origin);
  const group = list.querySelector('[data-month="' + original.month + '"]');
  if (!group) return;
  group.open = true;
  requestAnimationFrame(() => {
    const selector = '[data-report-id="' + CSS.escape(id) + '"]';
    let report = group.querySelector(selector);
    const more = group.querySelector(":scope > button");
    while (!report && more && !more.hidden) {
      more.click();
      report = group.querySelector(selector);
    }
    if (report) {
      report.open = true;
      report.querySelector("summary").focus();
      report.scrollIntoView({ block: "nearest" });
    }
  });
}

function renderEntry(entry) {
  const details = node("details", undefined, "meld-card meld-entry");
  if (entry.source === "report") details.dataset.reportId = entry.id;
  const heading = node("summary");
  const label = node("span", undefined, "meld-report-title");
  const meta = [sourceLabels[entry.source]];
  if (entry.category !== entry.title && entry.source === "report") meta.push(entry.category);
  if (entry.person) meta.push(entry.person);
  label.append(node("strong", entry.title), node("small", meta.join(" · ")));
  heading.append(label, stamp(entry.at, entry.source === "overtime"));
  details.append(heading);
  if (entry.legacyDate) details.append(node("p", "Afvinkdatum onbekend · aangemaakt op de getoonde datum.", "meld-note"));
  if (entry.fields.length) {
    const responses = node("dl", undefined, "meld-answers");
    for (const [question, answer] of entry.fields) {
      const pair = node("div");
      pair.append(node("dt", question), node("dd", answer));
      responses.append(pair);
    }
    details.append(responses);
  }

  if (entry.source === "report") {
    if (entry.linkedTask) details.append(linkedTaskNote(entry.linkedTask));
    else if (!entry.doneAt) details.append(renderTaskConversion(entry));
  }
  if (entry.reportId) {
    const original = node("button", "Bekijk oorspronkelijke melding", "meld-button meld-small");
    original.type = "button";
    original.addEventListener("click", () => showOriginalReport(entry.reportId));
    details.append(original);
  }

  if (entry.doneAt) {
    const processed = node("p", "Afgewerkt op ", "meld-note");
    processed.append(stamp(entry.doneAt));
    details.append(processed);
    if (entry.comment) details.append(node("p", entry.comment, "meld-close-note"));
    return details;
  }

  const form = node("form", undefined, "meld-stack");
  const comment = node("textarea");
  comment.rows = 2;
  comment.maxLength = 2000;
  comment.value = drafts.get(entry.key) || "";
  comment.addEventListener("input", () => drafts.set(entry.key, comment.value));
  const result = node("p", "", "meld-status");
  result.setAttribute("role", "status");
  const submit = node("button", undefined, "meld-button meld-primary");
  const icon = node("span", "✓");
  icon.setAttribute("aria-hidden", "true");
  submit.append(icon, document.createTextNode(" Afgewerkt"));
  form.append(labelled("Afhandelopmerking (optioneel)", comment), submit, result);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    const token = readSession(managementKey);
    const data = { comment: comment.value };
    const route = entry.source === "report" ? "/management/meldingen/" + encodeURIComponent(entry.id) : "/management/opvolging";
    if (entry.source !== "report") Object.assign(data, { source: entry.source, id: entry.id, completedAt: entry.completedAt });
    try {
      const response = await call(route, { method: "PATCH", token, data });
      if (token !== readSession(managementKey)) return;
      drafts.delete(entry.key);
      requestNumber++;
      refresh.disabled = false;
      const updated = entries.find(item => item.key === entry.key) || entry;
      const saved = response.report || response;
      updated.doneAt = saved.doneAt;
      updated.doneDay = day.format(saved.doneAt);
      updated.comment = saved.comment;
      updated.search += " " + normalized(saved.comment);
      if (form.isConnected) tabs.querySelector("[aria-pressed=true]").focus();
      render(true);
      status.textContent = "Verplaatst naar Afgewerkte Meldingen.";
    } catch (error) {
      if (token !== readSession(managementKey)) return;
      if (error.status === 401) showGate("Je managementsessie is verlopen.");
      else result.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  details.append(form);
  return details;
}

function renderMonth(key, items, initiallyOpen) {
  const group = node("details", undefined, "meld-card meld-fold meld-month");
  group.dataset.month = key;
  const title = month.format(items[0].at);
  const heading = node("summary", undefined, "panel-heading");
  heading.append(node("span", title[0].toUpperCase() + title.slice(1) + " –"),
    node("span", items.length + (items.length === 1 ? " melding" : " meldingen"), "meld-count"));
  const body = node("div", undefined, "meld-stack meld-month-items");
  const more = node("button", "Meer meldingen laden", "meld-button meld-small");
  more.type = "button";
  let start = 0;
  function append() {
    body.append(...items.slice(start, start + 30).map(renderEntry));
    start += 30;
    more.hidden = start >= items.length;
  }
  more.addEventListener("click", append);
  group.open = initiallyOpen;
  if (group.open) append();
  const groupState = openMonths.get(view);
  group.addEventListener("toggle", () => {
    if (!group.isConnected) return;
    groupState.set(key, group.open);
    if (group.open && !start) append();
  });
  group.append(heading, body, more);
  return group;
}

function render(resetMonths = false) {
  if (!ready) return;
  const values = Object.fromEntries(new FormData(filters));
  const active = name => view === "archive" || !archiveFilters.has(name);
  for (const name of archiveFilters) if (!active(name)) delete values[name];
  const count = Object.values(values).filter(value => value.trim()).length;
  filterCount.hidden = count === 0;
  filterCount.textContent = String(count);
  const error = dateRanges.find(([start, end]) => values[start] && values[end] && values[start] > values[end]);
  if (resetMonths) openMonths.clear();
  if (!openMonths.has(view)) openMonths.set(view, new Map());
  const words = normalized(values.query).split(/\s+/).filter(Boolean);
  const filtered = error ? [] : entries.filter(entry => matches(entry, values, words));
  const groups = new Map();
  const totals = { open: 0, info: 0 };
  for (const entry of filtered) {
    const section = entry.doneAt ? "archive" : entry.origin;
    if (section !== "archive") totals[section]++;
    if (section !== view) continue;
    if (!groups.has(entry.month)) groups.set(entry.month, []);
    groups.get(entry.month).push(entry);
  }

  for (const badge of tabs.querySelectorAll("[data-count]")) {
    const partial = badge.dataset.count === "info" && overtimeUnavailable;
    badge.textContent = error ? "–" : totals[badge.dataset.count] + (partial ? "+" : "");
    badge.hidden = false;
  }
  list.replaceChildren(...[...groups].map(([key, items], index) =>
    renderMonth(key, items, openMonths.get(view).get(key) ?? index === 0)));
  listStatus.textContent = error ? "Controleer het datumbereik voor " + error[2] + "." :
    overtimeUnavailable && view !== "open" ? "Het overurenlogboek is tijdelijk niet volledig beschikbaar." :
    !groups.size ? count ? "Geen meldingen voor deze filters." : "Geen meldingen in dit overzicht." : "";
}

function showGate(message = "") {
  requestNumber++;
  saveSession(managementKey, null);
  ready = false;
  entries = [];
  drafts.clear();
  openMonths.clear();
  list.replaceChildren();
  filters.reset();
  for (const [name, title] of [["category", "Alle categorieën"], ["person", "Iedereen"], ["month", "Alle maanden"]]) {
    options(name, title, []);
  }
  for (const badge of tabs.querySelectorAll("[data-count]")) badge.hidden = true;
  filterCount.hidden = true;
  filterPanel.open = false;
  listStatus.textContent = "";
  board.hidden = true;
  gate.hidden = false;
  refresh.disabled = false;
  status.textContent = message;
}

async function load() {
  const current = ++requestNumber;
  const token = readSession(managementKey);
  refresh.disabled = true;
  status.textContent = "Meldingen laden…";
  try {
    const data = await call("/management/opvolging", { token });
    if (current !== requestNumber) return;
    entries = prepareEntries(data);
    overtimeUnavailable = data.overtimeUnavailable;
    ready = true;
    updateOptions();
    render(true);
    status.textContent = "";
  } catch (error) {
    if (current !== requestNumber) return;
    if (error.status === 401) showGate("Je managementsessie is verlopen.");
    else status.textContent = error.message;
  } finally {
    if (current === requestNumber) refresh.disabled = false;
  }
}

function showBoard() {
  gate.hidden = true;
  board.hidden = false;
  return load();
}

sessionGate(gate, status, { role: "management", onLogin: showBoard });
function selectView(next) {
  view = next;
  for (const control of tabs.querySelectorAll("button")) control.setAttribute("aria-pressed", String(control.dataset.view === view));
  for (const field of filters.querySelectorAll("[data-archive-filter]")) field.hidden = view !== "archive";
  render(true);
}

tabs.addEventListener("click", event => {
  const chosen = event.target.closest("[data-view]");
  if (chosen && view !== chosen.dataset.view) selectView(chosen.dataset.view);
});
filters.addEventListener("submit", event => event.preventDefault());
filters.addEventListener("input", () => render(true));
$("#management-filter-reset").addEventListener("click", () => {
  filters.reset();
  render(true);
});
refresh.addEventListener("click", load);
window.addEventListener("pageshow", event => { if (event.persisted && !board.hidden) load(); });
if (readSession(managementKey)) showBoard();
else showGate();
