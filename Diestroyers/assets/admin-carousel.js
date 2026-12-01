/* The GitHub directory is the inventory. The separately published playlist owns order and visibility. */
(() => {
  "use strict";
  const repository = "michske86/VDB208Tools";
  const api = "https://api.github.com/repos/" + repository;
  const directory = "Diestroyers/assets/carousel/";
  const playlist = "Diestroyers/assets/carousel-data.js";
  const image = name => /\.(avif|gif|jpe?g|png|webp)$/i.test(name);
  const fileName = name => typeof name === "string" && name.length && !/[\\/\u0000-\u001f\u007f]/.test(name);
  const fileText = file => new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",",2)[1]);
    reader.onerror = () => reject(new Error("Kan " + file.name + " niet lezen."));
    reader.readAsDataURL(file);
  });
  const formatPlaylist = data => "window.DIESTROYERS_CAROUSEL_DATA = " + JSON.stringify(data,null,2) + ";\n";

  window.createCarouselAdmin = ({escape,readToken,checkResponse,base64}) => {
    const $ = id => document.getElementById(id);
    const container = $("carouselImages");
    const panel = $("carousel");
    const status = $("carouselStatus");
    const uploadInput = $("carouselUpload");
    const refreshButton = $("carouselRefresh");
    const resetButton = $("carouselReset");
    const time = new Intl.DateTimeFormat("nl-BE",{hour:"2-digit",minute:"2-digit"});
    let remote;
    let draft = (window.DIESTROYERS_CAROUSEL_DATA?.entries || []).map(entry => ({...entry}));
    let draftPlaylistSha;
    let loading = false;
    let saving = false;
    let editing = false;
    let readingFiles = false;
    const uploads = new Map();
    const removals = new Map();

    function headers() {
      const token = readToken();
      return {Accept:"application/vnd.github+json",...(token ? {Authorization:"Bearer " + token} : {})};
    }

    async function read(path, requestHeaders, publicFallback = false) {
      const response = await fetch(api + path,{headers:requestHeaders,cache:"no-store"});
      if (publicFallback && requestHeaders.Authorization && [401,403].includes(response.status)) {
        return read(path,{Accept:requestHeaders.Accept});
      }
      if (!response.ok) throw new Error("GitHub-bestandenlijst niet bereikbaar (HTTP " + response.status + ").");
      return response.json();
    }

    async function readSnapshot(ref, requestHeaders, publicFallback = false) {
      const tree = await read("/git/trees/" + ref + "?recursive=1",requestHeaders,publicFallback);
      if (!Array.isArray(tree.tree) || tree.truncated) {
        throw new Error("GitHub gaf geen volledige bestandenlijst terug.");
      }
      const files = new Map();
      for (const entry of tree.tree) {
        if (entry.type !== "blob" || !/^100(644|755)$/.test(entry.mode) || !entry.path.startsWith(directory)) continue;
        const name = entry.path.slice(directory.length);
        if (fileName(name)) files.set(name,entry.sha);
      }
      const sha = tree.tree.find(entry => entry.path === playlist)?.sha;
      if (!sha) throw new Error("De afspeellijst ontbreekt op GitHub.");
      if (sha === remote?.sha) return {files,sha,entries:remote.entries};
      const blob = await read("/git/blobs/" + sha,requestHeaders,publicFallback);
      if (blob.encoding !== "base64") throw new Error("De afspeellijst op GitHub is onleesbaar.");
      const bytes = Uint8Array.from(atob(blob.content.replace(/\s/g,"")),char => char.charCodeAt(0));
      const source = new TextDecoder().decode(bytes);
      const match = source.match(/^\s*window\.DIESTROYERS_CAROUSEL_DATA\s*=\s*([\s\S]+);\s*$/);
      const entries = match && JSON.parse(match[1]).entries;
      if (!Array.isArray(entries) || entries.some(entry => !fileName(entry?.name) || !image(entry.name) || typeof entry.active !== "boolean")) {
        throw new Error("De afspeellijst op GitHub is ongeldig.");
      }
      return {files,sha,entries};
    }

    function withInventory(entries, files) {
      const byName = new Map(entries.filter(entry => files.has(entry.name)).map(entry => [entry.name,{...entry}]));
      for (const name of files.keys()) if (!byName.has(name)) byName.set(name,{name,active:false});
      return [...byName.values()];
    }

    function adopt(snapshot) {
      remote = snapshot;
      if (!editing) {
        draft = withInventory(snapshot.entries,snapshot.files);
        draftPlaylistSha = snapshot.sha;
      } else {
        const files = new Map(snapshot.files);
        for (const name of [...uploads.keys(),...removals.keys()]) files.set(name);
        draft = withInventory(draft,files);
      }
    }

    function render() {
      const pictureOrder = draft.filter(entry => image(entry.name) && !removals.has(entry.name));
      const available = !!remote && !saving;
      uploadInput.disabled = !available;
      refreshButton.disabled = loading || saving;
      resetButton.hidden = !editing;
      resetButton.disabled = saving;
      container.innerHTML = draft.length ? `<ul class="admin-records admin-carousel-list">${draft.map(({name,active},index) => {
        const label = escape(name);
        const staged = uploads.get(name);
        const removed = removals.has(name);
        const isImage = image(name);
        const position = pictureOrder.findIndex(entry => entry.name === name);
        const path = staged?.url || "https://raw.githubusercontent.com/" + repository + "/main/" + directory + encodeURIComponent(name);
        const button = (action,text,disabled = false,style = "") =>
          `<button class="score-button ${style}" type="button" data-action="${action}" aria-label="${text} ${label}"${disabled ? " disabled" : ""}>${text}</button>`;
        return `<li class="admin-record admin-carousel-item" data-index="${index}"${removed ? " data-removed" : ""}>
          ${isImage ? `<label class="admin-checkbox"><input type="checkbox"${active ? " checked" : ""}${!available || removed ? " disabled" : ""}><span>${label}</span></label>`
            : `<span class="admin-carousel-name">${label}</span>`}
          ${removed ? '<p class="score-muted">Wordt uit GitHub verwijderd bij opslaan.</p>'
            : staged ? '<p class="score-muted">Nieuw · nog op te slaan</p>'
            : remote && !remote.entries.some(entry => entry.name === name) && isImage ? '<p class="score-muted">In GitHub · nog niet in de afspeellijst</p>' : ''}
          <div class="admin-actions">
            ${removed ? button("undo","Terugzetten",!available) : `
              <a class="score-button" href="${escape(path)}" target="_blank" rel="noopener" aria-label="Bekijk ${label}">Bekijk</a>
              ${isImage ? button("up","Omhoog",!available || position <= 0) +
                button("down","Omlaag",!available || position >= pictureOrder.length - 1) : ""}
              ${button("remove","Verwijder",!available,"admin-carousel-remove")}`}
          </div>
        </li>`;
      }).join("")}</ul>` : '<p class="score-empty">Er staan geen bestanden in de carrouselmap.</p>';
    }

    async function refresh() {
      if (loading || saving) return;
      loading = true;
      refreshButton.disabled = true;
      if (!remote) status.textContent = "Bestanden ophalen uit GitHub…";
      try {
        const snapshot = await readSnapshot("main",headers(),true);
        const unchanged = remote?.sha === snapshot.sha && remote.files.size === snapshot.files.size &&
          [...snapshot.files].every(([name,sha]) => remote.files.get(name) === sha);
        if (!unchanged) {
          adopt(snapshot);
          render();
        }
        status.textContent = editing && draftPlaylistSha !== remote.sha
          ? "De afspeellijst is elders gewijzigd. Wis je concept om de nieuwste versie over te nemen."
          : `${remote.files.size} bestanden op GitHub · gecontroleerd om ${time.format(new Date())}`;
      } catch (error) {
        status.textContent = `${error.message} Je ziet de laatst bekende lijst.`;
      } finally {
        loading = false;
        refreshButton.disabled = saving;
      }
    }

    function reset() {
      if (saving || readingFiles) return;
      for (const entry of uploads.values()) URL.revokeObjectURL(entry.url);
      uploads.clear();
      removals.clear();
      editing = false;
      if (remote) adopt(remote);
      render();
      refresh();
    }

    container.addEventListener("change",event => {
      const row = event.target.closest("[data-index]");
      if (!row || saving || event.target.type !== "checkbox") return;
      editing = true;
      draft[Number(row.dataset.index)].active = event.target.checked;
      resetButton.hidden = false;
    });

    container.addEventListener("click",event => {
      const button = event.target.closest("button[data-action]");
      if (!button || !remote || saving) return;
      const index = Number(button.closest("[data-index]").dataset.index);
      const {name} = draft[index];
      const action = button.dataset.action;
      let focus = index;
      if (action === "undo") {
        removals.delete(name);
      } else if (action === "remove") {
        if (uploads.has(name)) {
          URL.revokeObjectURL(uploads.get(name).url);
          uploads.delete(name);
          draft.splice(index,1);
        } else {
          if (!remote.files.has(name) || !window.confirm(`‘${name}’ uit de GitHub-map verwijderen bij opslaan?`)) return;
          removals.set(name,remote.files.get(name));
        }
      } else {
        const indices = draft.flatMap((entry,i) => image(entry.name) && !removals.has(entry.name) ? [i] : []);
        focus = indices[indices.indexOf(index) + (action === "up" ? -1 : 1)];
        if (focus === undefined) return;
        [draft[index],draft[focus]] = [draft[focus],draft[index]];
      }
      editing = true;
      render();
      const next = container.querySelector(`[data-index="${focus}"]`);
      (next?.querySelector(`button[data-action="${action}"]:not(:disabled)`) ||
        next?.querySelector("button:not(:disabled)") || uploadInput).focus({preventScroll:true});
    });

    uploadInput.addEventListener("change",async () => {
      if (!remote || saving || readingFiles) return;
      readingFiles = true;
      const selected = [...uploadInput.files];
      uploadInput.value = "";
      const messages = [];
      try {
        for (const file of selected) {
          if (!fileName(file.name) || !image(file.name) || !file.size) {
            messages.push(file.name + ": kies een geldige PNG, JPEG, WebP, GIF of AVIF.");
            continue;
          }
          if (draft.some(entry => entry.name.toLowerCase() === file.name.toLowerCase())) {
            messages.push(file.name + ": die bestandsnaam bestaat al.");
            continue;
          }
          const url = URL.createObjectURL(file);
          const preview = new Image();
          preview.src = url;
          try { await preview.decode(); }
          catch {
            URL.revokeObjectURL(url);
            messages.push(file.name + ": afbeelding onleesbaar.");
            continue;
          }
          editing = true;
          uploads.set(file.name,{file,url});
          draft.push({name:file.name,active:true});
        }
      } finally {
        readingFiles = false;
        status.textContent = messages.join(" ") || "Afbeeldingen klaargezet. Sla de carrousel op om ze te publiceren.";
        render();
      }
    });

    refreshButton.onclick = refresh;
    resetButton.onclick = reset;
    const refreshVisible = () => { if (!document.hidden && !panel.hidden && !$("adminApp").inert) refresh(); };
    document.addEventListener("visibilitychange",refreshVisible);
    setInterval(refreshVisible,75000);

    async function save(requestHeaders) {
      if (!remote || saving || readingFiles) throw new Error("Wacht tot de bestandenlijst en uploads geladen zijn.");
      saving = true;
      render();
      try {
        const additions = [];
        for (const [name,{file}] of uploads) {
          additions.push({path:directory+name,contents:await fileText(file)});
        }
        for (let attempt=0;attempt<2;attempt++) {
          const head = (await read("/git/ref/heads/main",requestHeaders)).object?.sha;
          if (!/^[a-f0-9]{40}$/.test(head || "")) throw new Error("De GitHub-versie kon niet worden gecontroleerd.");
          const current = await readSnapshot(head,requestHeaders);
          if (current.sha !== draftPlaylistSha) throw new Error("De afspeellijst is elders gewijzigd. Vernieuw de lijst en wis je concept.");
          for (const name of uploads.keys()) {
            if ([...current.files.keys()].some(existing => existing.toLowerCase() === name.toLowerCase())) {
              throw new Error("De naam ‘" + name + "’ staat intussen al op GitHub. Kies een andere naam.");
            }
          }
          for (const [name,sha] of removals) {
            if (current.files.has(name) && current.files.get(name) !== sha) {
              throw new Error("‘" + name + "’ is intussen vervangen. Vernieuw de lijst en controleer het bestand.");
            }
          }
          const deletions = [...removals.keys()].filter(name => current.files.has(name)).map(name => ({path:directory+name}));
          const files = new Map(current.files);
          for (const name of uploads.keys()) files.set(name);
          for (const name of removals.keys()) files.delete(name);
          const entries = withInventory(draft,files).filter(entry => image(entry.name));
          const manifest = {version:new Date().toISOString(),entries};
          const response = await fetch("https://api.github.com/graphql",{
            method:"POST",headers:{...requestHeaders,"Content-Type":"application/json"},
            body:JSON.stringify({
              query:"mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid}}}",
              variables:{input:{
                branch:{repositoryNameWithOwner:repository,branchName:"main"},expectedHeadOid:head,
                message:{headline:"Werk de Diestroyers TV-carrousel bij"},
                fileChanges:{additions:[...additions,{path:playlist,contents:base64(formatPlaylist(manifest))}],deletions}
              }}
            })
          });
          checkResponse(response);
          const result = await response.json();
          const commit = result.data?.createCommitOnBranch?.commit?.oid;
          if (!commit) {
            const latest = (await read("/git/ref/heads/main",requestHeaders)).object?.sha;
            if (attempt === 0 && latest !== head) continue;
            throw new Error("GitHub kon de carrousel niet opslaan. Controleer je Contents-schrijfrechten of vernieuw de lijst.");
          }
          for (const entry of uploads.values()) URL.revokeObjectURL(entry.url);
          uploads.clear();
          removals.clear();
          editing = false;
          remote = {files,entries};
          draft = withInventory(entries,files);
          status.textContent = `${files.size} bestanden op GitHub · zojuist opgeslagen`;
          try { adopt(await readSnapshot(commit,requestHeaders)); }
          catch {
            remote = undefined;
            status.textContent += " · vernieuw om opnieuw te controleren";
          }
          break;
        }
      } finally {
        saving = false;
        render();
      }
    }

    return {hasChanges:() => editing,show:() => { render(); refresh(); },save,
      lock:locked => { panel.inert = locked; }};
  };
})();
