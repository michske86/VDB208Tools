import { $, button, call, node, renderQuestions } from "./ui.mjs";

const sidebar = $("#meldingen-sidebar");
const typesList = $("#meldingen-links");
const dialog = $("#meldingsformulier");
const title = $("#melding-titel");
const status = $("#melding-status");
const form = $("#melding-form");
const questions = $("#melding-vragen");
const submit = $("#melding-verstuur");
let selected = "";
let active;
let getAnswers;
let requestNumber = 0;
let payload;
let countRequest = 0;

async function refreshOpenCount() {
  const badges = document.querySelectorAll(".management-count");
  if (document.hidden || !badges.length) return;
  const current = ++countRequest;
  try {
    const { count } = await call("/meldingen/open-count");
    if (current !== countRequest) return;
    if (!Number.isSafeInteger(count) || count < 0) throw new Error();
    for (const badge of badges) {
      const number = node("span", String(count));
      number.setAttribute("aria-hidden", "true");
      const label = count === 1 ? "1 openstaande melding" : count + " openstaande meldingen";
      badge.replaceChildren(number, node("span", label, "visually-hidden"));
      badge.dataset.empty = String(count === 0);
      badge.title = label;
      badge.hidden = false;
    }
  } catch {
    if (current === countRequest) for (const badge of badges) badge.hidden = true;
  }
}

document.addEventListener("launchpad-links-loaded", refreshOpenCount);
document.addEventListener("visibilitychange", refreshOpenCount);
window.addEventListener("pageshow", event => { if (event.persisted) refreshOpenCount(); });
window.setInterval(refreshOpenCount, 60_000);
refreshOpenCount();

async function showForm() {
  const opening = ++requestNumber;
  active = undefined;
  payload = undefined;
  form.hidden = true;
  status.textContent = "Formulier laden…";
  try {
    const result = await call("/meldingen/types/" + encodeURIComponent(selected));
    if (opening !== requestNumber || !dialog.open) return;
    active = result;
    title.textContent = result.type.name;
    getAnswers = renderQuestions(questions, result.type);
    status.textContent = "";
    form.hidden = false;
    questions.querySelector("input, select, textarea")?.focus();
  } catch (error) {
    if (opening !== requestNumber || !dialog.open) return;
    status.textContent = error.message;
  }
}

function openForm(type) {
  selected = type.id;
  title.textContent = type.name;
  dialog.showModal();
  showForm();
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!active || submit.disabled) return;
  const answers = getAnswers();
  if (!form.reportValidity()) return;
  const draft = { typeId: active.type.id, version: active.version, answers };
  const fingerprint = JSON.stringify(draft);
  if (!payload || payload.fingerprint !== fingerprint) {
    payload = { fingerprint, data: { id: crypto.randomUUID(), ...draft } };
  }
  const sending = requestNumber;
  submit.disabled = true;
  status.textContent = "Melding versturen…";
  try {
    await call("/meldingen", { method: "POST", data: payload.data });
    refreshOpenCount();
    if (sending !== requestNumber) return;
    form.hidden = true;
    status.textContent = "Je melding is doorgestuurd naar Management Opvolging.";
    $("#melding-sluiten").focus();
  } catch (error) {
    if (sending !== requestNumber) return;
    status.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});
dialog.addEventListener("close", () => {
  requestNumber++;
  questions.replaceChildren();
});

call("/meldingen/types").then(({ types }) => {
  if (!types.length) return;
  typesList.replaceChildren(...types.map(type => {
    const control = button(type.name, () => openForm(type), "meld-nav-link");
    control.dataset.searchLabel = type.name;
    const icon = node("span", "+", "meld-nav-icon");
    icon.setAttribute("aria-hidden", "true");
    control.append(icon);
    return control;
  }));
  sidebar.hidden = false;
  document.dispatchEvent(new Event("launchpad-forms-loaded"));
}).catch(() => {
  typesList.replaceChildren(node("p", "Meldingen tijdelijk niet bereikbaar.", "meld-note"));
  sidebar.hidden = false;
});
