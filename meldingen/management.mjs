import { $, call, dateTime, formatAnswer, labelled, managementKey, node, readSession, saveSession, sessionGate } from "./ui.mjs";

const gate = $("#management-gate");
const status = $("#management-status");
const board = $("#management-board");
const filters = $("#management-filters");
const list = $("#management-reports");
const more = $("#management-more");
const tabs = $("#management-tabs");
let view = "open";
let offset = 0;
let requestNumber = 0;

function showGate(message = "") {
  requestNumber++;
  saveSession(managementKey, null);
  list.replaceChildren();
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

async function load(append = false) {
  const current = ++requestNumber;
  const start = append ? offset : 0;
  const values = new FormData(filters);
  if (values.get("from") && values.get("to") && values.get("from") > values.get("to")) {
    status.textContent = "De begindatum moet voor of op de einddatum liggen.";
    list.replaceChildren();
    more.hidden = true;
    return;
  }
  const params = new URLSearchParams(values);
  params.set("status", view);
  params.set("offset", start);
  more.disabled = true;
  if (!append) {
    list.replaceChildren();
    more.hidden = true;
  }
  status.textContent = "Meldingen laden…";
  try {
    const { reports, types, more: hasMore } = await call("/management/meldingen?" + params, { token: readSession(managementKey) });
    if (current !== requestNumber) return;
    const select = filters.elements.type;
    const chosen = select.value;
    select.replaceChildren(new Option("Alle categorieën", ""), ...types.map(type => new Option(type.name, type.id)));
    select.value = [...select.options].some(option => option.value === chosen) ? chosen : "";
    const items = reports.map(renderReport);
    if (!append && !items.length) items.push(node("p", "Geen meldingen voor deze selectie.", "meld-note"));
    list.append(...items);
    offset = start + reports.length;
    more.hidden = !hasMore;
    status.textContent = "";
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
$("#management-refresh").addEventListener("click", () => load());
$("#management-logout").addEventListener("click", () => showGate("Afgemeld."));
window.addEventListener("pageshow", event => { if (event.persisted && !board.hidden) load(); });
if (readSession(managementKey)) showBoard();
else showGate();
