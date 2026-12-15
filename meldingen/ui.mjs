import { matches, optionsFor } from "./schema.mjs";

export const apiBase = "https://diestroyers-208-todo.michske86.workers.dev";
export const teamKey = "diestroyers.todo.session";
export const managementKey = "diestroyers.meldingen.management";
export const adminKey = "diestroyers.admin.session";
export const $ = (selector, root = document) => root.querySelector(selector);
export const dateTime = new Intl.DateTimeFormat("nl-BE", { timeZone: "Europe/Brussels", dateStyle: "medium", timeStyle: "short" });

export function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function button(text, onClick, className = "meld-button") {
  const control = node("button", text, className);
  control.type = "button";
  control.addEventListener("click", onClick);
  return control;
}

let fieldId = 0;
export function labelled(label, control) {
  const wrapper = node("div", undefined, "meld-field");
  const caption = node("label", label);
  if (!control.id) control.id = "meld-veld-" + ++fieldId;
  caption.htmlFor = control.id;
  wrapper.append(caption, control);
  return wrapper;
}

export function readSession(key) {
  try {
    const session = JSON.parse(sessionStorage.getItem(key));
    return session?.expiry * 1000 > Date.now() ? session.token : null;
  } catch {
    return null;
  }
}

export function saveSession(key, session) {
  if (session) sessionStorage.setItem(key, JSON.stringify(session));
  else sessionStorage.removeItem(key);
}

export async function call(path, { method = "GET", data, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = "Bearer " + token;
  if (data !== undefined) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(apiBase + path, { method, headers, body: JSON.stringify(data), cache: "no-store" });
  } catch {
    throw new Error("De meldingenservice is tijdelijk niet bereikbaar.");
  }
  if (!response.ok) {
    const info = await response.json().catch(() => ({}));
    throw Object.assign(new Error(info.message || "De actie kon niet worden uitgevoerd."), { status: response.status });
  }
  return response.json();
}

export function sessionGate(form, status, { role, onLogin }) {
  const key = role === "management" ? managementKey : teamKey;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const submit = $("button", form);
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const session = await call(role === "management" ? "/management/session" : "/session", {
        method: "POST", data: { code: form.elements.code.value }
      });
      saveSession(key, session);
      form.reset();
      await onLogin(session);
    } catch (error) {
      status.textContent = error.status === 401 ? "Die code klopt niet." : error.message;
    } finally {
      submit.disabled = false;
    }
  });
}

function input(type, limit) {
  const control = node("input");
  control.type = type;
  if (limit) control.maxLength = limit;
  return control;
}

function productField(field) {
  const block = node("fieldset", undefined, "meld-products");
  const rows = node("div", undefined, "meld-stack");
  const entries = [];
  const add = button("+ Product toevoegen", () => addProduct(true));
  block.append(node("legend", field.label + (field.required ? " *" : "")), rows, add);

  function addProduct(focus) {
    const row = node("div", undefined, "meld-product");
    const codic = input("text", 60);
    const aantal = input("number");
    aantal.min = "1";
    aantal.max = "999999";
    const datum = input("date");
    const entry = { row, codic, aantal, datum };
    const remove = button("Verwijder product", () => {
      entries.splice(entries.indexOf(entry), 1);
      row.remove();
      add.disabled = false;
      add.focus();
    }, "meld-button meld-small");
    row.append(labelled("CODIC", codic), labelled("Aantal stuks", aantal), labelled("Vervaldatum (optioneel)", datum), remove);
    entries.push(entry);
    rows.append(row);
    add.disabled = entries.length >= 30;
    if (focus) codic.focus();
  }
  addProduct(false);
  return {
    block,
    update(visible) {
      block.hidden = !visible;
      block.disabled = !visible;
      for (const [index, entry] of entries.entries()) {
        const used = Boolean(entry.codic.value.trim() || entry.aantal.value || entry.datum.value);
        const required = visible && (used || (field.required && entries.length === 1 && index === 0));
        entry.codic.required = entry.aantal.required = required;
      }
    },
    value() {
      return entries.filter(entry => entry.codic.value.trim() || entry.aantal.value || entry.datum.value)
        .map(entry => ({ codic: entry.codic.value.trim(), aantal: entry.aantal.valueAsNumber, datum: entry.datum.value }));
    }
  };
}

function question(field) {
  if (field.kind === "products") return productField(field);
  let control;
  if (field.kind === "textarea") {
    control = node("textarea");
    control.rows = 3;
    control.maxLength = 3000;
  } else if (field.kind === "choice" || field.kind === "yesno") {
    control = node("select");
    control.add(new Option("Maak een keuze", ""));
    for (const option of optionsFor(field)) control.add(new Option(option, option));
  } else {
    control = input(({ number: "number", money: "number", date: "date" })[field.kind] || "text", 180);
    if (field.kind === "number" || field.kind === "money") {
      control.min = field.kind === "money" ? "0" : "1";
      control.max = field.kind === "money" ? "9999999" : "999999";
      control.step = field.kind === "money" ? "0.01" : "1";
      control.inputMode = field.kind === "money" ? "decimal" : "numeric";
    }
  }
  const block = labelled(field.label + (field.required ? " *" : ""), control);
  return {
    block,
    update(visible) {
      block.hidden = !visible;
      control.disabled = !visible;
      control.required = visible && field.required;
    },
    value: () => control.type === "number" && control.value ? control.valueAsNumber : control.value.trim()
  };
}

export function renderQuestions(container, type) {
  const entries = type.fields.map(field => ({ field, ...question(field) }));
  container.replaceChildren(...entries.map(entry => entry.block));
  function refresh() {
    const answers = Object.create(null);
    for (const entry of entries) {
      const visible = matches(entry.field.when, answers);
      entry.update(visible);
      if (visible) answers[entry.field.id] = entry.value();
    }
    return answers;
  }
  container.oninput = refresh;
  container.onchange = refresh;
  refresh();
  return refresh;
}

const money = new Intl.NumberFormat("nl-BE", { style: "currency", currency: "EUR" });
function formatDay(value) {
  return value.split("-").reverse().join("/");
}

export function formatAnswer(answer) {
  if (answer.kind === "products") return answer.value.map(item =>
    item.codic + " · " + item.aantal + " stuks" + (item.datum ? " · " + formatDay(item.datum) : "")).join("\n");
  if (answer.kind === "money") return money.format(answer.value);
  if (answer.kind === "date") return formatDay(answer.value);
  return String(answer.value);
}
