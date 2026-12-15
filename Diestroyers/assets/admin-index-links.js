/* Beheert de linklijst van de openbare 208Tools-index. */
(() => {
  "use strict";

  const endpoint = "https://api.github.com/repos/michske86/VDB208Tools/contents/index-links.json";
  const groups = new Map([
    ["portaal", "Portaal"],
    ["verkoop", "Services"],
    ["kassa", "Kassa"],
    ["winkelwerking", "Winkelwerking"],
    ["management", "Management"],
    ["varia", "Varia"],
    ["procedures", "Procedures"]
  ]);

  window.createIndexLinksAdmin = ({ checkResponse, base64 }) => {
    const panel = document.getElementById("index-links");
    const editor = document.getElementById("indexLinksEditor");
    const list = document.getElementById("indexLinksRows");
    const message = document.getElementById("indexLinksStatus");
    const search = document.getElementById("indexLinksSearch");
    const groupFilters = document.getElementById("indexLinksGroups");
    const countStatus = document.getElementById("indexLinksCount");
    const orderHint = document.getElementById("indexLinksOrderHint");
    const addButton = document.getElementById("indexLinksAdd");
    const restoreButton = document.getElementById("indexLinksRestore");
    const rowTemplate = document.getElementById("indexLinksRow");
    let published;
    let draft;
    let loading = false;
    let selectedGroup = groups.keys().next().value;
    let groupBeforeSearch;
    const groupButtons = new Map();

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

    function normalize(text) {
      return text.toLocaleLowerCase("nl-BE").normalize("NFD").replace(/\p{M}/gu, "");
    }

    function updateGroupButtons() {
      for (const [id, button] of groupButtons) {
        const count = id ? draft.filter(link => link.group === id).length : draft.length;
        button.textContent = (groups.get(id) || "Alle rubrieken") + " (" + count + ")";
        button.setAttribute("aria-pressed", String(id === selectedGroup));
      }
    }

    function render(openLink, moved) {
      const terms = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
      const matching = draft.filter(link => {
        if (selectedGroup && link.group !== selectedGroup) return false;
        const text = normalize([link.label, link.href, link.keywords, groups.get(link.group)].join(" "));
        return terms.every(term => text.includes(term));
      });
      updateGroupButtons();
      countStatus.textContent = matching.length === 1 ? "1 link" : matching.length + " links";
      orderHint.hidden = !matching.length;
      orderHint.textContent = terms.length
        ? "Wis de zoekopdracht om links te verplaatsen."
        : "Gebruik de pijlen om links binnen hun rubriek te verplaatsen.";
      list.replaceChildren();
      const targets = new Map();
      if (!selectedGroup) {
        for (const [id, name] of groups) {
          if (!matching.some(link => link.group === id)) continue;
          const section = document.createElement("section");
          const heading = document.createElement("h3");
          heading.textContent = name;
          section.append(heading);
          list.append(section);
          targets.set(id, section);
        }
      }
      const openRows = new Map();
      for (const link of matching) {
        const row = rowTemplate.content.firstElementChild.cloneNode(true);
        const details = row.querySelector("details");
        openRows.set(link, details);
        const order = row.querySelector(".index-link-order");
        const up = order.querySelector('[data-move="up"]');
        const down = order.querySelector('[data-move="down"]');
        order.hidden = terms.length > 0;
        if (!order.hidden) {
          const siblings = matching.filter(other => other.group === link.group);
          const position = siblings.indexOf(link);
          for (const [button, step] of [[up, -1], [down, 1]]) {
            const neighbor = siblings[position + step];
            button.disabled = !neighbor;
            button.addEventListener("click", () => {
              const from = draft.indexOf(link);
              const to = draft.indexOf(neighbor);
              [draft[from], draft[to]] = [draft[to], draft[from]];
              const expanded = [...openRows].find(([, item]) => item.open)?.[0];
              render(expanded, { link, direction: button.dataset.move });
              showDraftStatus();
            });
          }
        }
        const title = row.querySelector("[data-link-name]");
        const focusBadge = row.querySelector(".index-link-focus");
        const group = row.querySelector('[name="group"]');
        const label = row.querySelector('[name="label"]');
        const href = row.querySelector('[name="href"]');
        const keywords = row.querySelector('[name="keywords"]');
        const newTab = row.querySelector('[name="newTab"]');
        const focus = row.querySelector('[name="focus"]');
        fillGroupOptions(group);
        group.value = link.group;
        label.value = link.label;
        href.value = link.href;
        keywords.value = link.keywords;
        newTab.checked = link.newTab;
        focus.checked = link.focus ?? (link.shortcut > 0);
        function updateSummary() {
          title.textContent = link.label || "Nieuwe link";
          focusBadge.hidden = !focus.checked;
          up.setAttribute("aria-label", title.textContent + " omhoog verplaatsen");
          down.setAttribute("aria-label", title.textContent + " omlaag verplaatsen");
        }
        updateSummary();

        for (const field of [group, label, href, keywords, newTab, focus]) {
          field.addEventListener("input", () => {
            link[field.name] = field.type === "checkbox" ? field.checked : field.value;
            updateSummary();
            if (field === group) {
              selectedGroup = group.value;
              search.value = "";
              groupBeforeSearch = undefined;
              render(link);
            }
            showDraftStatus();
          });
        }
        row.querySelector("[data-remove-link]").addEventListener("click", () => {
          draft.splice(draft.indexOf(link), 1);
          render();
          showDraftStatus();
          addButton.focus();
        });
        details.addEventListener("toggle", () => {
          if (!details.open) return;
          for (const other of list.querySelectorAll("details[open]")) {
            if (other !== details) other.open = false;
          }
        });
        (targets.get(link.group) || list).append(row);
        if (link === openLink) {
          details.open = true;
          if (!moved) label.focus();
        }
        if (link === moved?.link) {
          const preferred = moved.direction === "up" ? up : down;
          const alternate = moved.direction === "up" ? down : up;
          (preferred.disabled ? alternate : preferred).focus({ preventScroll: true });
        }
      }
      if (!matching.length) list.textContent = terms.length ? "Geen links gevonden." : "Deze rubriek heeft geen links.";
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
      const saved = draft.map(({ shortcut, ...link }) => ({
        ...link,
        focus: link.focus ?? (shortcut > 0),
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

    for (const id of ["", ...groups.keys()]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "score-button";
      button.addEventListener("click", () => {
        selectedGroup = id;
        render();
      });
      groupFilters.append(button);
      groupButtons.set(id, button);
    }
    search.addEventListener("input", () => {
      if (search.value.trim() && groupBeforeSearch === undefined) {
        groupBeforeSearch = selectedGroup;
        selectedGroup = "";
      } else if (!search.value.trim() && groupBeforeSearch !== undefined) {
        selectedGroup = groupBeforeSearch;
        groupBeforeSearch = undefined;
      }
      render();
    });
    addButton.addEventListener("click", () => {
      const group = selectedGroup || groupBeforeSearch || groups.keys().next().value;
      const link = { group, label: "", href: "", keywords: "", newTab: true, focus: false };
      selectedGroup = group;
      search.value = "";
      groupBeforeSearch = undefined;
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
