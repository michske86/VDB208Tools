import { formatTaskDate, taskCalendarDays, taskDeadlineGroup, recurrenceLabels } from "./date.mjs?v=3";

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

let tasks = [];
let editing = null;
let newId = null;
let busy = false;
let renderedDay = null;

const assigneePalette = [
  "#f5cdd7", "#d5d3fa", "#c5e1fc", "#c6efdf", "#f7debd", "#f9edb4",
  "#e3d1fa", "#bde6e9", "#f9cfc1", "#d9e8ba", "#f1d2eb", "#dedcce",
  "#c5c6e0", "#d0e7ce", "#b5c3f4", "#d1e6f0"
];

function assigneeColors(names) {
  const colors = new Map();
  const used = new Set();
  for (const name of names) {
    let hash = 0;
    for (const char of name.normalize("NFC").toLocaleLowerCase("nl-BE")) {
      hash = (Math.imul(hash, 31) + char.codePointAt(0)) >>> 0;
    }
    let index = hash % assigneePalette.length;
    if (used.size < assigneePalette.length) {
      while (used.has(index)) index = (index + 1) % assigneePalette.length;
      colors.set(name, assigneePalette[index]);
      used.add(index);
    } else {
      colors.set(name, "hsl(" + (hash % 360) + " 72% " + (85 + colors.size / 100) + "%)");
    }
  }
  return colors;
}

function filterOption(label, value, count, color) {
  const option = new Option(label + " (" + count + ")", value);
  option.style.backgroundColor = color || "var(--white)";
  return option;
}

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
  updateRecurrence();
  save.textContent = "Taak toevoegen";
  taskForm.hidden = true;
  add.hidden = false;
}

function edit(task) {
  editing = task;
  taskForm.elements.title.value = task.title;
  taskForm.elements.assignee.value = task.assignee;
  taskForm.elements.deadline.value = task.deadline || "";
  taskForm.elements.recurrence.value = task.recurrence || "";
  updateRecurrence();
  save.textContent = "Wijziging opslaan";
  taskForm.hidden = false;
  add.hidden = true;
  taskForm.elements.title.focus();
}

function updateRecurrence() {
  const repeats = Boolean(taskForm.elements.recurrence.value);
  taskForm.elements.deadline.required = repeats;
  panel.querySelector("#todo-deadline-optioneel").hidden = repeats;
}

taskForm.elements.recurrence.addEventListener("change", updateRecurrence);

function appendDeadlineGroup(deadline) {
  const group = document.createElement("li");
  group.className = "todo-deadline-group";
  const heading = document.createElement("h3");
  heading.className = "todo-deadline-heading";
  heading.id = "todo-deadline-" + deadline.id;
  heading.classList.toggle("todo-overdue", deadline.id === "overdue");
  if (deadline.date) {
    const date = document.createElement("time");
    date.dateTime = deadline.date;
    date.textContent = deadline.title;
    heading.append(date);
  } else {
    heading.textContent = deadline.title;
  }
  const groupList = document.createElement("ul");
  groupList.className = "todo-list";
  groupList.setAttribute("aria-labelledby", heading.id);
  group.append(heading, groupList);
  list.append(group);
  return groupList;
}

function refreshDeadlineGroups() {
  if (renderedDay && taskCalendarDays().today !== renderedDay) render();
}

function render() {
  const days = taskCalendarDays();
  renderedDay = days.today;
  list.replaceChildren();
  const openTasks = tasks.filter(task => !task.done);
  openCount.textContent = openTasks.length + " open";
  openCount.hidden = false;
  const previous = assigneeFilter.value;
  const assignees = [...new Set(tasks.map(task => task.assignee).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "nl-BE"));
  const colors = assigneeColors(assignees);
  const openByName = new Map();
  for (const task of openTasks) {
    const name = task.assignee || "";
    openByName.set(name, (openByName.get(name) || 0) + 1);
  }
  assigneeFilter.replaceChildren(filterOption("Iedereen", "all", openTasks.length),
    filterOption("Onverdeeld", "none", openByName.get("") || 0),
    ...assignees.map(name => filterOption(name, "person:" + name, openByName.get(name) || 0, colors.get(name))));
  if ([...assigneeFilter.options].some(option => option.value === previous)) assigneeFilter.value = previous;
  const selected = assigneeFilter.value;
  assigneeFilter.style.backgroundColor = colors.get(selected.startsWith("person:") ? selected.slice(7) : "") || "";
  const shown = tasks.filter(task => (completed.checked || !task.done) &&
    (selected === "all" || (selected === "none" ? !task.assignee : selected === "person:" + task.assignee)))
    .map(task => ({ task, deadline: taskDeadlineGroup(task, days) }))
    .sort((a, b) => a.deadline.rank - b.deadline.rank ||
      compareText(a.task.deadline || "", b.task.deadline || "") ||
      Number(!a.task.assignee) - Number(!b.task.assignee) ||
      compareText(a.task.assignee, b.task.assignee) || compareText(a.task.title, b.task.title));
  if (!shown.length) {
    const row = document.createElement("li");
    row.className = "todo-empty";
    row.textContent = tasks.length ? "Geen taken in deze weergave." : "Er zijn nog geen taken.";
    list.append(row);
    return;
  }
  let groupDeadline;
  let groupList;
  for (const { task, deadline } of shown) {
    if (deadline.id !== groupDeadline) {
      groupDeadline = deadline.id;
      groupList = appendDeadlineGroup(deadline);
    }
    const row = document.createElement("li");
    row.className = "todo-task";
    if (task.done) row.classList.add("todo-done");
    if (task.assignee) row.style.setProperty("--assignee-tint", colors.get(task.assignee));
    const entry = document.createElement("label");
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = Boolean(task.done);
    toggle.setAttribute("aria-label", task.done ? "Heropen: " + task.title : "Vink af: " + task.title);
    const description = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = task.title;
    description.append(title);
    if (task.assignee || deadline.id === "overdue" || task.recurrence) {
      const detail = document.createElement("small");
      if (task.assignee) {
        const badge = document.createElement("span");
        badge.className = "todo-assignee-badge";
        badge.textContent = task.assignee;
        detail.append(badge);
      }
      const metadata = [deadline.id === "overdue" && formatTaskDate(task.deadline),
        recurrenceLabels[task.recurrence] && "↻ " + recurrenceLabels[task.recurrence]].filter(Boolean).join(" · ");
      if (metadata) detail.append(document.createTextNode((task.assignee ? " · " : "") + metadata));
      description.append(detail);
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
}

async function loadTasks() {
  tasks = (await api("/tasks")).tasks;
  render();
}

function setBusy(value) {
  busy = value;
  for (const button of [save, cancel, refresh, add]) button.disabled = value;
  for (const control of taskForm.querySelectorAll("input")) control.readOnly = value;
  taskForm.elements.recurrence.disabled = value;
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
    const { task: saved, nextTask, removedTaskId } = await api(task ? "/tasks/" + task.id : "/tasks", options);
    tasks = tasks.filter(item => item.id !== removedTaskId);
    if (task) tasks = tasks.map(item => item.id === saved.id ? saved : item);
    else tasks = [saved, ...tasks.filter(item => item.id !== saved.id)];
    if (nextTask) tasks = [nextTask, ...tasks.filter(item => item.id !== nextTask.id)];
    if (clearEditor) {
      resetEditor();
      focusAdd = true;
    } else if (editing?.id === task?.id) editing = saved;
    render();
    status.textContent = nextTask ? "Taak afgewerkt. Volgende deadline " + formatTaskDate(nextTask.deadline) + "." :
      task ? "Taak bijgewerkt." : "Taak toegevoegd.";
  } catch (error) {
    if (error.status === 409 && task?.done && task.recurrence) {
      status.textContent = "Heropenen kon niet. De volgende herhaling kan al gewijzigd zijn. Vernieuw de lijst.";
    } else if (error.status === 409) {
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
    recurrence: taskForm.elements.recurrence.value,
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
window.addEventListener("pageshow", refreshDeadlineGroups);
setInterval(refreshDeadlineGroups, 60_000);
