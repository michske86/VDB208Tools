import { $, button, call, node, readSession, renderQuestions, saveSession, sessionGate, teamKey } from "./ui.mjs";

const sidebar = $("#meldingen-sidebar");
const typesList = $("#meldingen-links");
const dialog = $("#meldingsformulier");
const title = $("#melding-titel");
const status = $("#melding-status");
const gate = $("#melding-team");
const form = $("#melding-form");
const questions = $("#melding-vragen");
const submit = $("#melding-verstuur");
let selected = "";
let active;
let getAnswers;
let requestNumber = 0;
let payload;
let reauthenticate = false;

async function showForm() {
  const opening = ++requestNumber;
  active = undefined;
  payload = undefined;
  form.hidden = true;
  form.inert = false;
  gate.hidden = true;
  const token = readSession(teamKey);
  if (!token) {
    gate.hidden = false;
    status.textContent = "Gebruik je teamcode om een melding te versturen.";
    gate.elements.code.focus();
    return;
  }
  status.textContent = "Formulier laden…";
  try {
    const result = await call("/meldingen/types/" + encodeURIComponent(selected), { token });
    if (opening !== requestNumber || !dialog.open) return;
    active = result;
    title.textContent = result.type.name;
    getAnswers = renderQuestions(questions, result.type);
    status.textContent = "";
    form.hidden = false;
    questions.querySelector("input, select, textarea")?.focus();
  } catch (error) {
    if (opening !== requestNumber || !dialog.open) return;
    if (error.status === 401) {
      saveSession(teamKey, null);
      await showForm();
    } else status.textContent = error.message;
  }
}

function openForm(type) {
  selected = type.id;
  title.textContent = type.name;
  dialog.showModal();
  showForm();
}

sessionGate(gate, status, { role: "team", onLogin: async session => {
  window.dispatchEvent(new CustomEvent("diestroyers:team-session", { detail: session }));
  if (reauthenticate && dialog.open) {
    reauthenticate = false;
    gate.hidden = true;
    form.inert = false;
    status.textContent = "Je kunt de ingevulde melding nu versturen.";
    submit.focus();
  } else if (dialog.open) await showForm();
} });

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
    await call("/meldingen", { method: "POST", token: readSession(teamKey), data: payload.data });
    if (sending !== requestNumber) return;
    form.hidden = true;
    status.textContent = "Je melding is doorgestuurd naar Management Opvolging.";
    $("#melding-sluiten").focus();
  } catch (error) {
    if (sending !== requestNumber) return;
    if (error.status === 401) {
      saveSession(teamKey, null);
      gate.hidden = false;
      form.inert = true;
      status.textContent = "Je sessie is verlopen. Meld je opnieuw aan om deze melding te versturen.";
      reauthenticate = true;
      gate.elements.code.focus();
    } else status.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});
dialog.addEventListener("close", () => {
  requestNumber++;
  reauthenticate = false;
  gate.reset();
  questions.replaceChildren();
});

call("/meldingen/types").then(({ types }) => {
  if (!types.length) return;
  typesList.replaceChildren(...types.map(type => button(type.name, () => openForm(type), "meld-nav-link")));
  sidebar.hidden = false;
}).catch(() => {
  typesList.replaceChildren(node("p", "Meldingen tijdelijk niet bereikbaar.", "meld-note"));
  sidebar.hidden = false;
});
