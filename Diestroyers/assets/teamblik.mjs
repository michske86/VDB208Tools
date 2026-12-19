const control = document.querySelector("#teamblik-knop");
const panel = document.querySelector("#teamblik-paneel");
const rows = document.querySelector("#teamblik-resultaten");
const status = document.querySelector("#teamblik-status");
const updated = document.querySelector("#teamblik-update");
const updateLine = updated.parentElement;
const login = document.querySelector("#teamblik-login");
const password = document.querySelector("#teamblik-password");
const submit = login.querySelector("button");
const countdown = document.querySelector("#teamblik-countdown");
const closeButton = document.querySelector("#teamblik-close");
const assets = new URL("./", import.meta.url);
const versionUrl = new URL("../dashboard-version.json", assets);
const displayDuration = 10000;
const passwordHash = "c85d6abe3cea1cb877384f55a9dac59bbdc71830a5ff316014c3863283468281";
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
const points = new Intl.NumberFormat("nl-BE", { maximumFractionDigits: 2 });
const euros = new Intl.NumberFormat("nl-BE", {
  style: "currency", currency: "EUR", minimumFractionDigits: 0, maximumFractionDigits: 0
});
const yearChange = new Intl.NumberFormat("nl-BE", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero"
});
let snapshot;
let bundle;
let loading;
let lastCheck = 0;
let trigger = 0;
let closeTimer;
let countdownTimer;

function number(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const parsed = Number(String(value).replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function monthProgress(period, salesExtra) {
  const workingDays = number(salesExtra?.werkdagenMaand);
  const elapsedDays = number(salesExtra?.werkdagenVoorbij);
  if (workingDays > 0 && elapsedDays > 0) return Math.min(1, elapsedDays / workingDays);
  const now = new Date();
  const [year, month] = (period || "").split("-").map(Number);
  if (year !== now.getFullYear() || month !== now.getMonth() + 1) return 1;
  return Math.max(1, now.getDate() - 1) / new Date(year, month, 0).getDate();
}

function rating(result, expected) {
  if (result === null || !(expected > 0)) return "unknown";
  const performance = result / expected * 100;
  return performance >= 100 ? "good" : performance >= 90 ? "close" : "behind";
}

function readSellerResults(sellers, key, kind, progress) {
  const ratio = window.Diestroyers.calculations.servicePercentage;
  return sellers.map(seller => {
    const units = number(seller[key + "Stuks"]);
    const chances = number(seller[key + "Kansen"]);
    let result = null;
    if (kind === "count" || kind === "revenue") result = number(seller[key]);
    if (kind === "percent") result = number(seller[key + "Pct"]);
    if (kind === "ratio" && units !== null && chances !== null && (units !== 0 || chances !== 0)) {
      result = ratio(units, chances);
    }
    const absolute = kind === "count" || kind === "revenue";
    const target = number(seller[key + (absolute ? "Target" : "TargetPct")]);
    const expected = absolute && target !== null ? target * progress : target;
    return { name: String(seller.Naam ?? "").trim(), kind, result, units, chances, tone: rating(result, expected) };
  }).filter(seller => seller.name).sort((a, b) =>
    (b.result ?? -Infinity) - (a.result ?? -Infinity) || a.name.localeCompare(b.name, "nl-BE"));
}

function readStore(data, importStatus, salesExtra) {
  const clean = value => String(value ?? "").trim();
  const normalized = value => clean(value).toLowerCase();
  const period = data.map(row => clean(row.Periode)).filter(Boolean).sort().at(-1);
  const store = data.find(row => clean(row.Periode) === period &&
    (normalized(row.EntiteitType) === "winkel" || normalized(row.Naam) === "diest"));

  const ratio = window.Diestroyers.calculations.servicePercentage;
  const progress = monthProgress(period, salesExtra);
  const sellers = data.filter(row => clean(row.Periode) === period && normalized(row.EntiteitType) === "verkoper");
  const values = metrics.map(([label, key, kind]) => {
    const units = number(store?.[kind === "count" ? key : key + "Stuks"]);
    const chances = number(store?.[key + "Kansen"]);
    let result = null;
    if (kind === "count") result = units;
    if (kind === "percent") result = number(store?.[key + "Pct"]);
    if (kind === "ratio" && units !== null && chances !== null) result = ratio(units, chances);
    const target = number(store?.[kind === "count" ? "LifeTarget" : key + "TargetPct"]);
    const expected = kind === "count" && target !== null ? target * progress : target;
    let gap = null;
    const tone = rating(result, expected);
    if (result !== null && expected > 0) {
      if (kind === "ratio") gap = Math.max(0, Math.ceil(expected / 100 * Math.max(1, chances) - units));
      else if (kind === "count") gap = Math.max(0, Math.ceil(expected - result));
      else gap = Math.max(0, expected - result);
    }
    return { label, kind, result, units, chances, tone, gap, sellers: readSellerResults(sellers, key, kind, progress) };
  });
  const checkedAt = importStatus?.valid === true
    ? clean(importStatus.checkedAt).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/)
    : null;
  const stamp = checkedAt ? {
    datetime: checkedAt[1] + "-" + checkedAt[2] + "-" + checkedAt[3] + "T" + checkedAt[4] + ":" + checkedAt[5] + ":" + checkedAt[6],
    label: checkedAt[3] + "/" + checkedAt[2] + "/" + checkedAt[1] + " · " + checkedAt[4] + ":" + checkedAt[5]
  } : null;
  const matchingSalesPeriod = Boolean(period && clean(salesExtra?.periode) === period);
  const current = matchingSalesPeriod ? number(salesExtra.omzetMtdActueel) : null;
  const previous = matchingSalesPeriod ? number(salesExtra.omzetMtdLy) : null;
  const revenue = {
    total: current ?? number(store?.Omzet) ?? (matchingSalesPeriod ? number(salesExtra.omzetMaand) : null),
    change: current !== null && previous > 0 ? (current / previous - 1) * 100 : null,
    sellers: readSellerResults(sellers, "Omzet", "revenue", progress)
  };
  return { values, revenue, stamp };
}

function loadScript(url, targetsOnly = false) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    if (targetsOnly) script.setAttribute("data-targets-only", "");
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
    const configUrl = new URL("config-data.js", assets);
    configUrl.searchParams.set("cfg", Date.now());
    const [response, configResponse] = await Promise.all([versionUrl, configUrl].map(url =>
      fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6000) })));
    if (!response.ok || !configResponse.ok) throw new Error("Versiecontrole is mislukt.");
    const { format, dataRevision } = await response.json();
    const configSource = (await configResponse.text()).match(/^\s*window\.DIESTROYERS_CONFIG_DATA\s*=\s*([\s\S]+);\s*$/)?.[1];
    if (!configSource) throw new Error("Ongeldige targetconfiguratie.");
    const config = JSON.parse(configSource);
    if (format !== 2 || !/^[a-f0-9]{64}$/.test(dataRevision)) throw new Error("Ongeldige exportversie.");
    if (bundle?.revision !== dataRevision) {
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
      bundle = {
        revision: dataRevision,
        results: window.DIESTROYERS_RESULTATEN,
        imported: window.DIESTROYERS_IMPORT_STATUS,
        salesExtra: window.DIESTROYERS_SALES_EXTRA
      };
    }
    const configVersion = config.version || configSource;
    const day = new Date().toDateString();
    if (snapshot?.revision !== dataRevision || snapshot.configVersion !== configVersion || snapshot.day !== day) {
      window.DIESTROYERS_RESULTATEN = bundle.results;
      window.DIESTROYERS_CONFIG_DATA = config;
      await loadScript(new URL("data-bridge.js?v=tv-targets-2", assets), true);
      if (config.verwijderdeVerkopers?.length) {
        if (!window.ScorebladArchief?.purgeSource) await loadScript(new URL("archief.js?v=2", assets));
        window.ScorebladArchief.purgeSource(window, config.verwijderdeVerkopers);
      }
      snapshot = {
        revision: dataRevision, configVersion, day,
        ...readStore(window.DIESTROYERS_RESULTATEN, bundle.imported, bundle.salesExtra)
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

const toneLabels = {
  good: "Op koers",
  close: "Bijna op koers",
  behind: "Achter op schema",
  unknown: "Geen status beschikbaar"
};

function sellerRanking(sellers, kind) {
  const list = document.createElement("ul");
  list.className = "teamblik-sellers";
  if (kind === "count" || kind === "revenue") list.classList.add("teamblik-sellers-absolute");
  for (const seller of sellers) {
    const entry = document.createElement("li");
    entry.dataset.tone = seller.tone;
    const name = document.createElement("span");
    name.className = "teamblik-seller-name";
    name.textContent = seller.name;
    name.title = seller.name + " · " + toneLabels[seller.tone];
    const detail = document.createElement("small");
    detail.className = "teamblik-seller-counts";
    if (seller.units !== null && seller.chances !== null) {
      detail.textContent = counts.format(seller.units) + "/" + counts.format(seller.chances);
      detail.title = counts.format(seller.units) + " stuks / " + counts.format(seller.chances) + " kansen";
    } else if (seller.units !== null) {
      detail.textContent = counts.format(seller.units) + " st.";
    } else if (seller.chances !== null) {
      detail.textContent = counts.format(seller.chances) + " k.";
    }
    const actual = document.createElement("strong");
    actual.className = "teamblik-seller-result";
    actual.textContent = seller.result === null ? "—" : kind === "revenue" ? euros.format(seller.result)
      : kind === "count" ? counts.format(seller.result) : percentages.format(seller.result) + "%";
    const accessible = document.createElement("span");
    accessible.className = "visually-hidden";
    accessible.textContent = toneLabels[seller.tone];
    entry.append(name, detail, actual, accessible);
    list.append(entry);
  }
  return list;
}

function revenueRow({ total, change, sellers }) {
  const row = document.createElement("div");
  row.className = "teamblik-revenue";
  row.dataset.tone = change > 0 ? "good" : change < 0 ? "behind" : "unknown";
  const term = document.createElement("dt");
  term.textContent = "OMZET";
  term.setAttribute("aria-label", "Omzet van de maand tot nu toe");
  const value = document.createElement("dd");
  const actual = document.createElement("strong");
  actual.textContent = total === null ? "—" : euros.format(total);
  const comparison = document.createElement("span");
  comparison.className = "teamblik-gap";
  comparison.textContent = change === null ? "—" : yearChange.format(change) + "%";
  comparison.setAttribute("aria-label", change === null ? "Vergelijking met vorig jaar niet beschikbaar"
    : yearChange.format(change) + " procent tegenover dezelfde periode vorig jaar");
  value.append(actual, comparison, sellerRanking(sellers, "revenue"));
  row.append(term, value);
  return row;
}

function draw({ values, revenue, stamp }) {
  rows.replaceChildren(revenueRow(revenue));
  for (const { label, kind, result, units, chances, tone, gap, sellers } of values) {
    const row = document.createElement("div");
    row.dataset.tone = tone;
    const term = document.createElement("dt");
    term.textContent = label;
    const indication = document.createElement("span");
    indication.className = "visually-hidden";
    indication.textContent = toneLabels[tone];
    term.append(indication);
    const value = document.createElement("dd");
    const actual = document.createElement("strong");
    actual.textContent = result === null ? "—" : kind === "count" ? counts.format(result) + " stuks" : percentages.format(result) + "%";
    const detail = document.createElement("small");
    detail.className = "teamblik-counts";
    const showUnits = kind !== "count" && units !== null;
    const showChances = chances !== null;
    if (showUnits && showChances) {
      const visible = document.createElement("span");
      visible.setAttribute("aria-hidden", "true");
      visible.textContent = counts.format(units) + " / " + counts.format(chances);
      const accessible = document.createElement("span");
      accessible.className = "visually-hidden";
      accessible.textContent = counts.format(units) + " stuks / " + counts.format(chances) + " kansen";
      detail.append(visible, accessible);
    } else if (showUnits) detail.textContent = counts.format(units) + " stuks";
    else if (showChances) detail.textContent = counts.format(chances) + " kansen";
    const chase = document.createElement("span");
    chase.className = "teamblik-gap";
    if (gap === null) chase.textContent = "—";
    else if (gap === 0) chase.textContent = "Op koers";
    else if (kind === "percent") {
      chase.textContent = "+" + points.format(gap) + " pp";
      chase.setAttribute("aria-label", chase.textContent.replace(" pp", " procentpunt"));
    } else {
      chase.textContent = "+" + counts.format(gap) + (gap === 1 ? " stuk" : " stuks");
    }
    value.append(actual, detail, chase, sellerRanking(sellers, kind));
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
  clearInterval(countdownTimer);
  const restoreFocus = panel.contains(document.activeElement) && document.hasFocus();
  panel.hidden = true;
  control.setAttribute("aria-expanded", "false");
  panel.dataset.stage = "locked";
  countdown.hidden = true;
  countdown.textContent = "";
  login.reset();
  submit.disabled = false;
  password.removeAttribute("aria-invalid");
  rows.replaceChildren();
  rows.hidden = true;
  updateLine.hidden = true;
  status.hidden = true;
  updated.textContent = "";
  updated.removeAttribute("datetime");
  if (restoreFocus) control.focus({ preventScroll: true });
}

function open() {
  trigger++;
  panel.dataset.stage = "locked";
  login.hidden = false;
  login.reset();
  status.hidden = true;
  countdown.hidden = true;
  control.setAttribute("aria-expanded", "true");
  panel.hidden = false;
  password.focus({ preventScroll: true });
}

function startCountdown() {
  const end = performance.now() + displayDuration;
  countdown.hidden = false;
  function tick() {
    const remaining = Math.max(0, Math.ceil((end - performance.now()) / 1000));
    if (!remaining) {
      close();
      return;
    }
    countdown.textContent = remaining + " s";
  }
  tick();
  countdownTimer = setInterval(tick, 100);
  closeTimer = setTimeout(close, displayDuration);
}

login.addEventListener("submit", async event => {
  event.preventDefault();
  if (submit.disabled || panel.hidden || panel.dataset.stage !== "locked") return;
  const current = ++trigger;
  submit.disabled = true;
  status.hidden = true;
  const entered = password.value;
  password.value = "";
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(entered));
    if (current !== trigger) return;
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    if (hash !== passwordHash) {
      password.setAttribute("aria-invalid", "true");
      status.textContent = "Onjuist wachtwoord.";
      status.hidden = false;
      password.focus({ preventScroll: true });
      return;
    }
    password.removeAttribute("aria-invalid");
    login.hidden = true;
    panel.dataset.stage = "loading";
    status.textContent = "Resultaten laden…";
    status.hidden = false;
    const data = await getSnapshot();
    if (current !== trigger) return;
    panel.dataset.stage = "results";
    draw(data);
    closeButton.focus({ preventScroll: true });
    startCountdown();
  } catch {
    if (current !== trigger) return;
    panel.dataset.stage = "locked";
    login.hidden = false;
    status.textContent = "De winkelresultaten konden niet worden geladen. Probeer opnieuw.";
    status.hidden = false;
    password.focus({ preventScroll: true });
  } finally {
    if (current === trigger) submit.disabled = false;
  }
});

password.addEventListener("input", () => {
  password.removeAttribute("aria-invalid");
  status.hidden = true;
});
control.addEventListener("click", () => {
  if (panel.hidden) open();
  else close();
});
closeButton.addEventListener("click", close);
document.addEventListener("pointerdown", event => {
  if (!control.contains(event.target) && !panel.contains(event.target)) close();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !panel.hidden) {
    event.preventDefault();
    close();
  }
});
document.addEventListener("visibilitychange", () => { if (document.hidden) close(); });
window.addEventListener("blur", close);
window.addEventListener("pagehide", close);