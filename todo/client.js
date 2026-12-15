const dialog = document.querySelector("#diestroyers-todo");
const gate = dialog.querySelector("#todo-access");
const board = dialog.querySelector("#todo-board");
const taskForm = dialog.querySelector("#todo-form");
const list = dialog.querySelector("#todo-tasks");
const status = dialog.querySelector("#todo-status");
const completed = dialog.querySelector("#todo-completed");
const cancel = dialog.querySelector("#todo-cancel-edit");
const save = dialog.querySelector("#todo-save");
const refresh = dialog.querySelector("#todo-refresh");
const logOut = dialog.querySelector("#todo-lock");
const sessionKey = "diestroyers.todo.session";
const apiBase = dialog.dataset.api;

let tasks = [];
let editing = null;
let newId = null;
let busy = false;
let session;

try {
  session = JSON.parse(sessionStorage.getItem(sessionKey));
} catch {
  session = null;
}

function setSession(next) {
  session = next;
  try {
    if (next) sessionStorage.setItem(sessionKey, JSON.stringify(next));
    else sessionStorage.removeItem(sessionKey);
  } catch {
    // De lijst blijft werken zolang dit tabblad openstaat.
  }
}

function showAccess(message) {
  setSession(null);
  tasks = [];
  list.replaceChildren();
  resetEditor();
  gate.reset();
  gate.hidden = false;
  board.hidden = true;
  status.textContent = message;
  gate.elements.code.focus();
}

async function api(path, options = {}) {
  const headers = {};
  if (options.body) headers["Content-Type"] = "application/json";
  if (session?.token) headers.Authorization = "Bearer " + session.token;
  const response = await fetch(apiBase + path, { ...options, headers, cache: "no-store" });
  if (!response.ok) {
    const error = new Error("To Do is tijdelijk niet bereikbaar.");
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function resetEditor() {
  editing = null;
  newId = null;
  taskForm.reset();
  save.textContent = "Taak toevoegen";
  cancel.hidden = true;
}

function edit(task) {
  editing = task;
  taskForm.elements.title.value = task.title;
  taskForm.elements.assignee.value = task.assignee;
  save.textContent = "Wijziging opslaan";
  cancel.hidden = false;
  taskForm.elements.title.focus();
}

function render() {
  list.replaceChildren();
  const shown = tasks.filter(task => completed.checked || !task.done);
  if (!shown.length) {
    const row = document.createElement("li");
    row.className = "todo-empty";
    row.textContent = tasks.length ? "Er zijn geen open taken." : "Er zijn nog geen taken.";
    list.append(row);
    return;
  }
  for (const task of shown) {
    const row = document.createElement("li");
    row.className = "todo-task";
    if (task.done) row.classList.add("todo-done");
    const entry = document.createElement("label");
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = Boolean(task.done);
    toggle.setAttribute("aria-label", task.done ? "Heropen: " + task.title : "Vink af: " + task.title);
    const description = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = task.title;
    description.append(title);
    if (task.assignee) {
      const owner = document.createElement("small");
      owner.textContent = task.assignee;
      description.append(owner);
    }
    entry.append(toggle, description);
    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.textContent = "Bewerk";
    editButton.setAttribute("aria-label", "Bewerk: " + task.title);
    editButton.addEventListener("click", () => edit(task));
    toggle.addEventListener("change", async () => {
      const done = toggle.checked;
      toggle.checked = Boolean(task.done);
      await changeTask(task, { title: task.title, assignee: task.assignee, done });
    });
    row.append(entry, editButton);
    list.append(row);
  }
}

async function loadTasks() {
  tasks = (await api("/tasks")).tasks;
  render();
}

function setBusy(value) {
  busy = value;
  for (const button of [save, cancel, refresh, logOut]) button.disabled = value;
  for (const control of taskForm.querySelectorAll("input")) control.readOnly = value;
  list.inert = value;
}

async function changeTask(task, fields, clearEditor = false) {
  if (busy) return;
  setBusy(true);
  try {
    const options = { method: task ? "PATCH" : "POST", body: JSON.stringify(task
      ? { ...fields, version: task.version }
      : { ...fields, id: newId ??= crypto.randomUUID() }) };
    const { task: saved } = await api(task ? "/tasks/" + task.id : "/tasks", options);
    if (task) tasks = tasks.map(item => item.id === saved.id ? saved : item);
    else tasks = [saved, ...tasks.filter(item => item.id !== saved.id)];
    if (clearEditor) resetEditor();
    else if (editing?.id === task?.id) editing = saved;
    render();
    status.textContent = task ? "Taak bijgewerkt." : "Taak toegevoegd.";
  } catch (error) {
    if (error.status === 401) showAccess("Je sessie is verlopen. Open de takenlijst opnieuw met de teamcode.");
    else if (error.status === 409) {
      status.textContent = "Een collega heeft deze taak intussen bijgewerkt. Vernieuw de lijst en controleer je wijziging.";
    } else {
      status.textContent = "Opslaan kon niet worden bevestigd. Probeer opnieuw of vernieuw de lijst.";
    }
  } finally {
    setBusy(false);
  }
}

async function openBoard() {
  if (dialog.open) return;
  dialog.showModal();
  if (!session?.token || session.expiry * 1000 <= Date.now()) {
    showAccess("");
    return;
  }
  board.hidden = false;
  gate.hidden = true;
  await reload();
}

async function reload() {
  if (busy) return;
  setBusy(true);
  status.textContent = "Taken laden…";
  try {
    await loadTasks();
    if (editing) {
      const latest = tasks.find(task => task.id === editing.id);
      if (latest?.version !== editing.version) {
        editing = latest || null;
        if (!latest) resetEditor();
        status.textContent = "De taak is intussen gewijzigd. Controleer je invoer voor je opslaat.";
        return;
      }
    }
    status.textContent = "";
  } catch (error) {
    if (error.status === 401) showAccess("Je sessie is verlopen.");
    else status.textContent = "De taken konden niet worden geladen. Probeer opnieuw.";
  } finally {
    setBusy(false);
  }
}

gate.addEventListener("submit", async event => {
  event.preventDefault();
  const submit = gate.querySelector('button[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  try {
    setSession(await api("/session", { method: "POST", body: JSON.stringify({ code: gate.elements.code.value }) }));
    gate.reset();
    gate.hidden = true;
    board.hidden = false;
    await reload();
  } catch (error) {
    status.textContent = error.status === 401 ? "Die teamcode klopt niet." : "De takenlijst is tijdelijk niet bereikbaar.";
  } finally {
    submit.disabled = false;
  }
});
taskForm.addEventListener("submit", event => {
  event.preventDefault();
  if (!taskForm.elements.title.value.trim()) {
    status.textContent = "Vul een taak in.";
    taskForm.elements.title.focus();
    return;
  }
  changeTask(editing, {
    title: taskForm.elements.title.value,
    assignee: taskForm.elements.assignee.value,
    done: Boolean(editing?.done)
  }, true);
});
cancel.addEventListener("click", () => { resetEditor(); taskForm.elements.title.focus(); });
refresh.addEventListener("click", reload);
logOut.addEventListener("click", () => showAccess("Takenlijst vergrendeld."));
completed.addEventListener("change", render);
document.addEventListener("click", event => {
  const anchor = event.target.closest('a[href$="#diestroyers-todo"]');
  if (!anchor || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || anchor.origin !== location.origin) return;
  event.preventDefault();
  openBoard();
});

function openFromUrl() {
  if (location.hash === "#diestroyers-todo") openBoard();
}
window.addEventListener("hashchange", openFromUrl);
openFromUrl();
