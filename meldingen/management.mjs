import { $, call, dateTime, formatAnswer, labelled, managementKey, node, readSession, saveSession, sessionGate } from "./ui.mjs";
import { formatAmount } from "../overuren/shared.mjs";
import { formatTaskDate } from "../todo/date.mjs";

const gate = $("#management-gate");
const status = $("#management-status");
const board = $("#management-board");
const filters = $("#management-filters");
const list = $("#management-reports");
const taskList = $("#management-tasks");
const more = $("#management-more");
const tabs = $("#management-tabs");
const overtime = $("#management-overtime");
const overtimeEvents = $("#management-overtime-events");
const overtimeStatus = $("#management-overtime-status");
const overtimeMore = $("#management-overtime-more");
const overtimeType = "overtime-log";
const overtimeDateTime = new Intl.DateTimeFormat("nl-BE", {
  timeZone: "Europe/Brussels", dateStyle: "medium", timeStyle: "medium"
});
const overtimeActions = {
  created: "Personeelskaart toegevoegd",
  archived: "Personeelskaart gearchiveerd",
  deleted: "Personeelskaart verwijderd"
};
let overtimeCursor = null;
let overtimeRequest = 0;
let view = "open";
let offset = 0;
let requestNumber = 0;

function showGate(message = "") {
  requestNumber++;
  overtimeRequest++;
  overtimeEvents.replaceChildren();
  overtime.hidden = true;
  saveSession(managementKey, null);
  list.replaceChildren();
  taskList.replaceChildren();
  board.hidden = true;
  gate.hidden = false;
  status.textContent = message;
}
function showBoard() {
  gate.hidden = true;
  board.hidden = false;
  return load();
}
function renderReport(report) {
  const details = node("details", undefined, "meld-card");
  const heading = node("summary");
  const oneline = node("span", undefined, "meld-report-title");
  const subject = report.answers.find(answer => answer.label === "Onderwerp")?.value;
  oneline.append(node("strong", subject ? report.category + " · " + subject : report.category),
    node("small", dateTime.format(report.submittedAt) + (report.contact ? " · " + report.contact : "") +
      (report.informational ? " · Ter info" : "")));
  heading.append(oneline);
  const responses = node("dl", undefined, "meld-answers");
  for (const answer of report.answers) {
    const pair = node("div");
    pair.append(node("dt", answer.label), node("dd", formatAnswer(answer)));
    responses.append(pair);
  }
  details.append(heading, responses);
  if (report.doneAt) {
    details.append(node("p", "Afgehandeld op " + dateTime.format(report.doneAt), "meld-note"));
    if (report.comment) details.append(node("p", report.comment, "meld-close-note"));
    return details;
  }

  const form = node("form", undefined, "meld-stack");
  const comment = node("textarea");
  comment.rows = 2;
  comment.maxLength = 2000;
  const message = node("p", "", "meld-status");
  message.setAttribute("role", "status");
  const submit = node("button", "Afhandelen", "meld-button meld-primary");
  form.append(labelled("Afhandelopmerking (optioneel)", comment), submit, message);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await call("/management/meldingen/" + encodeURIComponent(report.id), {
        token: readSession(managementKey), method: "PATCH", data: { comment: comment.value }
      });
      if (!board.hidden) {
        await load();
        status.textContent = "Melding afgehandeld en toegevoegd aan het archief.";
      }
    } catch (error) {
      if (error.status === 401) showGate("Je managementsessie is verlopen.");
      else message.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  details.append(form);
  return details;
}

function renderTask(task) {
  const item = node("li", undefined, "meld-card");
  const metadata = [task.assignee || "Onverdeeld"];
  if (task.deadline) metadata.push("Deadline: " + formatTaskDate(task.deadline));
  metadata.push(Number.isFinite(task.completedAt) ? "Afgevinkt op " + dateTime.format(task.completedAt) : "Afvinkdatum onbekend");
  const details = node("div", undefined, "meld-report-title");
  details.append(node("strong", task.title), node("small", metadata.join(" · ")));
  item.append(details);
  return item;
}

function renderOvertimeEvent(event) {
  const item = node("li", undefined, "meld-card meld-overtime-event");
  const description = node("div", undefined, "meld-report-title");
  const change = event.action === "booking" ? formatAmount(event.minutes, true) : overtimeActions[event.action];
  description.append(node("strong", event.person_name), node("span", change));
  if (event.reason) description.append(node("small", event.reason, "meld-close-note"));
  const time = node("time", overtimeDateTime.format(event.recorded_at));
  time.dateTime = new Date(event.recorded_at).toISOString();
  item.append(description, time);
  return item;
}

async function loadOvertime(append = false) {
  const current = ++overtimeRequest;
  const query = new URLSearchParams();
  for (const name of ["from", "to"]) {
    if (filters.elements[name].value) query.set(name, filters.elements[name].value);
  }
  if (append) query.set("after", overtimeCursor);
  else {
    overtimeCursor = null;
    overtimeEvents.replaceChildren();
    overtimeMore.hidden = true;
  }
  overtimeMore.disabled = true;
  overtimeStatus.textContent = "Overurenwijzigingen laden…";
  try {
    const response = await call("/management/overurenlog?" + query, { token: readSession(managementKey) });
    if (current !== overtimeRequest) return;
    overtimeEvents.append(...response.events.map(renderOvertimeEvent));
    overtimeCursor = response.next;
    overtimeMore.hidden = !overtimeCursor;
    overtimeStatus.textContent = append || response.events.length ? "" : "Geen overurenwijzigingen voor deze selectie.";
  } catch (error) {
    if (current !== overtimeRequest) return;
    if (error.status === 401) showGate("Je managementsessie is verlopen.");
    else overtimeStatus.textContent = "Het overurenlogboek is tijdelijk niet beschikbaar.";
  } finally {
    if (current === overtimeRequest) overtimeMore.disabled = false;
  }
}

async function load(append = false) {
  const current = ++requestNumber;
  const start = append ? offset : 0;
  const taskView = view === "tasks";
  const targetList = taskView ? taskList : list;
  const select = filters.elements.type;
  const infoView = view === "info";
  const overtimeOption = [...select.options].find(option => option.value === overtimeType);
  if (infoView && !overtimeOption) select.add(new Option("Overuren", overtimeType));
  if (!infoView && overtimeOption) overtimeOption.remove();
  const onlyOvertime = select.value === overtimeType;
  filters.hidden = taskView;
  list.hidden = taskView || onlyOvertime;
  taskList.hidden = !taskView;
  const values = taskView ? new FormData() : new FormData(filters);
  overtime.hidden = !infoView || Boolean(select.value && !onlyOvertime);
  if (overtime.hidden) {
    overtimeRequest++;
    overtimeEvents.replaceChildren();
  }
  if (values.get("from") && values.get("to") && values.get("from") > values.get("to")) {
    status.textContent = "De begindatum moet voor of op de einddatum liggen.";
    list.replaceChildren();
    more.hidden = true;
    overtime.hidden = true;
    overtimeRequest++;
    return;
  }
  if (!overtime.hidden && !append) loadOvertime();
  if (onlyOvertime) {
    status.textContent = "";
    list.replaceChildren();
    more.hidden = true;
    return;
  }
  const params = new URLSearchParams(values);
  if (!taskView) params.set("status", view);
  params.set("offset", start);
  more.disabled = true;
  if (!append) {
    targetList.replaceChildren();
    more.hidden = true;
  }
  more.textContent = taskView ? "Meer taken laden" : "Meer meldingen laden";
  status.textContent = taskView ? "Afgewerkte taken laden…" : "Meldingen laden…";
  try {
    const route = taskView ? "/management/afgewerkte-taken?" : "/management/meldingen?";
    const response = await call(route + params, { token: readSession(managementKey) });
    if (current !== requestNumber) return;
    if (!taskView) {
      const chosen = select.value;
      select.replaceChildren(new Option("Alle categorieën", ""), ...response.types.map(type => new Option(type.name, type.id)));
      if (infoView) select.add(new Option("Overuren", overtimeType));
      select.value = [...select.options].some(option => option.value === chosen) ? chosen : "";
    }
    const items = taskView ? response.tasks : response.reports;
    targetList.append(...items.map(taskView ? renderTask : renderReport));
    offset = start + items.length;
    more.hidden = !response.more;
    status.textContent = append || items.length ? "" : taskView ? "Er zijn nog geen afgewerkte taken." : "Geen meldingen voor deze selectie.";
  } catch (error) {
    if (current !== requestNumber) return;
    if (error.status === 401) showGate("Je managementsessie is verlopen.");
    else status.textContent = error.message;
  } finally {
    if (current === requestNumber) more.disabled = false;
  }
}

sessionGate(gate, status, { role: "management", onLogin: showBoard });
tabs.addEventListener("click", event => {
  const chosen = event.target.closest("[data-view]");
  if (!chosen || view === chosen.dataset.view) return;
  view = chosen.dataset.view;
  for (const control of tabs.querySelectorAll("button")) control.setAttribute("aria-pressed", String(control === chosen));
  load();
});
filters.addEventListener("submit", event => event.preventDefault());
filters.addEventListener("change", () => load());
more.addEventListener("click", () => load(true));
overtimeMore.addEventListener("click", () => loadOvertime(true));
$("#management-refresh").addEventListener("click", () => load());
$("#management-logout").addEventListener("click", () => showGate("Afgemeld."));
window.addEventListener("pageshow", event => { if (event.persisted && !board.hidden) load(); });
if (readSession(managementKey)) showBoard();
else showGate();
