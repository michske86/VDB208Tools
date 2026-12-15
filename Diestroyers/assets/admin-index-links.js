/* Beheert de linklijst van de openbare 208Tools-index. */
(() => {
  "use strict";

  const endpoint = "https://api.github.com/repos/michske86/VDB208Tools/contents/index-links.json";
  const groups = new Map([
    ["procedures", "Procedures"],
    ["verkoop", "Verkoop & services"],
    ["kassa", "Kassa"],
    ["winkelwerking", "Winkelwerking"],
    ["management", "Planning & management"],
    ["portaal", "Portaal & support"],
    ["team", "Team & incentives"]
  ]);

  window.createIndexLinksAdmin = ({ checkResponse, base64 }) => {
    const panel = document.getElementById("index-links");
    const editor = document.getElementById("indexLinksEditor");
    const list = document.getElementById("indexLinksRows");
    const message = document.getElementById("indexLinksStatus");
    const groupFilter = document.getElementById("indexLinksGroup");
    const addButton = document.getElementById("indexLinksAdd");
    const restoreButton = document.getElementById("indexLinksRestore");
    const rowTemplate = document.getElementById("indexLinksRow");
    let published;
    let draft;
    let loading = false;

    function fillGroupOptions(select) {
      for (const [id, label] of groups) select.add(new Option(label, id));
    }

    function validAddress(address) {
      try {
        const url = new URL(address, "https://michske86.github.io/VDB208Tools/");
        return Boolean(address) && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
      } catch {
        return false;
      }
    }

    function showDraftStatus() {
      const changed = hasChanges();
      message.textContent = changed ? "Je hebt wijzigingen die nog niet gepubliceerd zijn." : "";
      restoreButton.disabled = !changed;
    }

    function render(openLink) {
      const rows = [...groups.keys()].flatMap(id => draft.filter(link => link.group === id));
      list.replaceChildren();
      for (const link of rows) {
        if (groupFilter.value && link.group !== groupFilter.value) continue;
        const row = rowTemplate.content.firstElementChild.cloneNode(true);
        const summary = row.querySelector("summary");
        const group = row.querySelector('[name="group"]');
        const label = row.querySelector('[name="label"]');
        const href = row.querySelector('[name="href"]');
        const keywords = row.querySelector('[name="keywords"]');
        const newTab = row.querySelector('[name="newTab"]');
        const shortcut = row.querySelector('[name="shortcut"]');
        fillGroupOptions(group);
        group.value = link.group;
        label.value = link.label;
        href.value = link.href;
        keywords.value = link.keywords;
        newTab.checked = link.newTab;
        shortcut.checked = link.shortcut > 0;
        function updateSummary() {
          summary.textContent = (link.label || "Nieuwe link") + " · " + groups.get(link.group);
        }
        updateSummary();

        for (const field of [group, label, href, keywords, newTab]) {
          field.addEventListener("input", () => {
            link[field.name] = field.type === "checkbox" ? field.checked : field.value;
            updateSummary();
            showDraftStatus();
          });
        }
        shortcut.addEventListener("change", () => {
          link.shortcut = shortcut.checked ? 1 + Math.max(0, ...draft.map(item => item.shortcut)) : 0;
          showDraftStatus();
        });
        row.querySelector("button").addEventListener("click", () => {
          draft.splice(draft.indexOf(link), 1);
          render();
          showDraftStatus();
          addButton.focus();
        });
        list.append(row);
        if (link === openLink) {
          row.open = true;
          label.focus();
        }
      }
      if (!list.childElementCount) list.textContent = "Deze rubriek heeft geen links.";
    }

    async function show() {
      if (draft || loading) return;
      loading = true;
      message.textContent = "Links laden…";
      try {
        const response = await fetch("../index-links.json", { cache: "no-cache" });
        if (!response.ok) throw new Error();
        const links = await response.json();
        if (!Array.isArray(links) || links.some(link => !groups.has(link?.group))) throw new Error();
        published = JSON.stringify(links);
        draft = links;
        editor.hidden = false;
        render();
        showDraftStatus();
      } catch {
        message.textContent = "De links konden niet laden. Open deze rubriek opnieuw om het nog eens te proberen.";
      } finally {
        loading = false;
      }
    }

    function hasChanges() {
      return Boolean(draft) && JSON.stringify(draft) !== published;
    }

    function validationErrors() {
      if (!draft) return ["De links zijn nog niet geladen."];
      return draft.flatMap(link => {
        if (!link.label.trim()) return ["Vul de naam van elke link in."];
        if (!validAddress(link.href.trim())) return ["Controleer het adres bij " + link.label + "."];
        return [];
      });
    }

    async function save(headers) {
      const saved = draft.map(link => ({
        ...link,
        label: link.label.trim(),
        href: link.href.trim(),
        keywords: link.keywords.trim()
      }));
      const current = await fetch(endpoint + "?ref=main", { headers, cache: "no-store" });
      checkResponse(current);
      const file = await current.json();
      if (file.encoding !== "base64" || !file.sha) throw new Error("De publicatieversie van de links kon niet worden gecontroleerd.");
      const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, "")), char => char.charCodeAt(0));
      const remote = JSON.parse(new TextDecoder().decode(bytes));
      if (JSON.stringify(remote) !== published) {
        throw new Error("De links zijn intussen gewijzigd op GitHub. Je concept staat nog in Admin. Vernieuw zodra de laatste publicatie live staat en voer je wijzigingen opnieuw in.");
      }
      const result = await fetch(endpoint, {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          branch: "main",
          sha: file.sha,
          message: "Werk de 208Tools-links bij",
          content: base64(JSON.stringify(saved, null, 2) + "\n")
        })
      });
      if ([409, 422].includes(result.status)) throw new Error("De links zijn intussen gewijzigd. Je concept blijft hier staan.");
      checkResponse(result);
      published = JSON.stringify(saved);
      draft = saved;
      render();
      showDraftStatus();
    }

    fillGroupOptions(groupFilter);
    groupFilter.addEventListener("change", () => render());
    addButton.addEventListener("click", () => {
      const link = { group: groupFilter.value || "verkoop", label: "", href: "", keywords: "", newTab: true, shortcut: 0 };
      draft.push(link);
      render(link);
      showDraftStatus();
    });
    restoreButton.addEventListener("click", () => {
      draft = JSON.parse(published);
      render();
      showDraftStatus();
      addButton.focus();
    });

    return { show, hasChanges, validationErrors, save, lock: locked => { panel.inert = locked; } };
  };
})();
