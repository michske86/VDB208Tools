"use strict";

const columns = [
  "Productgroep", "Codic", "Artikelnaam", "St.", "Ga.",
  "Verkoop keten 30 d", "Verkoop keten 7 d", "Verkoopprijs",
  "Verkoop winkel 30 d", "Verkoop winkel 7 d", "In Shop",
  "Melding", "dMMX", "MMX", "In Depot", "PlanOrdSupl",
  "Transfer 1", "Transfer 2", "Transfer 3", "Transfer 4", "Transfer 5", "Transferstatus / datum",
];
const numericColumns = new Set([5, 6, 7, 8, 9, 10, 14, 15, 16, 17, 18, 19, 20]);
const hiddenColumns = new Set([5, 6, 8, 9, 11, 15, 16, 17, 18, 19, 20, 21]);
const pageSize = 100;
const numberFormat = new Intl.NumberFormat("nl-BE");
const groupOrder = new Intl.Collator("nl-BE", { numeric: true });
const fields = { group: 0, codic: 1, name: 2, status: 3, gamma: 4, price: 7, shop: 10, dynamicMinimax: 12, minimax: 13 };

function code(value) {
  // The export marks leaders with .*** L. and wraps the other codes in periods.
  return value.replace(/^[.*\s]+|[.*\s]+$/g, "").toUpperCase();
}

function shopStock(article) {
  const value = article[fields.shop];
  return value === "." ? 0 : Number(value);
}

function price(article) {
  const value = article[fields.price];
  const amount = Number(value.replace(",", "."));
  return value && Number.isFinite(amount) ? amount : -Infinity;
}

function hasMinimax(value) {
  return value !== "" && value !== ".";
}

const listFilters = {
  stock: (article) => selectedGroups.has(article[fields.group])
    && (shopStock(article) > 0 || hasMinimax(article[fields.dynamicMinimax]) || hasMinimax(article[fields.minimax])),
  "shop-s": (article) => code(article[fields.status]) === "S" && shopStock(article) > 0,
  "packed-s": (article) => code(article[fields.status]) === "S" && shopStock(article) > 1,
  "return-de": (article) => ["D", "E"].includes(code(article[fields.gamma])) && shopStock(article) > 0,
  demo: (article) => shopStock(article) > 0
    && /(?<![\p{L}\p{N}])(?:demo|display|dummies)(?![\p{L}\p{N}])/iu.test(article[fields.name]),
  "leader-stock": (article) => code(article[fields.status]) === "L" && shopStock(article) > 0,
  "leader-empty": (article) => code(article[fields.status]) === "L" && shopStock(article) < 1,
};

const status = document.querySelector("#status");
const instructions = document.querySelector("#stappenplan");
const localFile = document.querySelector("#bestand");
const replaceFileButton = document.querySelector("#bestand-vervangen");
const region = document.querySelector("#tabelregio");
const header = document.querySelector("#kolommen");
const body = document.querySelector("#artikelen");
const pagination = document.querySelector("#paginering");
const range = document.querySelector("#bereik");
const pageButtons = document.querySelector("#pagina-knoppen");
const previous = document.querySelector("#vorige");
const next = document.querySelector("#volgende");
const filters = document.querySelector("#filters");
const codicSearch = document.querySelector("#codic-zoeken");
const listMenu = document.querySelector("#lijst-menu");
const listSummary = listMenu.querySelector("summary");
const listLabel = document.querySelector("#lijst-label");
const listChoices = [...listMenu.querySelectorAll("button[data-list]")];
const listSort = document.querySelector("#lijst-sorteren");
const printButton = document.querySelector("#lijst-afdrukken");
const printTitle = document.querySelector("#print-titel");
const printMeta = document.querySelector("#print-meta");
const printTable = document.querySelector("#print-tabel");
const groupButton = document.querySelector("#groepen-openen");
const groupDialog = document.querySelector("#groepen-kiezen");
const groupCount = document.querySelector("#groepen-aantal");
const groupSelection = document.querySelector("#groepen-selectie");
const clearGroups = document.querySelector("#groepen-wissen");
const groupSearch = document.querySelector("#groepen-zoeken");
const groupList = document.querySelector("#groepen");
const noGroups = document.querySelector("#groepen-leeg");
const selectedGroups = new Set();

let activeList = listChoices[0];
let articles = [];
let filteredArticles = [];
let visibleColumns = [];
let page = 0;
let latestFile;
let currentSource = "";

function decodeCsv(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;

  function finishField() {
    row.push(value.trim());
    value = "";
  }

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') {
        value += character;
      } else if (text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = false;
      }
    } else if (character === '"' && value === "") {
      quoted = true;
    } else if (character === ",") {
      finishField();
    } else if (character === "\n" || character === "\r") {
      finishField();
      rows.push(row);
      row = [];
      if (character === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      value += character;
    }
  }

  if (quoted) throw new Error("Onvolledige CSV");
  if (row.length || value) {
    finishField();
    rows.push(row);
  }
  return rows;
}

function readArticles(bytes) {
  return parseCsv(decodeCsv(bytes)).filter((row) =>
    row.length >= columns.length && /^\d+$/.test(row[1]) && row[0] && row[2],
  );
}

function createRows(articlesToRender) {
  const fragment = document.createDocumentFragment();
  for (const article of articlesToRender) {
    const row = fragment.appendChild(document.createElement("tr"));
    for (const index of visibleColumns) {
      const cell = row.insertCell();
      cell.textContent = article[index] ?? "";
      if (numericColumns.has(index)) cell.className = "numeric";
    }
  }
  return fragment;
}

function renderPage() {
  const first = page * pageSize;
  const count = filteredArticles.length;
  const last = Math.min(first + pageSize, count);
  body.replaceChildren(createRows(filteredArticles.slice(first, last)));
  printButton.disabled = count === 0;
  region.hidden = count === 0;
  pageButtons.hidden = count <= pageSize;
  if (count === 1) {
    range.textContent = "1 artikel";
  } else if (count > 1) {
    range.textContent = `${numberFormat.format(first + 1)}–${numberFormat.format(last)} van ${numberFormat.format(count)} artikelen`;
  } else if (codicSearch.value.trim()) {
    range.textContent = "Geen artikelen gevonden voor deze Codic.";
  } else {
    range.textContent = activeList.dataset.list === "stock" && !selectedGroups.size
      ? "Kies één of meer productgroepen om de stocklijst te tonen."
      : "Geen artikelen gevonden voor deze lijst.";
  }
  previous.disabled = first === 0;
  next.disabled = last === count;
  region.scrollTop = 0;
}

function findCodic(query) {
  const exact = articles.filter((article) => article[fields.codic] === query);
  return exact.length ? exact : articles.filter((article) => article[fields.codic].startsWith(query));
}

function updateResults() {
  const query = codicSearch.value.trim();
  const list = activeList.dataset.list;
  const stockList = list === "stock";
  const filter = listFilters[list];
  listSummary.setAttribute("aria-disabled", String(Boolean(query)));
  listLabel.textContent = query ? "Codic-resultaten" : activeList.textContent;
  if (query) listMenu.open = false;
  groupButton.hidden = Boolean(query) || !stockList;
  if (query) {
    filteredArticles = findCodic(query);
  } else {
    filteredArticles = filter ? articles.filter(filter) : articles;
  }
  if (listSort.value === "group") {
    filteredArticles = [...filteredArticles].sort((left, right) =>
      groupOrder.compare(left[fields.group], right[fields.group]),
    );
  } else if (listSort.value === "price" || (listSort.value === "default" && !query && stockList)) {
    filteredArticles = [...filteredArticles].sort((left, right) => price(right) - price(left));
  }
  const count = numberFormat.format(selectedGroups.size);
  groupCount.textContent = count;
  groupSelection.textContent = `${count} geselecteerd`;
  clearGroups.disabled = !selectedGroups.size;
  page = 0;
  region.scrollLeft = 0;
  renderPage();
}

function searchKey(value) {
  return value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

function filterGroupOptions() {
  const query = searchKey(groupSearch.value.trim());
  let matches = 0;
  for (const option of groupList.children) {
    option.hidden = !option.dataset.search.includes(query);
    if (!option.hidden) matches += 1;
  }
  noGroups.hidden = matches > 0;
}

function resetGroupOptions() {
  selectedGroups.clear();
  groupSearch.value = "";
  const groups = [...new Set(articles.map((article) => article[fields.group]))].sort(groupOrder.compare);
  groupList.replaceChildren(...groups.map((group) => {
    const option = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = group;
    option.dataset.search = searchKey(group);
    option.append(checkbox, group);
    return option;
  }));
  filterGroupOptions();
}

function selectList(choice) {
  activeList.setAttribute("aria-pressed", "false");
  activeList = choice;
  activeList.setAttribute("aria-pressed", "true");
  updateResults();
}

function displayArticles(rows) {
  articles = rows;
  // The export appends empty CSV fields after the last column.
  const columnCount = rows.reduce((count, row) => {
    let length = row.length;
    while (length > count && row[length - 1] === "") length -= 1;
    return Math.max(count, length);
  }, columns.length);
  visibleColumns = Array.from({ length: columnCount }, (_, index) => index)
    .filter((index) => !hiddenColumns.has(index));
  const row = document.createElement("tr");
  for (const index of visibleColumns) {
    const cell = row.appendChild(document.createElement("th"));
    cell.scope = "col";
    cell.textContent = columns[index] ?? `Kolom ${index + 1}`;
    if (numericColumns.has(index)) cell.className = "numeric";
  }
  header.replaceChildren(row);
  resetGroupOptions();
  codicSearch.value = "";
  listSort.value = "default";
  listMenu.open = false;
  filters.hidden = false;
  pagination.hidden = false;
  replaceFileButton.hidden = false;
  selectList(listChoices[0]);
}

function preparePrint() {
  const query = codicSearch.value.trim();
  const label = query ? `Codic ${query}` : activeList.textContent;
  const count = filteredArticles.length;
  printTitle.textContent = `Minimax Analyse · ${label}`;
  printMeta.textContent = `Diest (208) · ${numberFormat.format(count)} ${count === 1 ? "artikel" : "artikelen"}`;
  printTable.hidden = count === 0;
  printTable.tHead.replaceChildren(...Array.from(header.children, (row) => row.cloneNode(true)));
  printTable.tBodies[0].replaceChildren(createRows(filteredArticles));
}

function setStatus(message, error = false) {
  status.textContent = message;
  status.toggleAttribute("data-error", error);
}

async function load(file) {
  latestFile = file;
  const source = file.name;
  setStatus(`${source} inlezen…`);

  try {
    const bytes = await file.arrayBuffer();
    if (latestFile !== file) return;
    const rows = readArticles(bytes);
    if (!rows.length) throw new Error("Geen artikelregels gevonden");
    displayArticles(rows);
    currentSource = source;
    setStatus(`${source} · ${numberFormat.format(rows.length)} artikelen ingelezen`);
    if (instructions.contains(document.activeElement)) instructions.querySelector("summary").focus();
    instructions.open = false;
  } catch {
    if (latestFile !== file) return;
    const message = "Geen geldige minimaxexport gevonden. Kies de MMX file die je bij stap 2 hebt gedownload.";
    setStatus(currentSource ? `${message} De tabel toont nog de gegevens uit ${currentSource}.` : message, true);
  } finally {
    if (latestFile === file) latestFile = undefined;
  }
}

for (const button of [document.querySelector("#bestand-kiezen"), replaceFileButton]) {
  button.addEventListener("click", () => localFile.click());
}
localFile.addEventListener("change", () => {
  const [file] = localFile.files;
  localFile.value = "";
  if (file) load(file);
});
codicSearch.addEventListener("input", updateResults);
listSort.addEventListener("change", updateResults);
printButton.addEventListener("click", () => window.print());
window.addEventListener("beforeprint", preparePrint);
window.addEventListener("afterprint", () => printTable.tBodies[0].replaceChildren());
listSummary.addEventListener("click", (event) => {
  if (codicSearch.value.trim()) event.preventDefault();
});
listMenu.addEventListener("click", (event) => {
  const choice = event.target.closest("button[data-list]");
  if (!choice) return;
  listMenu.open = false;
  selectList(choice);
  if (choice.dataset.list === "stock" && !selectedGroups.size) {
    groupButton.focus();
    groupDialog.showModal();
  } else {
    listSummary.focus();
  }
});
listMenu.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && listMenu.open) {
    listMenu.open = false;
    listSummary.focus();
  }
});
document.addEventListener("click", (event) => {
  if (listMenu.open && !listMenu.contains(event.target)) listMenu.open = false;
});
groupButton.addEventListener("click", () => groupDialog.showModal());
clearGroups.addEventListener("click", () => {
  for (const checkbox of groupList.querySelectorAll("input:checked")) checkbox.checked = false;
  selectedGroups.clear();
  updateResults();
  groupSearch.focus();
});
groupSearch.addEventListener("input", filterGroupOptions);
groupList.addEventListener("change", (event) => {
  const { checked, value } = event.target;
  if (checked) selectedGroups.add(value);
  else selectedGroups.delete(value);
  updateResults();
});
previous.addEventListener("click", () => {
  page -= 1;
  renderPage();
});
next.addEventListener("click", () => {
  page += 1;
  renderPage();
});
