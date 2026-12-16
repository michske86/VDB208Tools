"use strict";

const columns = [
  "Productgroep", "Artikelnummer", "Artikelnaam", "Artikelstatus", "Klasse",
  "Verkoop keten 30 d", "Verkoop keten 7 d", "Verkoopprijs",
  "Verkoop winkel 30 d", "Verkoop winkel 7 d", "Beschikbaar winkel",
  "Melding", "Soc+Expo", "Minimax", "Beschikbaar depot", "PlanOrdSupl",
  "Transfer 1", "Transfer 2", "Transfer 3", "Transfer 4", "Transfer 5", "Transferstatus / datum",
];
const numericColumns = new Set([5, 6, 7, 8, 9, 10, 14, 15, 16, 17, 18, 19, 20]);
const pageSize = 100;
const numberFormat = new Intl.NumberFormat("nl-BE");

const status = document.querySelector("#status");
const sourceLink = document.querySelector("#intranet-bron");
const loadButton = document.querySelector("#intranet-laden");
const localFile = document.querySelector("#bestand");
const region = document.querySelector("#tabelregio");
const header = document.querySelector("#kolommen");
const body = document.querySelector("#artikelen");
const pagination = document.querySelector("#paginering");
const range = document.querySelector("#bereik");
const previous = document.querySelector("#vorige");
const next = document.querySelector("#volgende");

let articles = [];
let columnCount = columns.length;
let page = 0;
let activeLoad;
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

function renderPage() {
  const first = page * pageSize;
  const last = Math.min(first + pageSize, articles.length);
  const fragment = document.createDocumentFragment();
  for (const article of articles.slice(first, last)) {
    const row = fragment.appendChild(document.createElement("tr"));
    for (let index = 0; index < columnCount; index += 1) {
      const cell = row.insertCell();
      cell.textContent = article[index] ?? "";
      if (numericColumns.has(index)) cell.className = "numeric";
    }
  }
  body.replaceChildren(fragment);
  range.textContent = `${numberFormat.format(first + 1)}–${numberFormat.format(last)} van ${numberFormat.format(articles.length)} artikelen`;
  previous.disabled = first === 0;
  next.disabled = last === articles.length;
  region.scrollTop = 0;
}

function displayArticles(rows) {
  articles = rows;
  page = 0;
  // The export appends empty CSV fields after the last column.
  columnCount = rows.reduce((count, row) => {
    let length = row.length;
    while (length > count && row[length - 1] === "") length -= 1;
    return Math.max(count, length);
  }, columns.length);
  const row = document.createElement("tr");
  for (let index = 0; index < columnCount; index += 1) {
    const cell = row.appendChild(document.createElement("th"));
    cell.scope = "col";
    cell.textContent = columns[index] ?? `Kolom ${index + 1}`;
    if (numericColumns.has(index)) cell.className = "numeric";
  }
  header.replaceChildren(row);
  region.hidden = false;
  pagination.hidden = false;
  region.scrollLeft = 0;
  renderPage();
}

function setStatus(message, error = false) {
  status.textContent = message;
  status.toggleAttribute("data-error", error);
}

async function load(file) {
  activeLoad?.abort();
  const request = new AbortController();
  activeLoad = request;
  const source = file ? file.name : "Intranet";
  loadButton.disabled = !file;
  setStatus(file ? `${source} inlezen…` : "CSV ophalen van het intranet…");

  try {
    let response = file;
    if (!file) {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
      response = await fetch(sourceLink.href, { cache: "no-store", credentials: "include", signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    }
    const bytes = await response.arrayBuffer();
    if (request.signal.aborted) return;
    const rows = readArticles(bytes);
    if (!rows.length) throw new Error("Geen artikelregels gevonden");
    displayArticles(rows);
    currentSource = source;
    setStatus(`${source} · ${numberFormat.format(rows.length)} artikelen ingelezen`);
  } catch {
    if (request.signal.aborted) return;
    const message = file
      ? "Geen geldige minimaxexport gevonden. Kies het bestand WSH_MM_SHOP.csv."
      : "CSV ophalen mislukt. Open de CSV via het intranet en kies het gedownloade bestand hier.";
    setStatus(currentSource ? `${message} De tabel toont nog de gegevens uit ${currentSource}.` : message, true);
  } finally {
    if (activeLoad === request) {
      activeLoad = undefined;
      loadButton.disabled = false;
    }
  }
}

loadButton.addEventListener("click", () => load());
document.querySelector("#bestand-kiezen").addEventListener("click", () => localFile.click());
localFile.addEventListener("change", () => {
  const [file] = localFile.files;
  localFile.value = "";
  if (file) load(file);
});
previous.addEventListener("click", () => {
  page -= 1;
  renderPage();
});
next.addEventListener("click", () => {
  page += 1;
  renderPage();
});

if (location.protocol !== "file:") load();
