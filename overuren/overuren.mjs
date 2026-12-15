const $ = id => document.getElementById(id);
const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
const api = local ? "http://localhost:8791" : "https://diestroyers-208-overuren.michske86.workers.dev";
const clock = new Intl.DateTimeFormat("nl-BE", {
  dateStyle: "short", timeStyle: "short", timeZone: "Europe/Brussels"
});
const names = new Intl.Collator("nl-BE", { sensitivity: "base" });
const routes = /^#(kaart|archief)\/([a-f0-9-]{36})$/;
let adminToken = null;
let activePeople = [];
let archivedPeople = [];
let openCard = null;
let loadNumber = 0;
let archiveLoadNumber = 0;
const pendingIds = new WeakMap();

function message(value = "", isError = false) {
  $("status").classList.toggle("error", isError);
  $("status").textContent = value;
}

function lockAdmin() {
  adminToken = null;
  archivedPeople = [];
  $("archived-team").replaceChildren();
  $("admin-content").hidden = true;
  $("admin-login").hidden = false;
  $("admin-login").reset();
}

async function request(path, { data, admin = false, method = data ? "POST" : "GET" } = {}) {
  const headers = {};
  const token = admin ? adminToken : null;
  if (token) headers["X-Admin-Session"] = "Bearer " + token;
  if (data) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(api + path, {
      method,
      headers,
      body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(12000)
    });
  } catch {
    throw new Error("Verbinding met Overuren mislukt. Probeer opnieuw.");
  }
  if (response.status === 204) return;
  const payload = await response.json().catch(() => ({}));
  if (response.status === 403 && admin && token === adminToken) lockAdmin();
  if (!response.ok) {
    const issue = new Error(payload.message || "Overuren is tijdelijk niet beschikbaar. Probeer opnieuw.");
    issue.status = response.status;
    throw issue;
  }
  return payload;
}

function formatAmount(value, showPlus = false) {
  const absolute = Math.abs(value);
  const sign = value < 0 ? "−" : value > 0 && showPlus ? "+" : "";
  return sign + Math.floor(absolute / 60) + " u " + String(absolute % 60).padStart(2, "0");
}

function amount(element, value, showPlus = false) {
  element.textContent = formatAmount(value, showPlus);
  element.classList.toggle("positive", value > 0);
  element.classList.toggle("negative", value < 0);
}

function sorted(people) {
  return people.sort((first, second) => names.compare(first.name, second.name));
}

function node(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function personList(container, people, mode = "active") {
  if (!people.length) {
    container.replaceChildren(node("p", "muted", mode === "archive" ? "Het personeelsarchief is leeg." : "Er zijn nog geen actieve personeelsleden."));
    return;
  }
  const list = node("ul", "roster");
  for (const person of people) {
    const item = node("li");
    const name = node("span", "person-name", person.name);
    if (mode === "manage") {
      const row = node("div", "manage-row");
      const button = node("button", "", "Archiveren");
      button.type = "button";
      button.setAttribute("aria-label", person.name + " archiveren");
      button.addEventListener("click", () => confirmArchive(person));
      row.append(name, button);
      item.append(row);
    } else {
      const link = node("a", "person-link");
      link.href = (mode === "archive" ? "#archief/" : "#kaart/") + person.id;
      const initials = person.name.split(" ").slice(0, 2).map(part => [...part][0]).join("").toLocaleUpperCase("nl-BE");
      const icon = node("span", "initials", initials);
      const arrow = node("span", "arrow", "›");
      icon.setAttribute("aria-hidden", "true");
      arrow.setAttribute("aria-hidden", "true");
      const balance = node("span", "amount");
      amount(balance, person.balance);
      link.append(icon, name, balance, arrow);
      if (mode === "archive") {
        const row = node("div", "archive-row");
        const button = node("button", "delete-person", "Definitief verwijderen");
        button.type = "button";
        button.setAttribute("aria-label", person.name + " definitief verwijderen");
        button.addEventListener("click", () => confirmDelete(person));
        row.append(link, button);
        item.append(row);
      } else {
        item.append(link);
      }
    }
    list.append(item);
  }
  container.replaceChildren(list);
}

function renderOverview(data) {
  activePeople = sorted(data.people);
  amount($("store-balance"), data.balance);
  $("team-count").textContent = activePeople.length + " actief";
  personList($("team"), activePeople);
  if (adminToken) personList($("manage-team"), activePeople, "manage");
}

function renderCard(data, archived) {
  const { person, movements } = data;
  openCard = { id: person.id, archived };
  $("back-overview").href = archived ? "#beheer" : "#";
  $("back-overview").textContent = archived ? "← Adminmodule" : "← Overzicht";
  $("card-type").textContent = archived ? "Gearchiveerde overurenkaart" : "Overurenkaart";
  $("card-name").textContent = person.name;
  amount($("person-balance"), person.balance);
  $("add-movement").hidden = archived;
  $("movements").hidden = !movements.length;
  $("no-movements").hidden = Boolean(movements.length);
  const rows = document.createDocumentFragment();
  for (const movement of movements) {
    const row = node("tr");
    const date = new Date(movement.recorded_at);
    const time = node("time", "", clock.format(date));
    time.dateTime = date.toISOString();
    const booked = node("td");
    booked.append(time);
    const change = node("td", "amount");
    amount(change, movement.minutes, true);
    row.append(booked, change, node("td", "", movement.reason));
    rows.append(row);
  }
  $("history").replaceChildren(rows);
  $("print-date").textContent = "Opgevraagd op " + clock.format(new Date()) + " · Belgische tijd";
}

async function loadArchive() {
  const token = adminToken;
  const load = ++archiveLoadNumber;
  const { people } = await request("/admin/people", { admin: true });
  if (!token || token !== adminToken || load !== archiveLoadNumber) return;
  archivedPeople = sorted(people);
  personList($("archived-team"), archivedPeople, "archive");
}

function replaceHash(hash) {
  history.replaceState(null, "", location.pathname + location.search + hash);
}

async function loadPage({ focus = false, preserveMessage = false } = {}) {
  const load = ++loadNumber;
  const hash = location.hash;
  const route = hash.match(routes);
  if (!preserveMessage) message();
  if (focus) {
    $("card").hidden = true;
    $("overview").hidden = Boolean(route);
    $("export").disabled = true;
  }
  try {
    if (route) {
      const [, view, id] = route;
      const archived = view === "archief";
      if (archived && (!adminToken || !archivedPeople.some(person => person.id === id))) {
        replaceHash("#beheer");
        return loadPage({ focus: true });
      }
      const data = await request((archived ? "/admin" : "") + "/people/" + id, { admin: archived });
      if (load !== loadNumber) return;
      if (archived && !adminToken) return;
      if (openCard?.id !== id) $("add-movement").reset();
      renderCard(data, archived);
      $("overview").hidden = true;
      $("card").hidden = false;
      $("export").disabled = false;
      if (focus) $("card-name").focus();
    } else {
      const data = await request("/people");
      if (load !== loadNumber) return;
      renderOverview(data);
      openCard = null;
      $("card").hidden = true;
      $("history").replaceChildren();
      $("card-name").textContent = "";
      $("overview").hidden = false;
      if (hash === "#beheer") $("admin").open = true;
      if (focus) (hash === "#beheer" ? $("admin").querySelector("summary") : $("overview-title")).focus();
    }
  } catch (issue) {
    if (load !== loadNumber) return;
    if (route && (issue.status === 404 || issue.status === 403)) {
      replaceHash(route[1] === "archief" ? "#beheer" : "");
      await loadPage({ focus: true });
    } else if (route) {
      $("card").hidden = true;
      $("overview").hidden = false;
    }
    message(issue.message, true);
  }
}

function submission(form, handler) {
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const submit = form.querySelector("button");
    submit.disabled = true;
    message();
    try {
      await handler(new FormData(form));
    } catch (issue) {
      message(issue.message, true);
    } finally {
      submit.disabled = false;
    }
  });
}

function withRequestId(form, data, context = "") {
  const key = JSON.stringify([context, data]);
  const previous = pendingIds.get(form);
  const id = previous?.key === key ? previous.id : crypto.randomUUID();
  pendingIds.set(form, { key, id });
  return { ...data, id };
}

submission($("admin-login"), async data => {
  const { token } = await request("/admin/session", { data: { code: data.get("code") } });
  adminToken = token;
  $("admin-login").reset();
  $("admin-login").hidden = true;
  $("admin-content").hidden = false;
  personList($("manage-team"), activePeople, "manage");
  await loadArchive();
  $("person-name").focus();
});

submission($("add-person"), async data => {
  const form = $("add-person");
  const name = data.get("name").trim();
  if (!name) throw new Error("Vul de naam van het personeelslid in.");
  await request("/admin/people", { data: withRequestId(form, { name }), admin: true });
  pendingIds.delete(form);
  form.reset();
  message(name + " is toegevoegd.");
  await loadPage({ preserveMessage: true });
});

submission($("add-movement"), async data => {
  const form = $("add-movement");
  if (!openCard || openCard.archived) return;
  const { id } = openCard;
  const minutes = (Number(data.get("hours")) * 60 + Number(data.get("minutes"))) * Number(data.get("direction"));
  const reason = data.get("reason").trim();
  if (!minutes || !reason) throw new Error("Vul een aantal uren of minuten en een reden in.");
  await request("/people/" + id + "/movements", { data: withRequestId(form, { minutes, reason }, id) });
  pendingIds.delete(form);
  if (openCard?.id !== id) return;
  form.reset();
  message("Wijziging opgeslagen.");
  await loadPage({ preserveMessage: true });
});

function confirmPersonAction({ title, description, label }, confirmed) {
  const dialog = $("person-dialog");
  $("person-dialog-title").textContent = title;
  $("person-dialog-message").textContent = description;
  $("confirm-person-action").textContent = label;
  dialog.returnValue = "";
  dialog.addEventListener("close", async () => {
    if (dialog.returnValue !== "confirm") return;
    try {
      await confirmed();
    } catch (issue) {
      message(issue.message, true);
    }
  }, { once: true });
  dialog.showModal();
}

function confirmArchive(person) {
  confirmPersonAction({
    title: "Personeelslid archiveren?",
    description: person.name + " verdwijnt uit het overzicht en telt niet meer mee voor het winkelsaldo. De kaart blijft beschikbaar in de adminmodule.",
    label: "Archiveren"
  }, async () => {
    await request("/admin/people/" + person.id + "/archive", { data: {}, admin: true });
    message(person.name + " is gearchiveerd.");
    await loadPage({ preserveMessage: true });
    await loadArchive();
  });
}

function confirmDelete(person) {
  confirmPersonAction({
    title: "Personeelslid definitief verwijderen?",
    description: "De overurenkaart van " + person.name + " en alle bijbehorende boekingen worden gewist. Je kunt dit niet ongedaan maken.",
    label: "Definitief verwijderen"
  }, async () => {
    await request("/admin/people/" + person.id, { method: "DELETE", admin: true });
    await loadArchive();
    message(person.name + " is definitief verwijderd.");
    if ($("admin").open && adminToken && !$("overview").hidden) $("archived-title").focus();
  });
}

$("export").addEventListener("click", () => {
  if (!openCard || $("card").hidden) return;
  const title = document.title;
  document.title = "Overurenkaart - " + $("card-name").textContent;
  window.print();
  document.title = title;
});

$("lock-admin").addEventListener("click", () => {
  lockAdmin();
  $("admin-password").focus();
});
$("admin").addEventListener("toggle", () => {
  if ($("admin").open && adminToken) loadArchive().catch(issue => message(issue.message, true));
});
window.addEventListener("hashchange", () => loadPage({ focus: true }));
window.addEventListener("pageshow", event => {
  if (event.persisted) loadPage();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    loadPage({ preserveMessage: true });
    if (adminToken && !$("overview").hidden && $("admin").open) loadArchive().catch(issue => message(issue.message, true));
  }
});
loadPage({ focus: Boolean(location.hash) });
