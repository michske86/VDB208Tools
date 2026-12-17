const $ = id => document.getElementById(id);
const api = location.hostname === "localhost" ? "http://localhost:8792" :
  "https://diestroyers-208-logins.michske86.workers.dev";
const collator = new Intl.Collator("nl-BE", { sensitivity: "base" });
const mask = "••••••••";
const unlockForm = $("unlock-form");
const editor = $("editor");
const editorForm = $("editor-form");
const confirmRemove = $("confirm-remove");
const fields = editorForm.elements;
const list = $("list");
let token = null;
let sessionTimer;
let edited;
let editorBusy = false;
let revealed;
let revealTimer;
let pageVersion = 0;

async function request(path, method = "GET", data, session = token) {
  const headers = {};
  if (session) headers.Authorization = "Bearer " + session;
  if (data) headers["Content-Type"] = "application/json";
  const response = await fetch(api + path, {
    method, headers, body: data ? JSON.stringify(data) : undefined, cache: "no-store"
  });
  const result = await response.json();
  if (session && session !== token) throw new DOMException("Sessie gesloten", "AbortError");
  if (!response.ok) {
    if (response.status === 401 && session) lock(result.message);
    throw Object.assign(new Error(result.message), { status: response.status });
  }
  return result;
}

function showError(target, error) {
  if (error.name === "AbortError") return;
  $(target).textContent = error.status ? error.message : "Logins is tijdelijk niet bereikbaar. Probeer opnieuw.";
}

function hidePassword() {
  clearTimeout(revealTimer);
  if (!revealed) return;
  const { button, value, label } = revealed;
  button.setAttribute("aria-pressed", "false");
  button.title = "Wachtwoord tonen";
  button.setAttribute("aria-label", "Wachtwoord tonen · " + label);
  value.textContent = mask;
  value.setAttribute("aria-label", "Wachtwoord verborgen");
  revealed = null;
}

function lock(message = "", focus = true) {
  const previous = token;
  token = null;
  if (previous) revoke(previous);
  clearTimeout(sessionTimer);
  hidePassword();
  if (confirmRemove.open) confirmRemove.close();
  if (editor.open) editor.close();
  editorForm.reset();
  list.replaceChildren();
  $("overview-status").textContent = "";
  $("overview").hidden = true;
  $("lock").hidden = true;
  $("gate").hidden = false;
  $("gate-status").textContent = message;
  if (focus) $("access-password").focus();
}

function revoke(session) {
  void fetch(api + "/session", {
    method: "DELETE", headers: { Authorization: "Bearer " + session }, keepalive: true
  }).catch(() => {});
}

async function togglePassword(entry, button, value) {
  const wasSelected = revealed?.button === button;
  hidePassword();
  if (wasSelected) return;
  $("overview-status").textContent = "";
  const selection = { button, value, label: entry.platform };
  revealed = selection;
  try {
    const result = await request("/credentials/" + entry.id + "/password");
    if (revealed !== selection) return;
    if (entry.revision !== result.revision) {
      await refreshChanged();
      return;
    }
    value.textContent = result.password;
    value.removeAttribute("aria-label");
    button.title = "Wachtwoord verbergen";
    button.setAttribute("aria-label", "Wachtwoord verbergen · " + entry.platform);
    button.setAttribute("aria-pressed", "true");
    revealTimer = setTimeout(hidePassword, 20_000);
  } catch (error) {
    if (revealed === selection) {
      hidePassword();
      showError("overview-status", error);
    }
  }
}

function render(entries) {
  hidePassword();
  entries.sort((a, b) => collator.compare(a.platform, b.platform) || collator.compare(a.login, b.login));
  const rows = entries.map(entry => {
    const row = $("row-template").content.firstElementChild.cloneNode(true);
    row.querySelector(".platform").textContent = entry.platform;
    row.querySelector(".username").textContent = entry.login;
    row.querySelector(".notes").textContent = entry.notes;
    row.querySelector(".notes-row").hidden = !entry.notes;
    const edit = row.querySelector(".edit");
    edit.dataset.id = entry.id;
    edit.setAttribute("aria-label", "Login aanpassen · " + entry.platform);
    edit.title = "Login aanpassen";
    edit.addEventListener("click", () => void editEntry(entry, edit));
    const eye = row.querySelector(".eye");
    eye.setAttribute("aria-label", "Wachtwoord tonen · " + entry.platform);
    eye.title = "Wachtwoord tonen";
    eye.addEventListener("click", () => void togglePassword(entry, eye, row.querySelector(".password-value")));
    return row;
  });
  list.replaceChildren(...rows);
  $("empty").hidden = rows.length > 0;
}

async function refreshChanged() {
  render(await request("/credentials"));
  $("overview-status").textContent = "Deze login is intussen gewijzigd. Open de login opnieuw.";
}

function openEditor(entry = null, password = "") {
  hidePassword();
  editorForm.reset();
  edited = { id: entry?.id ?? crypto.randomUUID(), revision: entry?.revision ?? null };
  $("editor-title").textContent = entry ? "Login aanpassen" : "Login toevoegen";
  $("remove").hidden = !entry;
  $("editor-status").textContent = "";
  fields.platform.value = entry?.platform ?? "";
  fields.login.value = entry?.login ?? "";
  fields.password.value = password;
  fields.notes.value = entry?.notes ?? "";
  editor.showModal();
}

async function editEntry(entry, button) {
  if (editorBusy) return;
  hidePassword();
  editorBusy = true;
  button.disabled = true;
  $("overview-status").textContent = "";
  try {
    const result = await request("/credentials/" + entry.id + "/password");
    if (entry.revision !== result.revision) await refreshChanged();
    else if (!editor.open) openEditor(entry, result.password);
  } catch (error) {
    showError("overview-status", error);
  } finally {
    editorBusy = false;
    button.disabled = false;
  }
}

async function submitEditor(method, data) {
  if (editorBusy) return;
  editorBusy = true;
  const id = edited.id;
  $("editor-status").textContent = "";
  for (const field of fields) field.disabled = true;
  try {
    const entries = await request("/credentials/" + id, method, { ...data, revision: edited.revision });
    render(entries);
    editor.close();
    (list.querySelector(`[data-id="${id}"]`) ?? $("add")).focus();
  } catch (error) {
    if (error.status === 409) {
      try {
        await refreshChanged();
        editor.close();
        (list.querySelector(`[data-id="${id}"]`) ?? $("add")).focus();
      } catch {
        showError("editor-status", error);
      }
    } else {
      showError("editor-status", error);
    }
  } finally {
    for (const field of fields) field.disabled = false;
    editorBusy = false;
  }
}

unlockForm.addEventListener("submit", async event => {
  event.preventDefault();
  const button = unlockForm.querySelector("button");
  const input = $("access-password");
  if (button.disabled) return;
  const password = input.value;
  const version = pageVersion;
  $("gate-status").textContent = "";
  button.disabled = true;
  input.disabled = true;
  try {
    const session = await request("/session", "POST", { password });
    if (version !== pageVersion) {
      revoke(session.token);
      return;
    }
    token = session.token;
    sessionTimer = setTimeout(() => lock("De sessie is verlopen. Ontgrendel Logins opnieuw."), session.duration);
    render(await request("/credentials"));
    $("gate").hidden = true;
    $("overview").hidden = false;
    $("lock").hidden = false;
    $("add").focus();
  } catch (error) {
    if (version === pageVersion) {
      if (token) lock();
      showError("gate-status", error);
    }
  } finally {
    input.value = "";
    input.disabled = false;
    button.disabled = false;
    if (!$("gate").hidden) input.focus();
  }
});

$("add").addEventListener("click", () => { if (!editorBusy) openEditor(); });
$("lock").addEventListener("click", () => lock());
$("cancel").addEventListener("click", () => editor.close());
editor.addEventListener("cancel", event => { if (editorBusy) event.preventDefault(); });
editor.addEventListener("close", () => { if (!editor.open) editorForm.reset(); });
editorForm.addEventListener("submit", event => {
  event.preventDefault();
  void submitEditor("PUT", Object.fromEntries(new FormData(editorForm)));
});
$("remove").addEventListener("click", () => {
  $("remove-message").textContent = "Wil je de login voor " + fields.platform.value + " verwijderen?";
  confirmRemove.returnValue = "";
  confirmRemove.showModal();
});
confirmRemove.addEventListener("close", () => {
  if (confirmRemove.returnValue === "remove" && editor.open) void submitEditor("DELETE", {});
});
document.addEventListener("visibilitychange", () => { if (document.hidden) hidePassword(); });
window.addEventListener("pagehide", () => {
  pageVersion++;
  lock("", false);
});
