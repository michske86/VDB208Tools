const GRAPH_SEARCH_URL = "https://graph.microsoft.com/v1.0/search/query";
const READ_SCOPE = "Files.Read.All";
const GUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function makeProcedureQuery(value, folderUrl) {
  const words = value.match(/[\p{L}\p{N}]+/gu) || [];
  if (!words.some(word => word.length >= 3)) return "";
  const terms = words.map((word, index) => (index === words.length - 1 && word.length >= 3)
    ? word.toLocaleLowerCase("nl-BE") + "*"
    : '"' + word + '"');
  return terms.join(" AND ") + ' AND isDocument=true AND path:"' + folderUrl + '"';
}

export function procedureMatches(response, folderUrl) {
  const folder = new URL(folderUrl);
  const basePath = decodeURIComponent(folder.pathname).toLowerCase().replace(/\/+$/, "") + "/";
  const results = new Map();
  for (const result of response.value ?? []) {
    for (const container of result.hitsContainers ?? []) {
      for (const hit of container.hits ?? []) {
        const file = hit.resource;
        if (!file?.webUrl || !file.name) continue;
        try {
          const url = new URL(file.webUrl);
          if (url.origin !== folder.origin || url.username || url.password) continue;
          const filePath = decodeURIComponent(url.pathname).replace(/^\/:[^/]+:\/r\//, "/");
          if (!filePath.toLowerCase().startsWith(basePath)) continue;
          const subfolder = filePath.slice(basePath.length).split("/").slice(0, -1).join(" / ");
          results.set(url.href, { label: file.name, href: url.href, subfolder });
        } catch {
          continue;
        }
      }
    }
  }
  return [...results.values()];
}

async function loadMicrosoftAuthentication(config) {
  const script = document.createElement("script");
  script.src = new URL("./vendor/msal-browser-4.30.0.min.js", import.meta.url);
  await new Promise((resolve, reject) => {
    script.addEventListener("load", resolve, { once: true });
    script.addEventListener("error", reject, { once: true });
    document.head.append(script);
  });

  const app = new window.msal.PublicClientApplication({
    auth: {
      clientId: config.clientId,
      authority: "https://login.microsoftonline.com/" + config.tenantId,
      redirectUri: new URL("./procedures-auth.html", import.meta.url).href
    },
    cache: { cacheLocation: "sessionStorage" }
  });
  await app.initialize();
  return app;
}

export async function connectProcedureSearch(form) {
  let config;
  try {
    const response = await fetch(new URL("./procedures-config.json", import.meta.url), { cache: "no-cache" });
    if (!response.ok) return;
    config = await response.json();
  } catch {
    return;
  }
  if (!GUID.test(config?.clientId ?? "") || !GUID.test(config?.tenantId ?? "")) return;

  const input = form.elements.q;
  const folderUrl = new URL(form.elements.id.value, form.action).href;
  const extendedResults = document.querySelector("#procedure-resultaten");
  const status = document.querySelector("#procedure-resultaatstatus");
  const entries = document.querySelector("#procedure-documenten");
  const connect = document.querySelector("#procedure-aanmelden");
  const fallback = document.querySelector("#procedure-zoeklink");
  const button = form.querySelector('button[type="submit"]');
  const help = document.querySelector("#zoek-uitleg");
  let appPromise;
  let tokenRequest;
  let waitingForSession = false;
  let request;
  let timer;

  function application() {
    appPromise ??= loadMicrosoftAuthentication(config);
    return appPromise;
  }

  function accountToken(app) {
    const accounts = app.getAllAccounts().filter(account => account.tenantId === config.tenantId);
    const account = app.getActiveAccount() || (accounts.length === 1 ? accounts[0] : null);
    if (account) return app.acquireTokenSilent({ account, scopes: [READ_SCOPE] });
    return app.ssoSilent({ scopes: [READ_SCOPE] });
  }

  async function obtainSession() {
    try {
      const app = await application();
      tokenRequest ??= accountToken(app).finally(() => { tokenRequest = null; });
      const auth = await tokenRequest;
      app.setActiveAccount(auth.account);
      return auth.accessToken;
    } catch (error) {
      if (error?.name === "InteractionRequiredAuthError" || error?.name === "BrowserAuthError") {
        waitingForSession = true;
      }
      throw error;
    }
  }

  function showConnect() {
    connect.hidden = false;
    status.textContent = "Gebruik je bestaande FNAC-sessie om documenten hier te zien.";
  }

  async function findDocuments(query, signal) {
    if (waitingForSession) {
      showConnect();
      return;
    }
    status.textContent = "Zoeken in de documenttekst…";
    let token;
    try {
      token = await obtainSession();
    } catch {
      if (signal.aborted) return;
      if (waitingForSession) showConnect();
      else status.textContent = "De Microsoft-koppeling is momenteel niet beschikbaar.";
      return;
    }
    if (signal.aborted) return;

    try {
      const response = await fetch(GRAPH_SEARCH_URL, {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        cache: "no-store",
        signal,
        body: JSON.stringify({ requests: [{
          entityTypes: ["driveItem"], query: { queryString: query }, from: 0, size: 15
        }] })
      });
      if (signal.aborted) return;
      if (response.status === 401) {
        waitingForSession = true;
        showConnect();
        return;
      }
      if (!response.ok) {
        status.textContent = response.status === 403
          ? "Microsoft geeft deze app geen toegang tot de procedurezoekfunctie."
          : "De procedurezoekopdracht kon niet worden uitgevoerd.";
        return;
      }
      const payload = await response.json();
      if (signal.aborted) return;
      const documents = procedureMatches(payload, folderUrl);
      for (const documentMatch of documents) {
        const row = document.createElement("li");
        const link = document.createElement("a");
        link.href = documentMatch.href;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = documentMatch.label;
        row.append(link);
        if (documentMatch.subfolder) {
          const location = document.createElement("small");
          location.textContent = documentMatch.subfolder;
          row.append(location);
        }
        entries.append(row);
      }
      status.textContent = documents.length === 0 ? "Geen documenten gevonden."
        : documents.length === 1 ? "1 document gevonden." : documents.length + " documenten gevonden.";
    } catch {
      if (!signal.aborted) status.textContent = "De procedurezoekopdracht kon niet worden uitgevoerd.";
    }
  }

  function refresh(delay = 350) {
    clearTimeout(timer);
    request?.abort();
    entries.replaceChildren();
    connect.hidden = true;
    const query = makeProcedureQuery(input.value, folderUrl);
    if (!query) {
      status.textContent = "Typ minstens drie tekens om procedures te vinden.";
      return;
    }
    request = new AbortController();
    const { signal } = request;
    status.textContent = "Zoeken in de documenttekst…";
    timer = setTimeout(() => findDocuments(query, signal), delay);
  }

  connect.addEventListener("click", async () => {
    connect.disabled = true;
    try {
      const app = await application();
      const session = await app.loginPopup({ scopes: [READ_SCOPE] });
      app.setActiveAccount(session.account);
      waitingForSession = false;
      refresh(0);
    } catch {
      if (input.value.trim()) status.textContent = "De FNAC-sessie kon niet worden verbonden.";
    } finally {
      connect.disabled = false;
    }
  });

  extendedResults.hidden = false;
  fallback.textContent = "Open zoekopdracht in OneDrive ↗";
  help.textContent = "Zoek in tools, formulieren en de documenttekst van procedures.";
  button.setAttribute("aria-label", "Zoek in 208Tools en procedures");
  form.addEventListener("submit", event => {
    event.preventDefault();
    refresh(0);
  });
  input.addEventListener("input", () => refresh());
  input.addEventListener("keydown", event => {
    if (event.key === "Escape") refresh();
  });
  window.addEventListener("pageshow", () => refresh());
  refresh();
}
