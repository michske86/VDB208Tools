import { $, button, call, labelled, managementKey, node, readSession, renderQuestions, saveSession, sessionGate } from "./ui.mjs";
import { fieldTypes, optionsFor } from "./schema.mjs";

const gate = $("#meld-admin-gate");
const status = $("#meld-admin-status");
const editor = $("#meld-admin-editor");
const typeSelect = $("#meld-admin-types");
const typeEditor = $("#meld-admin-type");
const publish = $("#meld-admin-publish");
const reload = $("#meld-admin-reload");
const addType = $("#meld-admin-add");
const preview = $("#meld-preview");
let types = [];
let version;
let selected = "";
let baseline = "";
let loading = false;
let publishing = false;
let dirty = false;

function markDraft() {
  dirty = JSON.stringify(types) !== baseline;
  publish.disabled = !dirty || publishing;
  status.textContent = dirty ? "Je hebt wijzigingen die nog niet gepubliceerd zijn." : "";
}

function shortInput(value, limit) {
  const input = node("input");
  input.value = value;
  input.maxLength = limit;
  return input;
}

function check(label, checked, onChange) {
  const wrapper = node("label", undefined, "meld-check");
  const input = node("input");
  input.type = "checkbox";
  input.checked = checked;
  input.onchange = () => onChange(input.checked);
  wrapper.append(input, node("span", label));
  return wrapper;
}

function orderControls(items, item, onMove, label) {
  const index = items.indexOf(item);
  const controls = node("div", undefined, "meld-row");
  for (const [step, symbol, word] of [[-1, "↑", "omhoog"], [1, "↓", "omlaag"]]) {
    const target = index + step;
    const move = button(symbol, () => {
      [items[index], items[target]] = [items[target], items[index]];
      onMove();
    }, "meld-button meld-small");
    move.setAttribute("aria-label", label + " " + word);
    move.title = label + " " + word;
    move.disabled = target < 0 || target >= items.length;
    controls.append(move);
  }
  return controls;
}

function ruleEditor(label, fields, rule, update) {
  const box = node("div", undefined, "meld-stack");
  box.dataset.fieldRule = "";
  let current = rule;
  const selectors = node("div", undefined, "meld-grid");
  const source = node("select");
  const answer = node("select");

  function answerOptions(value) {
    answer.replaceChildren(new Option("Kies een antwoord", ""));
    for (const option of optionsFor(fields.find(field => field.id === source.value))) answer.add(new Option(option, option));
    if (value && ![...answer.options].some(option => option.value === value)) answer.add(new Option(value + " (verwijderd)", value));
    answer.value = value || "";
  }
  function show() {
    selectors.hidden = !current;
    source.replaceChildren(new Option("Kies een vraag", ""), ...fields.filter(field => optionsFor(field).length)
      .map(field => new Option(field.label || "Naamloze vraag", field.id)));
    if (current?.field && ![...source.options].some(option => option.value === current.field)) {
      source.add(new Option("Vraag ontbreekt of staat hieronder", current.field));
    }
    source.value = current?.field || "";
    answerOptions(current?.value);
  }
  source.onchange = () => {
    current = { field: source.value, value: "" };
    update(current);
    show();
  };
  answer.onchange = () => {
    current = { field: source.value, value: answer.value };
    update(current);
  };
  box.append(check(label, Boolean(current), enabled => {
    current = enabled ? { field: "", value: "" } : undefined;
    update(current);
    show();
  }), selectors);
  selectors.append(labelled("Vraag", source), labelled("Antwoord", answer));
  box.addEventListener("meld-fields-change", show);
  show();
  return box;
}

function removeRule(target, property, rule) {
  if (rule) target[property] = rule;
  else delete target[property];
  markDraft();
}

function refreshRules() {
  for (const rule of typeEditor.querySelectorAll("[data-field-rule]")) rule.dispatchEvent(new Event("meld-fields-change"));
}

function questionCard(type, field, expandedField) {
  const card = node("details", undefined, "meld-card");
  card.open = field === expandedField;
  const heading = node("summary", field.label || "Nieuwe vraag");
  const body = node("div", undefined, "meld-stack");
  const name = shortInput(field.label, 150);
  name.oninput = () => {
    field.label = name.value;
    heading.textContent = field.label || "Nieuwe vraag";
    refreshRules();
    markDraft();
  };
  const kind = node("select");
  kind.replaceChildren(...Object.entries(fieldTypes).map(([id, label]) => new Option(label, id)));
  kind.value = field.kind;
  kind.onchange = () => {
    field.kind = kind.value;
    if (field.kind === "choice") field.options = [];
    else delete field.options;
    markDraft();
    renderType(field);
  };
  const basics = node("div", undefined, "meld-grid");
  basics.append(labelled("Vraag", name), labelled("Antwoordtype", kind));
  body.append(basics, check("Verplicht", field.required, value => { field.required = value; markDraft(); }));
  if (field.kind === "choice") {
    const options = node("textarea");
    options.rows = 3;
    options.value = field.options.join("\n");
    options.oninput = () => {
      field.options = options.value.split("\n").map(option => option.trim()).filter(Boolean);
      refreshRules();
      markDraft();
    };
    body.append(labelled("Keuzes (één per regel)", options));
  }
  const position = type.fields.indexOf(field);
  body.append(ruleEditor("Alleen tonen na een bepaald antwoord", type.fields.slice(0, position), field.when,
    rule => removeRule(field, "when", rule)));
  const controls = orderControls(type.fields, field, () => { markDraft(); renderType(field); }, "Vraag");
  controls.append(button("Vraag verwijderen", () => {
    type.fields.splice(type.fields.indexOf(field), 1);
    markDraft();
    renderType();
  }, "meld-button meld-small"));
  body.append(controls);
  card.append(heading, body);
  return card;
}

function renderType(expandedField) {
  const type = types.find(item => item.id === selected);
  typeEditor.replaceChildren();
  if (!type) {
    typeEditor.append(node("p", "Maak een meldingstype aan om vragen toe te voegen.", "meld-note"));
    return;
  }
  const name = shortInput(type.name, 80);
  name.oninput = () => {
    type.name = name.value;
    typeSelect.selectedOptions[0].textContent = type.name || "Nieuw type";
    markDraft();
  };
  typeEditor.append(labelled("Naam van het meldingstype", name), check("Tonen onder Meldingen doen", type.enabled, value => {
    type.enabled = value;
    markDraft();
  }), ruleEditor("Automatisch behandelen als Ter info bij een bepaald antwoord", type.fields, type.infoWhen,
    rule => removeRule(type, "infoWhen", rule)));

  const actions = orderControls(types, type, () => { markDraft(); render(); }, "Meldingstype");
  actions.append(button("Voorbeeld bekijken", () => {
    $("#meld-preview-title").textContent = type.name || "Voorbeeld";
    renderQuestions($("#meld-preview-questions"), type);
    preview.showModal();
  }), button("Type verwijderen", () => {
    const index = types.indexOf(type);
    types.splice(index, 1);
    selected = (types[index] || types.at(-1))?.id || "";
    markDraft();
    render();
  }));
  typeEditor.append(actions, node("h3", "Vragen"), ...type.fields.map(field => questionCard(type, field, expandedField)));
  const add = button("+ Vraag toevoegen", () => {
    const fresh = { id: crypto.randomUUID(), label: "", kind: "text", required: false };
    type.fields.push(fresh);
    markDraft();
    renderType(fresh);
    $("details[open] input", typeEditor)?.focus();
  });
  add.disabled = type.fields.length >= 30;
  typeEditor.append(add);
}

function render() {
  typeSelect.replaceChildren(...types.map(type => new Option(type.name || "Nieuw type", type.id)));
  typeSelect.value = selected;
  typeSelect.disabled = types.length === 0;
  addType.disabled = types.length >= 30;
  renderType();
}

function showGate(message = "") {
  saveSession(managementKey, null);
  gate.hidden = false;
  editor.hidden = true;
  status.textContent = message;
}
async function load() {
  if (loading || publishing) return;
  loading = true;
  reload.disabled = true;
  status.textContent = "Meldingstypes laden…";
  try {
    const result = await call("/management/meldingstypes", { token: readSession(managementKey) });
    version = result.version;
    types = result.types;
    if (!types.some(type => type.id === selected)) selected = types[0]?.id || "";
    baseline = JSON.stringify(types);
    editor.hidden = false;
    gate.hidden = true;
    render();
    markDraft();
  } catch (error) {
    if (error.status === 401) showGate("Je managementsessie is verlopen.");
    else status.textContent = error.message;
  } finally {
    loading = false;
    reload.disabled = false;
  }
}

typeSelect.onchange = () => { selected = typeSelect.value; renderType(); };
addType.onclick = () => {
  const type = { id: crypto.randomUUID(), name: "", enabled: false,
    fields: [{ id: "contact", label: "Contactpersoon in de winkel", kind: "text", required: true }] };
  types.push(type);
  selected = type.id;
  markDraft();
  render();
  $("input", typeEditor)?.focus();
};
reload.onclick = () => {
  if (!dirty || confirm("Concept verwerpen en de gepubliceerde meldingstypes laden?")) load();
};
publish.onclick = async () => {
  if (!dirty || publishing) return;
  publishing = true;
  editor.inert = true;
  status.textContent = "Meldingstypes publiceren…";
  try {
    const result = await call("/management/meldingstypes", {
      token: readSession(managementKey), method: "POST", data: {
        version, types: types.map(type => ({ ...type, name: type.name.trim(),
          fields: type.fields.map(field => ({ ...field, label: field.label.trim() })) }))
      }
    });
    version = result.version;
    types = result.types;
    baseline = JSON.stringify(types);
    dirty = false;
    render();
    status.textContent = "Meldingstypes gepubliceerd.";
  } catch (error) {
    if (error.status === 401) showGate("Je managementsessie is verlopen. Je concept staat hier nog klaar.");
    else status.textContent = error.message;
  } finally {
    publishing = false;
    editor.inert = false;
    publish.disabled = !dirty;
  }
};
sessionGate(gate, status, { role: "management", onLogin: async () => {
  gate.hidden = true;
  editor.hidden = false;
  if (dirty) markDraft();
  else await load();
} });
function show() {
  if (readSession(managementKey)) {
    gate.hidden = true;
    if (version === undefined) load();
    else editor.hidden = false;
  } else showGate(dirty ? "Je managementsessie is verlopen. Je concept staat hier nog klaar." : "");
}
const panel = $("#meldingbeheer");
const observer = new MutationObserver(() => { if (!panel.hidden && !$("#adminApp").inert) show(); });
observer.observe(panel, { attributes: true, attributeFilter: ["hidden"] });
observer.observe($("#adminApp"), { attributes: true, attributeFilter: ["inert"] });
window.addEventListener("beforeunload", event => { if (dirty) { event.preventDefault(); event.returnValue = ""; } });
if (!panel.hidden && !panel.closest("[inert]")) show();
