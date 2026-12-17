(() => {
  const endpoint = "https://api.github.com/repos/michske86/VDB208Tools/contents/news-ticker.json";
  window.createNewsAdmin = ({checkResponse, base64}) => {
    const panel = document.querySelector("#newsticker");
    const editor = document.querySelector("#newsEditor");
    const list = document.querySelector("#newsRows");
    const status = document.querySelector("#newsStatus");
    let draft, published, loading = false;
    function render() {
      list.replaceChildren();
      for (const item of draft) {
        const row = document.querySelector("#newsRow").content.cloneNode(true);
        for (const field of row.querySelectorAll("input,textarea")) {
          field.value = item[field.name];
          field.oninput = () => { item[field.name] = field.value; };
        }
        row.querySelector("button").onclick = () => {
          draft = draft.filter(entry => entry !== item);
          render();
        };
        list.append(row);
      }
      status.textContent = draft.length ? "" : "Geen aankondigingen.";
    }
    async function show() {
      if (draft || loading) return;
      loading = true;
      status.textContent = "Aankondigingen laden…";
      try {
        const response = await fetch("../news-ticker.json", {cache:"no-store"});
        checkResponse(response);
        draft = await response.json();
        if (!Array.isArray(draft)) throw new Error("Ongeldig bestand.");
        published = JSON.stringify(draft);
        editor.hidden = false;
        render();
      } catch {
        draft = undefined;
        status.textContent = "Laden mislukt. Open de rubriek opnieuw.";
      } finally { loading = false; }
    }
    document.querySelector("#newsAdd").onclick = () => {
      const today = new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/Brussels"}).format(new Date());
      draft.push({text:"",start:today,end:today});
      render();
      list.lastElementChild.querySelector("textarea").focus();
    };
    function validationErrors() {
      if (!draft) return ["Aankondigingen zijn nog niet geladen."];
      return draft.flatMap((item,index) => item.text.trim() && item.text.length <= 300 && /^\d{4}-\d{2}-\d{2}$/.test(item.start) && /^\d{4}-\d{2}-\d{2}$/.test(item.end) && item.end >= item.start ? [] : ["Controleer tekst en datums van aankondiging " + (index + 1) + "."]);
    }
    async function save(headers) {
      const current = await fetch(endpoint + "?ref=main",{headers,cache:"no-store"});
      checkResponse(current);
      const file = await current.json();
      const remote = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g,"")), c => c.charCodeAt(0))));
      if (JSON.stringify(remote) !== published) throw new Error("Aankondigingen zijn intussen gewijzigd. Je concept blijft behouden.");
      const saved = draft.map(item => ({...item,text:item.text.trim()}));
      const response = await fetch(endpoint,{method:"PUT",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({branch:"main",sha:file.sha,message:"Werk Newsticker bij",content:base64(JSON.stringify(saved,null,2)+"\n")})});
      checkResponse(response);
      draft = saved;
      published = JSON.stringify(saved);
      render();
    }
    return {show,validationErrors,save,hasChanges:()=>Boolean(draft)&&JSON.stringify(draft)!==published,lock:locked=>{panel.inert=locked;}};
  };
})();
