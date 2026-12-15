import { formatTaskDate } from "./date.mjs";

const panel = document.querySelector("#diestroyers-todo");
const taskForm = panel.querySelector("#todo-form");
const list = panel.querySelector("#todo-tasks");
const status = panel.querySelector("#todo-status");
const completed = panel.querySelector("#todo-completed");
const cancel = panel.querySelector("#todo-cancel-edit");
const save = panel.querySelector("#todo-save");
const refresh = panel.querySelector("#todo-refresh");
const editButtonTemplate = panel.querySelector("#todo-edit-button");
const assigneeFilter = panel.querySelector("#todo-assignee");
const openCount = panel.querySelector("#todo-open-count");
const add = panel.querySelector("#todo-add");
const compactLayout = window.matchMedia("(max-width: 62rem)");
const apiBase = panel.dataset.api;
const compareText = new Intl.Collator("nl-BE", { sensitivity: "base" }).compare;
const dateInBelgium = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Brussels", dateStyle: "short" });

let tasks = [];
let editing = null;
let newId = null;
let busy = false;

async function api(path, options = {}) {
  const headers = {};
  if (options.body) headers["Content-Type"] = "application/json";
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
  taskForm.hidden = true;
  add.hidden = false;
}

function edit(task) {
  editing = task;
  taskForm.elements.title.value = task.title;
  taskForm.elements.assignee.value = task.assignee;
  taskForm.elements.deadline.value = task.deadline || "";
  save.textContent = "Wijziging opslaan";
  taskForm.hidden = false;
  add.hidden = true;
  taskForm.elements.title.focus();
}

function appendDeadlineGroup(deadline) {
  const group = document.createElement("li");
  group.className = "todo-deadline-group";
  const heading = document.createElement("h3");
  heading.className = "todo-deadline-heading";
  heading.id = "todo-deadline-" + (deadline || "none");
  if (deadline) {
    const date = document.createElement("time");
    date.dateTime = deadline;
    date.textContent = "Deadline: " + formatTaskDate(deadline);
    heading.append(date);
  } else {
    heading.textContent = "Geen deadline, maar hoe sneller hoe liever";
  }
  const groupList = document.createElement("ul");
  groupList.className = "todo-list";
  groupList.setAttribute("aria-labelledby", heading.id);
  group.append(heading, groupList);
  list.append(group);
  return groupList;
}

function highlightOverdue() {
  const today = dateInBelgium.format(new Date());
  for (const deadline of list.querySelectorAll(".todo-deadline-heading time")) {
    const group = deadline.closest(".todo-deadline-group");
    deadline.classList.toggle("todo-overdue", deadline.dateTime < today && Boolean(group.querySelector(".todo-task:not(.todo-done)")));
  }
}

function render() {
  list.replaceChildren();
  openCount.textContent = tasks.filter(task => !task.done).length + " open";
  openCount.hidden = false;
  const previous = assigneeFilter.value;
  const assignees = [...new Set(tasks.map(task => task.assignee).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "nl-BE"));
  assigneeFilter.replaceChildren(new Option("Iedereen", "all"), new Option("Onverdeeld", "none"),
    ...assignees.map(name => new Option(name, "person:" + name)));
  if ([...assigneeFilter.options].some(option => option.value === previous)) assigneeFilter.value = previous;
  const selected = assigneeFilter.value;
  const shown = tasks.filter(task => (completed.checked || !task.done) &&
    (selected === "all" || (selected === "none" ? !task.assignee : selected === "person:" + task.assignee)))
    .sort((a, b) => Number(!a.deadline) - Number(!b.deadline) ||
      compareText(a.deadline || "", b.deadline || "") ||
      Number(!a.assignee) - Number(!b.assignee) ||
      compareText(a.assignee, b.assignee) || compareText(a.title, b.title));
  if (!shown.length) {
    const row = document.createElement("li");
    row.className = "todo-empty";
    row.textContent = tasks.length ? "Geen taken in deze weergave." : "Er zijn nog geen taken.";
    list.append(row);
    return;
  }
  let groupDeadline;
  let groupList;
  for (const task of shown) {
    const deadline = task.deadline || "";
    if (deadline !== groupDeadline) {
      groupDeadline = deadline;
      groupList = appendDeadlineGroup(deadline);
    }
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
    const editButton = editButtonTemplate.content.firstElementChild.cloneNode(true);
    editButton.setAttribute("aria-label", "Bewerk: " + task.title);
    editButton.addEventListener("click", () => edit(task));
    toggle.addEventListener("change", async () => {
      const done = toggle.checked;
      toggle.checked = Boolean(task.done);
      await changeTask(task, { title: task.title, assignee: task.assignee, done });
    });
    row.append(entry, editButton);
    groupList.append(row);
  }
  highlightOverdue();
}

async function loadTasks() {
  tasks = (await api("/tasks")).tasks;
  render();
}

function setBusy(value) {
  busy = value;
  for (const button of [save, cancel, refresh, add]) button.disabled = value;
  for (const control of taskForm.querySelectorAll("input")) control.readOnly = value;
  list.inert = value;
}

async function changeTask(task, fields, clearEditor = false) {
  if (busy) return;
  setBusy(true);
  let focusAdd = false;
  try {
    const options = { method: task ? "PATCH" : "POST", body: JSON.stringify(task
      ? { ...fields, version: task.version }
      : { ...fields, id: newId ??= crypto.randomUUID() }) };
    const { task: saved } = await api(task ? "/tasks/" + task.id : "/tasks", options);
    if (task) tasks = tasks.map(item => item.id === saved.id ? saved : item);
    else tasks = [saved, ...tasks.filter(item => item.id !== saved.id)];
    if (clearEditor) {
      resetEditor();
      focusAdd = true;
    } else if (editing?.id === task?.id) editing = saved;
    render();
    status.textContent = task ? "Taak bijgewerkt." : "Taak toegevoegd.";
  } catch (error) {
    if (error.status === 409) {
      status.textContent = "Een collega heeft deze taak intussen bijgewerkt. Vernieuw de lijst en controleer je wijziging.";
    } else {
      status.textContent = "Opslaan kon niet worden bevestigd. Probeer opnieuw of vernieuw de lijst.";
    }
  } finally {
    setBusy(false);
    if (focusAdd) add.focus();
  }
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
  } catch {
    status.textContent = "De taken konden niet worden geladen. Probeer opnieuw.";
  } finally {
    setBusy(false);
  }
}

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
    deadline: taskForm.elements.deadline.value || null,
    done: Boolean(editing?.done)
  }, true);
});
add.addEventListener("click", () => {
  taskForm.hidden = false;
  add.hidden = true;
  taskForm.elements.title.focus();
});
cancel.addEventListener("click", () => { resetEditor(); add.focus(); });
refresh.addEventListener("click", reload);
completed.addEventListener("change", render);
assigneeFilter.addEventListener("change", render);
document.addEventListener("click", event => {
  const anchor = event.target.closest('a[href$="#diestroyers-todo"]');
  if (!anchor || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || anchor.origin !== location.origin) return;
  event.preventDefault();
  revealPanel(true);
});

function revealPanel(focus = false) {
  panel.open = true;
  panel.scrollIntoView({ block: "nearest" });
  if (focus) panel.querySelector("summary").focus({ preventScroll: true });
}

function updateLayout() {
  panel.open = !compactLayout.matches || location.hash === "#diestroyers-todo";
}

panel.addEventListener("toggle", () => {
  if (panel.open) reload();
});
compactLayout.addEventListener("change", updateLayout);
window.addEventListener("hashchange", () => {
  if (location.hash === "#diestroyers-todo") revealPanel();
});
updateLayout();
if (panel.open) reload();
window.addEventListener("pageshow", highlightOverdue);
setInterval(highlightOverdue, 60_000);
