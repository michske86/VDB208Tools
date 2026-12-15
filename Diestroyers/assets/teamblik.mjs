const control = document.querySelector("#teamblik-knop");
const panel = document.querySelector("#teamblik-paneel");
const rows = document.querySelector("#teamblik-resultaten");
const status = document.querySelector("#teamblik-status");
const updated = document.querySelector("#teamblik-update");
const updateLine = updated.parentElement;
const assets = new URL("./", import.meta.url);
const versionUrl = new URL("../dashboard-version.json", assets);
const touchDuration = 6000;
const metrics = [
  ["LIFE", "Life", "count"],
  ["INS", "Insurance", "ratio"],
  ["DSP", "DSP", "ratio"],
  ["ABO", "Abo", "ratio"],
  ["SPG", "SPG", "ratio"],
  ["SRP", "SRP", "ratio"],
  ["LINK", "Link", "percent"]
];

const counts = new Intl.NumberFormat("nl-BE", { maximumFractionDigits: 0 });
const percentages = new Intl.NumberFormat("nl-BE", { maximumFractionDigits: 1 });
let snapshot;
let loading;
let lastCheck = 0;
let trigger = 0;
let closeTimer;
let pointer = "";

function number(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const parsed = Number(String(value).replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function readStore(data, importStatus) {
  const clean = value => String(value ?? "").trim();
  const normalized = value => clean(value).toLowerCase();
  const period = data.map(row => clean(row.Periode)).filter(Boolean).sort().at(-1);
  const store = data.find(row => clean(row.Periode) === period &&
    (normalized(row.EntiteitType) === "winkel" || normalized(row.Naam) === "diest"));

  const ratio = window.Diestroyers.calculations.servicePercentage;
  const values = metrics.map(([label, key, kind]) => {
    const units = number(store?.[kind === "count" ? key : key + "Stuks"]);
    const chances = number(store?.[key + "Kansen"]);
    let result = null;
    if (kind === "count") result = units;
    if (kind === "percent") result = number(store?.[key + "Pct"]);
    if (kind === "ratio" && units !== null && chances !== null) result = ratio(units, chances);
    return { label, kind, result, units, chances };
  });
  const checkedAt = importStatus?.valid === true
    ? clean(importStatus.checkedAt).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/)
    : null;
  const stamp = checkedAt ? {
    datetime: checkedAt[1] + "-" + checkedAt[2] + "-" + checkedAt[3] + "T" + checkedAt[4] + ":" + checkedAt[5] + ":" + checkedAt[6],
    label: checkedAt[3] + "/" + checkedAt[2] + "/" + checkedAt[1] + " · " + checkedAt[4] + ":" + checkedAt[5]
  } : null;
  return { values, stamp };
}

function loadScript(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    function finish(callback, value) {
      clearTimeout(timer);
      script.remove();
      callback(value);
    }
    const timer = setTimeout(() => finish(reject, new Error("Bron laden duurde te lang.")), 12000);
    script.onload = () => finish(resolve);
    script.onerror = () => finish(reject, new Error("Bron laden is mislukt."));
    script.src = url.href;
    document.head.append(script);
  });
}

function getSnapshot() {
  if (loading) return loading;
  if (snapshot && Date.now() - lastCheck < 15000) return Promise.resolve(snapshot);

  loading = (async () => {
    const response = await fetch(versionUrl, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error("Versiecontrole is mislukt.");
    const { format, dataRevision } = await response.json();
    if (format !== 2 || !/^[a-f0-9]{64}$/.test(dataRevision)) throw new Error("Ongeldige exportversie.");
    if (snapshot?.revision !== dataRevision) {
      const dashboardUrl = new URL("dashboard-data.js", assets);
      dashboardUrl.searchParams.set("rev", dataRevision);
      const calculationsUrl = new URL("calculations.js?v=3", assets);
      await Promise.all([
        loadScript(dashboardUrl),
        typeof window.Diestroyers?.calculations?.servicePercentage === "function" ? undefined : loadScript(calculationsUrl)
      ]);
      if (window.DIESTROYERS_DATA_REVISION !== dataRevision || !Array.isArray(window.DIESTROYERS_RESULTATEN)) {
        throw new Error("De uitvoer hoort bij een andere revisie.");
      }
      snapshot = {
        revision: dataRevision,
        ...readStore(window.DIESTROYERS_RESULTATEN, window.DIESTROYERS_IMPORT_STATUS)
      };
    }
    lastCheck = Date.now();
    return snapshot;
  })().catch(error => {
    if (snapshot) return snapshot;
    throw error;
  }).finally(() => { loading = undefined; });

  return loading;
}

function draw({ values, stamp }) {
  rows.replaceChildren();
  for (const { label, kind, result, units, chances } of values) {
    const term = document.createElement("dt");
    term.textContent = label;
    const value = document.createElement("dd");
    const actual = document.createElement("strong");
    actual.textContent = result === null ? "—" : kind === "count" ? counts.format(result) + " stuks" : percentages.format(result) + "%";
    const detail = document.createElement("span");
    detail.textContent = [
      kind !== "count" && units !== null ? counts.format(units) + " stuks" : "",
      chances !== null ? counts.format(chances) + " kansen" : ""
    ].filter(Boolean).join(" / ");
    value.append(actual, detail);
    const row = document.createElement("div");
    row.append(term, value);
    rows.append(row);
  }
  status.hidden = true;
  rows.hidden = false;
  updateLine.hidden = false;
  if (stamp) updated.dateTime = stamp.datetime;
  else updated.removeAttribute("datetime");
  updated.textContent = stamp?.label || "onbekend";
}

function close() {
  if (panel.hidden) return;
  trigger++;
  clearTimeout(closeTimer);
  panel.hidden = true;
  control.setAttribute("aria-expanded", "false");
  rows.replaceChildren();
  updated.textContent = "";
  updated.removeAttribute("datetime");
}

async function open(event) {
  const current = ++trigger;
  const touch = event.pointerType === "touch" || event.pointerType === "pen" ||
    (!event.pointerType && event.detail > 0 && (pointer === "touch" || pointer === "pen" || matchMedia("(hover: none)").matches));
  control.setAttribute("aria-expanded", "true");
  rows.hidden = true;
  updateLine.hidden = true;
  status.hidden = false;
  status.textContent = "Resultaten laden…";
  panel.hidden = false;
  if (touch) closeTimer = setTimeout(close, touchDuration);
  try {
    const data = await getSnapshot();
    if (current !== trigger) return;
    draw(data);
    if (touch) {
      clearTimeout(closeTimer);
      closeTimer = setTimeout(close, touchDuration);
    }
  } catch {
    if (current === trigger) status.textContent = "De winkelresultaten konden niet worden geladen. Probeer opnieuw.";
  }
}

control.addEventListener("pointerdown", event => { pointer = event.pointerType; });
control.addEventListener("click", event => {
  if (panel.hidden) open(event);
  else close();
});
control.addEventListener("pointerleave", event => {
  if (event.pointerType === "mouse") close();
});
control.addEventListener("blur", close);
document.addEventListener("pointerdown", event => {
  if (!control.contains(event.target) && !panel.contains(event.target)) close();
});
document.addEventListener("keydown", event => { if (event.key === "Escape") close(); });
document.addEventListener("visibilitychange", () => { if (document.hidden) close(); });
window.addEventListener("blur", close);
window.addEventListener("pagehide", close);
window.addEventListener("scroll", close, { capture: true, passive: true });
