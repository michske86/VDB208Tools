/* Scoreblad-configuratiebeheer. Publiceert het bestaande config-data.js-formaat. */
import { adminKey, call, readSession, saveSession } from "../../meldingen/ui.mjs?v=2";
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const norm = value => String(value ?? "").trim().toLowerCase();
  const escape = value => String(value ?? "").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
  const base = window.DIESTROYERS_CONFIG_DATA;
  const state = JSON.parse(JSON.stringify(base || {}));
  const monthly = window.DIESTROYERS_TV_INCENTIVES;
  const december = window.DIESTROYERS_DECEMBER;
  const resultEdits = window.ScorebladResultEdits;
  const archive = window.ScorebladArchief;
  const archiveReady = !base?.archiefVersie || archive.apply(window);
  let storedArchive = archiveReady && window.DIESTROYERS_ARCHIEF || {format:1,versie:"",maanden:{}};
  const configEndpoint = "https://api.github.com/repos/michske86/VDB208Tools/contents/Diestroyers/assets/config-data.js";
  const tokenKey = "diestroyers.admin.github-token";
  const months = ["Januari","Februari","Maart","April","Mei","Juni","Juli","Augustus","September","Oktober","November","December"];
  const shortMonths = ["Jan","Feb","Mrt","Apr","Mei","Jun","Jul","Aug","Sep","Okt","Nov","Dec"];
  const periodFormat = /^\d{4}-(0[1-9]|1[0-2])$/;
  const formatNumber = new Intl.NumberFormat("nl-BE",{maximumFractionDigits:2});
  const kpis = [
    ["OmzetTarget","Omzet","€"],["LifeTarget","Life","stuks"],["InsuranceTargetPct","Insurance","%"],
    ["AboTargetPct","Abonnementen","%"],["DSPTargetPct","DSP","%"],["SPGTargetPct","SPG","%"],
    ["SRPTargetPct","SRP","%"],["AccessoiresTargetPct","Accessoires","% van omzet"],["LinkTargetPct","Link","%"],
    ["MonsterTarget","Monster","€"],["BuyWayTarget","BuyWay","stuks"],["LeadersTargetPct","Leaders","%"],["NPSTarget","NPS","score"]
  ];
  const inactive = new Set(["nee","no","0","false","n","inactief"]);
  const active = row => !inactive.has(norm(row.Actief ?? row.actief ?? "ja"));
  const period = (year,index) => `${year}-${String(index+1).padStart(2,"0")}`;
  const alias = field => field[0].toLowerCase()+field.slice(1);
  const targetIdentity = new Set(["Periode","periode","EntiteitType","entiteitType","Naam","naam","ShopNr","shopNr"]);
  const sellerDrafts = new WeakSet();
  const sellerOriginal = new WeakMap((state.verkopers || []).map(person=>[person,structuredClone(person)]));
  const pendingDeletes = [];
  let carouselAdmin;
  let indexLinksAdmin; let newsAdmin;
  let published = JSON.stringify(base);
  let publishedCorrections = base?.resultaatCorrecties || [];
  let sessionToken = "";
  const chosenEntities = new Map();
  let chosenKpi = "life";
  let yearView = false;
  let qualityGroup=null;

  function showEntry() {
    const app = $("adminApp"), dialog = $("adminEntry");
    const unlock = () => {
      app.inert = false;
      if (dialog.open) dialog.close();
      const section = $("adminSection");
      section.focus();
      if (section.value === "carousel") carouselAdmin.show();
      if (section.value === "index-links") indexLinksAdmin.show(); if (section.value === "newsticker") newsAdmin.show();
    };
    const form = $("adminEntryForm"), input = $("adminPassword"), message = $("adminEntryMessage");
    const submit = form.querySelector("button");
    dialog.addEventListener("cancel",event=>event.preventDefault());
    form.addEventListener("submit",async event=>{
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      try {
        const session = await call("/admin/session", { method:"POST", data:{ code:input.value } });
        saveSession(adminKey, session);
        input.value = "";
        message.textContent = "";
        unlock();
      } catch (error) {
        message.textContent = error.message || "Het wachtwoord kon niet worden gecontroleerd.";
        if (error.status === 401) input.select();
      } finally {
        submit.disabled = false;
      }
    });
    function lock(messageText = "") {
      app.inert = true;
      message.textContent = messageText;
      if (!dialog.open) dialog.showModal();
    }
    window.addEventListener("diestroyers:admin-session-expired", () => lock("Je Admin-sessie is verlopen. Meld je opnieuw aan."));
    if (readSession(adminKey)) unlock();
    else lock();
  }

  function updateShop() {
    const name = $("shopName").value.trim(), number = $("shopNr").value.trim();
    if (name && number) {
      for (const target of state.targets) if (norm(target.EntiteitType || target.entiteitType) === "winkel") {
        target.Naam = name;
        target.ShopNr = number;
      }
    }
    state.shop = {...state.shop,naam:name,shopNr:number};
    $("adminShop").textContent = [name,number].filter(Boolean).join(" · ");
  }

  const listDefinitions = {
    verkopers: {id:"sellerTable", name:"Naam", key:"PersoneelsNr", type:"verkoper", labels:[
      ["Naam","Naam"],["PersoneelsNr","Personeelsnummer"],["ShopNr","Winkelnummer"],["Avatar","Avatarbestand"],["ImportAlias","Importalias"],["Actief","Status"]
    ]},
    district: {id:"districtTable", name:"Winkel", key:"ShopNr", type:"districtwinkel", labels:[
      ["Winkel","Winkelnaam"],["ShopNr","Winkelnummer"],["Regio","Regio"],["Actief","Status"]
    ]}
  };
  function queueSellerDeletion(person,entry) {
    const original=entry && sellerOriginal.get(entry);
    const id=String(original?.PersoneelsNr || original?.personeelsNr || person.id || "").trim();
    const name=String(original?.Naam || original?.naam || person.name || "").trim();
    const aliases=[person.name,original?.ImportAlias,original?.importAlias,entry?.ImportAlias].filter(value=>value && norm(value)!==norm(name));
    if(!id && !name) return;
    if(!archiveReady) {
      status($("saveStatus"),["Het maandarchief is niet beschikbaar. Vernieuw Admin voordat je definitief verwijdert."]);
      return;
    }
    if(!confirm(name+" definitief verwijderen? Alle individuele resultaten, targets en historiek verdwijnen bij het publiceren. Deze actie kan niet via Admin ongedaan worden gemaakt.")) return;
    const removal={id,name,aliases:[...new Set(aliases)]};
    if(entry) state.verkopers=state.verkopers.filter(row=>row!==entry);
    pendingDeletes.push(removal);
    (state.verwijderdeVerkopers ||= []).push(removal);
    archive.purgeConfig(state,[removal]);
    renderRecords("verkopers");
    status($("saveStatus"),[name+" staat klaar om definitief te verwijderen. Klik op Wijzigingen opslaan om te publiceren."],true);
  }
  function renderSellerArchive() {
    const sellerId = row => norm(row.PersoneelsNr || row.personeelsNr);
    const sellerName = row => row.Naam || row.naam;
    const candidates = [
      ...(window.DIESTROYERS_VERKOPERS || []),
      ...(window.DIESTROYERS_RESULTATEN || []).filter(row => norm(row.EntiteitType || row.entiteitType)==="verkoper")
    ];
    const archived = new Map();
    for (const row of candidates) {
      const name = sellerName(row), id = sellerId(row);
      if (!name || state.verkopers.some(seller => (id && sellerId(seller))
        ? sellerId(seller)===id : norm(sellerName(seller))===norm(name))) continue;
      const key = id || norm(name);
      if (!archived.has(key)) archived.set(key,{id,name});
    }
    const removed=archive.sellerMatches(state.verwijderdeVerkopers||[]);
    const visible=[...archived.values()].filter(person=>!removed(person)&&resultEdits.hasSellerHistory(person)).sort((a,b)=>a.name.localeCompare(b.name,"nl-BE"));
    $("sellerArchive").hidden=!visible.length;
    $("archivedSellerTable").innerHTML=visible.map((person,index)=>`<li class="score-row name-only"><span class="score-name">${escape(person.name)}</span><button type="button" class="score-button" data-archive-delete="${index}">Definitief verwijderen</button></li>`).join("");
    for(const button of $("archivedSellerTable").querySelectorAll("[data-archive-delete]")) button.onclick=()=>queueSellerDeletion(visible[Number(button.dataset.archiveDelete)]);
  }
  function renderRecords(kind, selected = -1) {
    const list = state[kind], definition = listDefinitions[kind];
    const sections = kind==="verkopers"
      ? [[$(definition.id),true,"Geen actieve verkopers."],[$("inactiveSellerTable"),false,"Geen gedeactiveerde verkopers in de configuratie."]]
      : [[$(definition.id),null,"Geen winkels."]];
    const renderRow = (entry,index) => {
      const fields = definition.labels.map(([key,label])=>key==="Actief"
        ? `<label class="score-field">${label}<select data-key="${key}"><option value="Ja"${active(entry)?" selected":""}>Actief</option><option value="Nee"${active(entry)?"":" selected"}>Inactief</option></select></label>`
        : `<label class="score-field">${label}<input data-key="${key}" value="${escape(entry[key] ?? entry[alias(key)])}"></label>`).join("");
      const action = kind==="district" ? "Winkel verwijderen" : active(entry) ? "Deactiveren" : "";
      const permanent = kind==="verkopers" && !sellerDrafts.has(entry) ? '<button type="button" class="score-button" data-permanent-delete>Definitief verwijderen</button>' : "";
      const discard = sellerDrafts.has(entry) ? '<button type="button" class="score-button" data-discard>Nieuwe verkoper verwijderen</button>' : "";
      return `<details class="admin-record" data-record-index="${index}"${index===selected?" open":""}><summary>${escape(entry[definition.name] || entry[alias(definition.name)] || "Nieuw")}${active(entry)?"":"<small>Inactief</small>"}</summary>
        <div class="admin-editor"><div class="admin-grid">${fields}</div>${action?`<button type="button" class="score-button" data-remove>${action}</button>`:""}${discard}${permanent}</div></details>`;
    };
    for (const [container,enabled,emptyMessage] of sections) {
      container.innerHTML=list.map((entry,index)=>enabled===null || active(entry)===enabled ? renderRow(entry,index) : "").join("")
        || `<p class="score-empty">${emptyMessage}</p>`;
    }
    sections.flatMap(([container])=>[...container.querySelectorAll("details")]).forEach(panel=>{
      const index = Number(panel.dataset.recordIndex);
      const entry = list[index];
      const summary = panel.querySelector("summary");
      const relocate = () => {
        renderRecords(kind);
        for (const [container] of sections) container.querySelector(`[data-record-index="${index}"] summary`)?.focus();
      };
      const updateSummary = () => {
        summary.textContent = entry[definition.name] || entry[alias(definition.name)] || "Nieuw";
        if (!active(entry)) {
          const status = document.createElement("small");
          status.textContent = "Inactief";
          summary.append(status);
        }
      };
      for (const field of panel.querySelectorAll("[data-key]")) field.onchange = () => {
        const key = field.dataset.key;
        const previous = entry[key] ?? entry[alias(key)];
        const value = field.value.trim();
        if (key===definition.name && value && list.some(other=>other!==entry && norm(other[key] ?? other[alias(key)])===norm(value))) {
          field.value=previous ?? "";
          status($("saveStatus"),["Deze naam komt al voor. Kies een unieke naam."]);
          return;
        }
        entry[key] = value;
        if (Object.hasOwn(entry,alias(key))) entry[alias(key)] = value;
        if (kind==="verkopers" && key==="Actief") {relocate();return;}
        if (key===definition.name && value && previous) for (const target of state.targets) {
          if (norm(target.EntiteitType || target.entiteitType)===definition.type && norm(target.Naam || target.naam)===norm(previous)) target.Naam=value;
        }
        if (key==="ShopNr" && value && previous) for (const target of state.targets) {
          if (norm(target.EntiteitType || target.entiteitType)===definition.type &&
            norm(target.Naam || target.naam)===norm(entry[definition.name] || entry[alias(definition.name)])) target.ShopNr=value;
        }
        updateSummary();
        if (kind==="verkopers" && (key==="Naam" || key==="PersoneelsNr")) renderSellerArchive();
      };
      const remove = panel.querySelector("[data-remove]");
      if (remove) remove.onclick = () => {
        if (kind==="verkopers") {
          entry.Actief="Nee";
          if (Object.hasOwn(entry,"actief")) entry.actief="Nee";
          relocate();
          return;
        } else if (!confirm("Deze winkel uit de districtconfiguratie verwijderen?")) return;
        else list.splice(index,1);
        renderRecords(kind);
      };
      const permanent = panel.querySelector("[data-permanent-delete]");
      if(permanent) permanent.onclick=()=>queueSellerDeletion({id:entry.PersoneelsNr||entry.personeelsNr,name:entry.Naam||entry.naam},entry);
      const discard = panel.querySelector("[data-discard]");
      if (discard) discard.onclick = () => {
        list.splice(index,1);
        if (entry.Naam) state.targets = state.targets.filter(target => norm(target.EntiteitType || target.entiteitType)!=="verkoper" ||
          norm(target.Naam || target.naam)!==norm(entry.Naam));
        renderRecords(kind);
      };
    });
    if (kind==="verkopers") renderSellerArchive();
    if (selected>=0) for (const [container] of sections) container.querySelector("details[open] input")?.focus();
  }

  function entities(mode = $("targetMode").value) {
    if (mode==="winkel") return [{type:"Winkel", name:state.shop.naam, shopNr:state.shop.shopNr,id:String(state.shop.shopNr)}];
    if (mode==="district") return state.district.filter(active).map(row=>({type:"DistrictWinkel",name:row.Winkel||row.winkel,shopNr:String(row.ShopNr || row.shopNr || ""),id:String(row.ShopNr || row.shopNr || "")}));
    return state.verkopers.filter(active).map(row=>({type:"Verkoper",name:row.Naam||row.naam,shopNr:String(row.ShopNr || row.shopNr || state.shop.shopNr),id:String(row.PersoneelsNr || row.personeelsNr || "")}));
  }
  function linkedStoreTargets(entity) {
    const shopNr = norm(state.shop.shopNr);
    if (!shopNr || norm(entity.shopNr)!==shopNr || !["Winkel","DistrictWinkel"].includes(entity.type)) return null;
    const district = state.district.find(row=>norm(row.ShopNr || row.shopNr)===shopNr);
    if (!district) return null;
    return [{type:"Winkel",name:state.shop.naam,shopNr:state.shop.shopNr},
      {type:"DistrictWinkel",name:district.Winkel || district.Naam,shopNr:district.ShopNr || district.shopNr}];
  }
  function targetRows(entity,per,matchNumber = false) {
    return state.targets.filter(row=>{
      if ((row.Periode || row.periode)!==per || norm(row.EntiteitType || row.entiteitType)!==norm(entity.type)) return false;
      const number = norm(row.ShopNr || row.shopNr);
      if (matchNumber && number) return number===norm(entity.shopNr);
      return norm(row.Naam || row.naam)===norm(entity.name) && (!number || number===norm(entity.shopNr));
    });
  }
  function valueFor(row,field) {
    return row?.[field] ?? row?.[alias(field)];
  }
  function readTarget(entity,per,field) {
    const shared = linkedStoreTargets(entity);
    for (const item of shared || [entity]) {
      const rows = targetRows(item,per,Boolean(shared));
      for (const row of shared ? rows : rows.slice(0,1)) {
        const value = valueFor(row,field);
        if (value!==undefined && value!==null && value!=="") return value;
      }
    }
  }
  function setTarget(entity,per,field,value) {
    const shared = linkedStoreTargets(entity);
    for (const item of shared || [entity]) {
      let rows = targetRows(item,per,Boolean(shared));
      if (!shared) rows = rows.slice(0,1);
      if (!rows.length) {
        rows = [{Periode:per, EntiteitType:item.type, Naam:item.name, ShopNr:item.shopNr}];
        state.targets.push(...rows);
      }
      for (const row of rows) {
        row[field] = value;
        if (Object.hasOwn(row,alias(field))) row[alias(field)] = value;
      }
    }
  }
  function synchronizeStoreTargets() {
    const own = {type:"Winkel",name:state.shop.naam,shopNr:state.shop.shopNr};
    if (!linkedStoreTargets(own)) return;
    const periods = new Set(state.targets.map(row=>row.Periode || row.periode).filter(Boolean));
    for (const per of periods) {
      for (const [field] of kpis) {
        const value = readTarget(own,per,field);
        if (value!==undefined) setTarget(own,per,field,value);
      }
    }
  }
  function removeTarget(entity,per,field) {
    const shared=linkedStoreTargets(entity);
    for (const item of shared || [entity]) {
      const rows=targetRows(item,per,Boolean(shared));
      for (const row of shared ? rows : rows.slice(0,1)) {
        delete row[field];
        delete row[alias(field)];
        if (Object.keys(row).every(key=>targetIdentity.has(key))) state.targets.splice(state.targets.indexOf(row),1);
      }
    }
  }

  function corrections() {
    return Array.isArray(state.resultaatCorrecties) ? state.resultaatCorrecties : [];
  }
  function removeCorrection(entity,per,field) {
    const rows=corrections(), row=resultEdits.lookup(rows,entity,per);
    if (!row) return;
    delete row.waarden[field];
    if (row.verwacht) delete row.verwacht[field];
    if (!Object.keys(row.waarden).length) rows.splice(rows.indexOf(row),1);
    if (!rows.length) delete state.resultaatCorrecties;
  }
  function setCorrection(entity,per,field,value) {
    if (value===resultEdits.imported(entity,per,field)) { removeCorrection(entity,per,field);return; }
    const rows=corrections();
    let row=resultEdits.lookup(rows,entity,per);
    if (!row) {
      row={...resultEdits.canonical(entity),periode:per,naam:entity.name,shopNr:entity.shopNr,waarden:{},verwacht:{}};
      rows.push(row);
      state.resultaatCorrecties=rows;
    }
    row.waarden[field]=value;
    (row.verwacht ||= {})[field]=resultEdits.imported(entity,per,field);
  }

  function isArchived(period) {
    return Object.hasOwn(storedArchive.maanden,period);
  }

  function archivedDrafts() {
    return corrections().filter(row=>isArchived(row.periode));
  }

  function isResults() { return $("adminSection").value==="resultaten"; }
  function catalog() {
    return isResults() ? resultEdits.kpis : resultEdits.kpis.filter(kpi=>kpi.target);
  }
  function selectedEntities(items) {
    if ($("editorLayout").value==="kpi" || !$("targetEntity").value) return items;
    return items.filter(entity=>entity.id===$("targetEntity").value);
  }
  function targetField(kpi) {
    const entry=kpis.find(([key])=>key===kpi.target);
    return entry ? {key:kpi.target,label:"Target · "+entry[2],step:kpi.id==="buyway"?"1":"any",min:0,
      max:kpi.id==="leaders"?100:undefined} : null;
  }
  function importedTarget(entity,per,field) {
    const row=resultEdits.importedRow(entity,per);
    const value=Number(row?.[field] ?? row?.[alias(field)]);
    if (value>0) return {value,source:"Excel"};
    if (entity.type==="DistrictWinkel" && String(entity.shopNr)===String(state.shop.shopNr)) {
      const own={type:"Winkel",name:state.shop.naam,shopNr:state.shop.shopNr};
      const fallback=Number(readTarget(own,per,field));
      if (fallback>0) return {value:fallback,source:"Winkeltarget"};
    }
    const standard=window.Diestroyers.registry.defaultTarget(field,entity.type);
    return {value:standard,source:standard===null?"":"Standaardtarget"};
  }
  function cellData(entity,kpi,per,showResults=isResults()) {
    const target=targetField(kpi);
    const set=target ? readTarget(entity,per,target.key) : undefined;
    const fallback=target ? importedTarget(entity,per,target.key) : {value:null,source:""};
    const targetValue=set ?? fallback.value;
    const correction=resultEdits.lookup(corrections(),entity,per);
    const resultFields=kpi.fields.map(field=>{
      const imported=resultEdits.imported(entity,per,field.key);
      const manual=correction?.waarden?.[field.key], expected=correction?.verwacht?.[field.key];
      return {...field,original:imported,value:manual ?? imported,overridden:manual!==undefined,archived:isArchived(per),
        conflict:manual!==undefined && imported!==manual && expected!==imported};
    });
    const chances=resultFields.find(field=>field.key.endsWith("Kansen"));
    const npsResponses=resultFields.find(field=>field.key==="NPSResponses");
    const noChances=chances?.value===0;
    const noSurveys=npsResponses?.value===0;
    const missingFields=resultFields.filter(field=>field.value===null && !(field.key==="NPS" && noSurveys));
    const measuredZero=resultFields[0]?.value===0 && (!chances || chances.value>0) && (!npsResponses || npsResponses.value>0);
    const missingTarget=Boolean(target && !(Number(targetValue)>0));
    return {
      entity,kpi,missingTarget,missingResult:missingFields.length>0,noChances,noSurveys,measuredZero,missingFields,
      fields:showResults ? resultFields : [{
        ...target,original:fallback.value,source:fallback.source,value:targetValue,overridden:set!==undefined
      }]
    };
  }
  function statusText(cell) {
    return [
      cell.missingTarget?"Ontbrekend target":null,
      cell.missingResult?"Ontbrekend cijfer":null,cell.noChances?"Geen geregistreerde kansen":null,
      cell.noSurveys?"Geen enquêtes":null,cell.measuredZero?"Gemeten nul":null
    ].filter(Boolean).join(" · ");
  }
  function editorEntities(mode=$("targetMode").value,withHistory=isResults()) {
    const items=entities(mode).filter(item=>item.name && item.id);
    if (!withHistory || mode!=="verkopers") return items;
    const known=new Set(items.map(item=>item.id));
    const configured=new Set(state.verkopers.map(row=>String(row.PersoneelsNr || row.personeelsNr || "").trim()));
    for (const row of [...state.verkopers,...(window.DIESTROYERS_RESULTATEN || []).filter(item=>norm(item.EntiteitType)==="verkoper")]) {
      const id=String(row.PersoneelsNr || row.personeelsNr || "").trim(), name=row.Naam || row.naam;
      if (!id || !name || known.has(id)) continue;
      known.add(id);
      if (!configured.has(id) && !resultEdits.hasSellerHistory({id,name})) continue;
      items.push({type:"Verkoper",id,name,displayName:name+" · historiek",shopNr:String(row.ShopNr || row.shopNr || state.shop.shopNr)});
    }
    return items;
  }
  function editorSelection(items=editorEntities(),definitions=catalog()) {
    const selected=definitions.find(item=>item.id===$("targetKpi").value) || definitions[0];
    return {
      entities:selectedEntities(items),
      definitions:$("editorLayout").value==="kpi" ? [selected].filter(Boolean) : definitions
    };
  }
  function editorCount(cells) {
    const results=cells.filter(item=>item.missingResult).length;
    const targets=cells.filter(item=>item.missingTarget).length;
    const withoutVolume=cells.filter(item=>item.noChances || item.noSurveys).length;
    const zero=cells.filter(item=>item.measuredZero).length;
    const total=cells.length;
    $("editorCount").textContent=total ? `${total} KPI’s${yearView?", geteld per maand":""} · ${targets} zonder target · ${results} met ontbrekend cijfer · ${withoutVolume} zonder kansen of enquêtes · ${zero} gemeten nul` : "";
  }
  function visibleInFilter(item) {
    const filter=$("editorFilter").value;
    return filter==="all" || (filter==="targets" && item.missingTarget) || (filter==="results" && item.missingResult)
      || (filter==="no-volume" && (item.noChances || item.noSurveys)) || (filter==="zero" && item.measuredZero);
  }
  function renderTargets() {
    const items=editorEntities();
    const scope=$("targetMode").value, picker=$("targetEntity"), byKpi=$("editorLayout").value==="kpi";
    const mode=isResults(), definitions=catalog(), per=$("editorPeriod").value, editor=$("targetEditor");
    const year=$("editorYear").valueAsNumber;
    const saved=chosenEntities.get(scope);
    picker.innerHTML=(items.length>1?'<option value="">Alles in deze groep</option>':"")+
      items.map(item=>`<option value="${escape(item.id)}">${escape(item.displayName || item.name)}</option>`).join("");
    if (saved!==undefined && [...picker.options].some(option=>option.value===saved)) picker.value=saved;
    else if (items.length) picker.value=items[0].id;
    $("targetKpi").innerHTML=definitions.map(item=>`<option value="${item.id}">${item.label}</option>`).join("");
    if (definitions.some(item=>item.id===chosenKpi)) $("targetKpi").value=chosenKpi;
    $("editorKpiField").hidden=!byKpi;
    $("editorEntityField").hidden=byKpi || items.length<2;
    $("editorTitle").textContent=mode?"Resultaten aanpassen":"Targets";
    $("targetCopy").hidden=mode;
    $("editorYearToggle").setAttribute("aria-pressed",String(yearView));
    $("editorMonthField").hidden=yearView;
    $("editorYearField").hidden=!yearView;
    $("editorPrev").textContent=yearView?"Vorig jaar":"Vorige";
    $("editorNext").textContent=yearView?"Volgend jaar":"Volgende";
    const current=resultEdits.closedMonth();
    const regional=mode && scope==="district";
    const locked=month=>mode && (regional || month>=current || !archiveReady || Boolean(base?.archiefVersie && !isArchived(month)));
    const validPeriod=yearView?$("editorYear").validity.valid:periodFormat.test(per);
    const periods=validPeriod?(yearView?months.map((_,index)=>period(year,index)):[per]):[];
    $("saveData").hidden=mode && !periods.some(month=>!locked(month));
    $("editorSource").textContent=mode
      ? regional ? "Districtsresultaten komen uit de actieve maand."
        : !archiveReady ? "Het maandarchief kon niet worden geladen. Vernieuw Admin om resultaten te bewerken."
        : yearView ? "Bewerk de beschikbare historische maanden. Dagstart beheert de lopende en toekomstige maanden. NPS volgt de enquêtes."
        : per>=current ? "Resultaten voor de lopende en toekomstige maanden komen via Dagstart en zijn alleen-lezen."
        : isArchived(per) ? "Correcties komen rechtstreeks in het maandarchief. NPS blijft gebaseerd op de enquêtes."
        : locked(per) ? "Sluit deze maand eerst af in Archief om resultaten te bewerken."
        : "Opgeslagen correcties gaan bij de volgende Dagstart of website-update naar Excel."
      : "Vul meerdere targets achter elkaar in. Eigen winkel en dezelfde winkel in Districtswinkels delen één target.";
    $("editorPrev").disabled=!validPeriod || (yearView && year===1000);
    $("editorNext").disabled=!validPeriod || (yearView && year===9999);
    if (!validPeriod || !items.length) {
      editor.innerHTML=`<p class="score-empty">Kies ${yearView?"een geldig jaar":"een geldige maand"} en een verkoper of winkel.</p>`;
      editorCount([]);
      return;
    }
    const selection=editorSelection(items,definitions);
    const cells=[];
    const rows=selection.entities.flatMap(entity=>selection.definitions.map(kpi=>periods.map(month=>{
      const cell={...cellData(entity,kpi,month,mode),month,index:cells.length,readOnly:locked(month) || mode && kpi.id==="nps"};
      cells.push(cell);
      return cell;
    })));
    editorCount(cells);
    const visible=rows.filter(row=>row.some(visibleInFilter));
    if (!visible.length) {
      editor.innerHTML='<p class="score-empty">Geen resultaten voor deze filter.</p>';
      return;
    }
    const showPerson=byKpi || selection.entities.length>1;
    editor.innerHTML=yearView?renderYear(visible,periods,locked,mode,byKpi,showPerson,year):visible.map(([cell])=>{
      const {entity,kpi,fields}=cell;
      const status=statusText(cell);
      return `<section class="admin-edit-row${mode?" results":""}" data-cell="${cell.index}" data-admin-kpi="${escape(kpi.id)}">
        <div><h3>${escape(byKpi ? entity.name : kpi.label)}</h3>
          ${showPerson&&!byKpi?`<span class="score-muted">${escape(entity.name)}</span>`:""}
          <small class="score-muted"${status?"":" hidden"} data-result-status>${escape(status)}</small>
        </div>
        <div class="admin-edit-values">${fields.map(field=>renderEditField(cell,field,mode)).join("")}</div>
      </section>`;
    }).join("");
    bindEditorFields(editor,cells,mode);
  }
  function renderYear(rows,periods,locked,mode,byKpi,showPerson,year) {
    const headers=periods.map((month,index)=>`<th scope="col" title="${months[index]}">${shortMonths[index]}
      ${locked(month)?'<small>Alleen lezen</small>':""}</th>`).join("");
    const body=rows.map(row=>{
      const {entity,kpi,fields}=row[0];
      return fields.map((field,fieldIndex)=>`<tr><th scope="row">
        ${escape(byKpi?entity.name:kpi.label)}
        ${showPerson && !byKpi?`<small>${escape(entity.name)}</small>`:""}
        <small>${escape(byKpi?kpi.label+" · "+field.label:field.label)}</small>
      </th>${row.map((cell,monthIndex)=>visibleInFilter(cell)?`<td data-cell="${cell.index}">${renderEditField(cell,cell.fields[fieldIndex],mode,months[monthIndex])}</td>`:
        '<td class="admin-year-filtered" aria-label="Valt buiten de filter">–</td>').join("")}</tr>`).join("");
    }).join("");
    return `<div class="admin-year-table" role="region" aria-label="Jaaroverzicht ${year}" tabindex="0"><table aria-label="${mode?"Resultaten":"Targets"} ${year}">
      <thead><tr><th scope="col">${byKpi?"Verkoper of winkel":"KPI"}</th>${headers}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  function renderEditField(cell,field,mode,monthName="") {
    const origin=fieldOrigin(field,mode);
    const canReset=!cell.readOnly && field.overridden && (!mode || field.value!==field.original);
    const description=monthName?editorFieldDescription(cell,origin):"";
    const label=monthName?`${cell.entity.name} · ${cell.kpi.label} · ${field.label} · ${monthName}`:"";
    return `<div class="admin-edit-field">
      <label class="score-field">${monthName?"":escape(field.label)}
        <input class="admin-edit-value" data-key="${field.key}" type="number" step="${field.step}"${field.min===undefined?"":` min="${field.min}"`}${field.max===undefined?"":` max="${field.max}"`}
          inputmode="${field.step==="1"?"numeric":"decimal"}" enterkeyhint="next" value="${escape(field.value??"")}" placeholder="–"${cell.readOnly?" readonly":""}
          ${monthName?`aria-label="${escape(label)}" title="${escape(description)}"`:""}></label>
      ${monthName?"":`<span class="score-muted" data-origin>${escape(origin)}</span>`}
      ${cell.readOnly?"":`<button class="score-button admin-edit-reset" type="button" data-reset="${field.key}"${canReset?"":" hidden"}
        ${monthName?`aria-label="${mode?"Intrekken":"Wis"} · ${escape(label)}"`:""}>${mode?"Intrekken":"Wis"}</button>`}
    </div>`;
  }
  function editorFieldDescription(cell,origin) {
    return [origin,statusText(cell)].filter(Boolean).join(" · ");
  }
  function bindEditorFields(editor,cells,mode) {
    const inputs=[...editor.querySelectorAll(".admin-edit-value:not([readonly])")];
    inputs.forEach((input,index)=>{
      const row=input.closest("[data-cell]");
      const cellIndex=Number(row.dataset.cell);
      const current=cells[cellIndex];
      const {entity,kpi,month:per}=current;
      const key=input.dataset.key, reset=input.closest(".admin-edit-field").querySelector("[data-reset]");
      const origin=input.closest(".admin-edit-field").querySelector("[data-origin]");
      function updateField() {
        const cell=cellData(entity,kpi,per,mode);
        const data=cell.fields.find(field=>field.key===key);
        const description=fieldOrigin(data,mode);
        if (origin) origin.textContent=description;
        else input.title=editorFieldDescription(cell,description);
        reset.hidden=!data.overridden || mode && data.value===data.original;
        const observed=row.querySelector("[data-result-status]");
        if (observed) {
          observed.textContent=statusText(cell);
          observed.hidden=!observed.textContent;
        }
        Object.assign(current,cell);
        editorCount(cells);
        return data.value ?? "";
      }
      input.oninput=()=>{
        if (input.value==="" || !input.checkValidity()) return;
        if (mode) {
          if (!resultEdits.valid(entity.type,key,input.valueAsNumber)) return;
          setCorrection(entity,per,key,input.valueAsNumber);
        } else setTarget(entity,per,key,input.valueAsNumber);
        $("editorSaveStatus").textContent="";
        updateField();
      };
      input.onblur=()=>{
        if (input.value==="" || !input.checkValidity()) input.value=updateField();
      };
      input.onkeydown=event=>{
        if (event.key!=="Enter") return;
        event.preventDefault();
        const next=inputs[index+1];
        if (next) { next.focus();next.select(); }
      };
      reset.onclick=()=>{
        if (mode) removeCorrection(entity,per,key);
        else removeTarget(entity,per,key);
        $("editorSaveStatus").textContent="";
        input.value=updateField();
        input.focus();
      };
    });
  }
  function fieldOrigin(field, mode) {
    if (!field.overridden) return field.value===null ? "Ontbreekt" : (field.source || (mode && field.archived?"Archief":"Excel"));
    if (mode && field.archived) return "Nog op te slaan in Archief";
    if (mode && field.conflict) return "Bron gewijzigd · "+(field.original===null?"leeg":formatNumber.format(field.original));
    if (mode) return field.value===field.original ? "Verwerkt in Excel"
      : field.original===null ? "Wacht op Excel" : "Wacht op Excel · bron "+formatNumber.format(field.original);
    return field.original===null ? "Eigen target" : "Eigen target · bron "+formatNumber.format(field.original);
  }
  function stepPeriod(offset) {
    if (yearView) {
      const input=$("editorYear");
      if (!input.validity.valid) return;
      const year=input.valueAsNumber+offset;
      if (year>=1000 && year<=9999) input.value=year;
      renderTargets();
      return;
    }
    const input=$("editorPeriod");
    if (!periodFormat.test(input.value)) return;
    const [year,month]=input.value.split("-").map(Number);
    const next=new Date(Date.UTC(year,month-1+offset,1));
    input.value=period(next.getUTCFullYear(),next.getUTCMonth());
    renderTargets();
  }
  function toggleYearView() {
    const month=$("editorPeriod"), year=$("editorYear");
    if (!yearView) year.value=month.value.slice(0,4) || new Date().getFullYear();
    else if (year.validity.valid) month.value=period(year.valueAsNumber,Number(month.value.slice(5) || "01")-1);
    yearView=!yearView;
    renderTargets();
  }
  function copyTargets(previousYear) {
    const per=$("editorPeriod").value;
    if (yearView?!$("editorYear").validity.valid:!periodFormat.test(per)) return;
    const year=yearView?$("editorYear").valueAsNumber:Number(per.slice(0,4));
    if (!confirm(previousYear?"Targets voor deze verkopers of winkels en KPI’s van vorig jaar kopiëren?":"Targets uit januari voor deze verkopers of winkels en KPI’s naar alle maanden kopiëren?")) return;
    const selection=editorSelection();
    for (const entity of selection.entities) months.forEach((_,index)=>{
      if (!previousYear && index===0) return;
      const source=period(year-(previousYear?1:0),previousYear?index:0);
      for (const kpi of selection.definitions) {
        const value=readTarget(entity,source,kpi.target);
        if (value!==undefined) setTarget(entity,period(year,index),kpi.target,value);
      }
    });
    $("editorSaveStatus").textContent="";
    renderTargets();
  }

  function showIncentives(selected = -1) {
    const container = $("tvIncentiveTable");
    const totals = monthly.monthlyCounts(window.DIESTROYERS_RESULTATEN || [],window.DIESTROYERS_HISTORIEK_MAAND || [],state.shop);
    const report = [...totals.keys()].sort().at(-1);
    container.innerHTML = state.tvIncentives.map((entry,index)=>`<details class="admin-record"${index===selected?" open":""}>
      <summary>${escape(entry.name || "Nieuwe incentive")}</summary>
      <div class="admin-editor">
        <label class="admin-checkbox"><input data-field="active" type="checkbox"${entry.active?" checked":""}> Actief op TV</label>
        <div class="admin-grid">
          <label class="score-field">Naam<input data-field="name" maxlength="55" value="${escape(entry.name)}"></label>
          <label class="score-field">Startdatum<input data-field="startDate" type="date" value="${escape(entry.startDate)}"></label>
          <label class="score-field">Einddatum<input data-field="endDate" type="date" value="${escape(entry.endDate)}"></label>
          <label class="score-field">Doel in stuks<input data-field="goal" type="number" min="1" max="500" step="1" value="${escape(entry.goal)}"></label>
        </div>
        <p class="score-muted" data-progress></p>
        <button class="score-button" data-remove type="button">Incentive verwijderen</button>
      </div></details>`).join("") || '<p class="score-empty">Geen incentives ingesteld.</p>';
    [...container.querySelectorAll("details")].forEach((panel,index)=>{
      const entry = state.tvIncentives[index], progress = panel.querySelector("[data-progress]");
      function update() {
        if (!monthly.valid(entry)) { progress.textContent="Controleer de instellingen."; return; }
        const counts = monthly.progress(entry,totals,report);
        progress.textContent = counts.available ? `Winkelstand: ${counts.life+counts.insurance} / ${entry.goal}${counts.missing?" · onvolledig":""}` : "Nog geen resultaten.";
      }
      for (const input of panel.querySelectorAll("[data-field]")) input.oninput=()=>{
        entry[input.dataset.field]=input.type==="checkbox"?input.checked:input.type==="number"?input.valueAsNumber:input.value;
        panel.querySelector("summary").textContent=entry.name || "Nieuwe incentive";
        update();
      };
      panel.querySelector("[data-remove]").onclick=()=>{
        if (!confirm("Deze incentive verwijderen?")) return;
        state.tvIncentives.splice(index,1);
        showIncentives();
      };
      update();
    });
    if (selected>=0) container.querySelector("details[open] input[data-field=name]")?.focus();
  }
  function addIncentive() {
    const date = new Date(), year = date.getFullYear(), month = date.getMonth();
    const start = period(year,month);
    state.tvIncentives.push({name:"Incentive "+months[month],active:false,startDate:start+"-01",endDate:start+"-"+new Date(year,month+1,0).getDate(),goal:110});
    showIncentives(state.tvIncentives.length-1);
  }

  function bindDecember() {
    const fields = {decemberActive:"active",decemberStart:"startDate",decemberEnd:"endDate"};
    const button = $("decemberOpenAll");
    let rule = state.decemberIncentive || december.defaults(), staged;
    const update = () => {
      const issues = december.issues(rule);
      const result = issues.length ? null : december.snapshot(rule,[],null);
      button.disabled = !(rule.active && result?.pending);
      $("decemberStatus").textContent = issues.join(" ") ||
        (staged && result?.today?.date===staged ? "Sla de wijzigingen op om het deurtje op alle schermen te openen." :
          result?.today ? "Het deurtje van vandaag is geopend in deze configuratie." : "");
    };
    button.onclick = () => {
      const pending = december.snapshot(rule,[],null).pending;
      if (!rule.active || !pending) return;
      staged = pending.date;
      state.decemberIncentive = rule;
      rule.openedDates = [...(Array.isArray(rule.openedDates)?rule.openedDates:[]),staged];
      update();
    };
    for (const [id,key] of Object.entries(fields)) {
      const input = $(id);
      if (input.type==="checkbox") input.checked=rule[key]===true;
      else input.value=rule[key] ?? "";
      input.oninput=()=>{
        state.decemberIncentive=rule;
        rule[key]=input.type==="checkbox"?input.checked:input.value;
        update();
      };
    }
    update();
  }

  function issues() {
    updateShop();
    const errors = [];
    if (!base) errors.push("De bestaande configuratie is niet geladen.");
    if (!archiveReady) errors.push("Het maandarchief kon niet worden ingelezen. Vernieuw Admin.");
    if (!state.shop.shopNr || !state.shop.naam) errors.push("Vul de winkelnaam en het winkelnummer in.");
    for (const [kind,definition] of Object.entries(listDefinitions)) {
      const keys = new Set(), names = new Set();
      for (const entry of state[kind]) {
        const name = norm(entry[definition.name] ?? entry[alias(definition.name)]);
        const key = norm(entry[definition.key] ?? entry[alias(definition.key)]);
        const label = entry[definition.name] || entry[definition.key] || kind;
        if (!name || !key) errors.push(label+": vul naam en nummer in.");
        if (key && keys.has(key)) errors.push(label+": dit nummer komt meermaals voor.");
        if (name && names.has(name)) errors.push(label+": deze naam komt meermaals voor.");
        if (key) keys.add(key);
        if (name) names.add(name);
      }
    }
    const removed=archive.sellerMatches(state.verwijderdeVerkopers||[]);
    if(state.verkopers.some(removed)) errors.push("Een definitief verwijderde verkoper kan niet opnieuw worden toegevoegd.");
    for (const [index,entry] of state.tvIncentives.entries()) {
      const label = entry.name?.trim() || "Incentive "+(index+1);
      const dateIssue = monthly.dateError(entry);
      if (!entry.name?.trim()) errors.push(label+": naam ontbreekt.");
      if (!monthly.validGoal(entry.goal)) errors.push(label+": vul een geheel doel tussen 1 en 500 in.");
      if (dateIssue) errors.push(label+": "+dateIssue);
    }
    for (const row of corrections()) {
      if (!periodFormat.test(row.periode) || row.periode>=resultEdits.closedMonth() || !row.id ||
        Object.entries(row.waarden || {}).some(([key,value])=>!resultEdits.valid(row.type,key,value))) {
        errors.push("Een resultaatcorrectie bevat een ongeldige waarde of periode. Controleer Resultaten aanpassen.");
        break;
      }
    }
    if (state.decemberIncentive) errors.push(...december.issues(state.decemberIncentive));
    return errors;
  }
  function status(element,messages,ok=false) {
    element.innerHTML = `<div class="${ok?"admin-ok":"admin-warning"}">${messages.map(escape).join("<br>")}</div>`;
  }
  function validate() {
    const errors = issues();
    status($("validationOutput"),errors.length?errors:["Geen blokkerende fouten gevonden."],!errors.length);
    return errors;
  }

  function readStoredToken(storage) {
    try { return window[storage].getItem(tokenKey) || ""; } catch { return ""; }
  }
  function writeStoredToken(storage,value) {
    try {
      if (value) window[storage].setItem(tokenKey,value);
      else window[storage].removeItem(tokenKey);
      return true;
    } catch { return false; }
  }
  function readToken() {
    return readStoredToken("localStorage") || sessionToken || readStoredToken("sessionStorage");
  }
  function rememberToken(token,persistent) {
    if (persistent && writeStoredToken("localStorage",token)) {
      sessionToken="";
      writeStoredToken("sessionStorage","");
      return true;
    }
    sessionToken=token;
    writeStoredToken("sessionStorage",token);
    return !persistent;
  }
  function forgetToken() {
    sessionToken="";
    const localCleared=writeStoredToken("localStorage","");
    const sessionCleared=writeStoredToken("sessionStorage","");
    return localCleared && sessionCleared;
  }
  function requestToken() {
    const dialog = $("githubSaveDialog"), field = $("githubSaveToken");
    dialog.querySelector("form").reset();
    dialog.returnValue="";
    return new Promise(resolve=>{
      dialog.addEventListener("close",()=>{
        const token=dialog.returnValue==="publish"?field.value.trim():"";
        const persistent=$("rememberGithubToken").checked;
        field.value="";
        resolve({token,persistent});
      },{once:true});
      dialog.showModal();
    });
  }
  function parseConfig(file) {
    if (file.encoding!=="base64" || !file.sha) throw new Error("GitHub gaf geen leesbare configuratie terug.");
    const bytes = Uint8Array.from(atob(file.content.replace(/\s/g,"")),char=>char.charCodeAt(0));
    const source = new TextDecoder().decode(bytes);
    const match = source.match(/^\s*window\.DIESTROYERS_CONFIG_DATA\s*=\s*([\s\S]+);\s*$/);
    if (!match) throw new Error("De configuratie op GitHub heeft een ongeldige indeling.");
    return JSON.stringify(JSON.parse(match[1]));
  }
  function base64(text) {
    let bytes="";
    for (const byte of new TextEncoder().encode(text)) bytes+=String.fromCharCode(byte);
    return btoa(bytes);
  }
  function checkResponse(response) {
    if (response.ok) return;
    if ([401,403,404].includes(response.status)) {
      forgetToken();
      throw new Error("GitHub weigert toegang. Controleer de schrijfrechten van je token voor Contents.");
    }
    if ([409,422].includes(response.status)) throw new Error("GitHub accepteerde de wijziging niet. Download je versie en herlaad Admin.");
    throw new Error("GitHub kon de configuratie niet opslaan (HTTP "+response.status+").");
  }
  function snapshot() {
    synchronizeStoreTargets();
    return {...state,version:new Date().toISOString(),source:"admin"};
  }
  function serialize(data) {
    return "window.DIESTROYERS_CONFIG_DATA = "+JSON.stringify(data,null,2)+";\n";
  }
  async function readCurrentConfig(headers) {
    const response=await fetch(configEndpoint+"?ref=main",{headers,cache:"no-store"});
    checkResponse(response);
    return response.json();
  }
  function writeConfig(headers,file,data,message) {
    return fetch(configEndpoint,{method:"PUT",headers:{...headers,"Content-Type":"application/json"},
      body:JSON.stringify({branch:"main",sha:file.sha,message,content:base64(serialize(data))})});
  }
  async function publishArchive(headers,saved,changes,removals=[]) {
    const repo="https://api.github.com/repos/michske86/VDB208Tools";
    const request=async url=>{
      const response=await fetch(url,{headers,cache:"no-store"});
      checkResponse(response);
      return response.json();
    };
    const head=(await request(repo+"/git/ref/heads/main")).object?.sha;
    if (!/^[a-f0-9]{40}$/.test(head||"")) throw new Error("De GitHub-versie kon niet worden gecontroleerd.");
    const pinned=await request(configEndpoint+"?ref="+head);
    if (parseConfig(pinned)!==published) throw new Error("De configuratie is intussen gewijzigd. Vernieuw Admin.");
    const stamp=new Date();
    const next=structuredClone(storedArchive);
    next.versie=stamp.toISOString();
    for (const draft of changes) archive.update(next.maanden[draft.periode],draft,resultEdits,String(state.shop.shopNr),stamp);
    saved.archiefVersie=next.versie;
    const periods=new Set(changes.map(row=>row.periode));
    if(removals.length) for(const [period,month] of Object.entries(next.maanden)) {
      const before=JSON.stringify(month);
      archive.purgeMonth(month,removals);
      if(JSON.stringify(month)!==before) periods.add(period);
    }
    const files=[
      ["assets/config-data.js",serialize(saved)],["assets/archief-data.js",archive.project(next)],
      ...[...periods].map(period=>["archief/"+period+".json",JSON.stringify(next.maanden[period],null,2)+"\n"])
    ];
    if(removals.length) {
      const readRaw=async path=>{
        const response=await fetch(repo+"/contents/Diestroyers/"+path+"?ref="+head,{headers:{...headers,Accept:"application/vnd.github.raw+json"},cache:"no-store"});
        checkResponse(response);
        return response.text();
      };
      const auxiliary=["assets/klantbeleving-archief.js","assets/december-sales.json","assets/nps-reviews-last-good.json","assets/omzet-snapshots.tsv","assets/resultaten-recovery.tsv"];
      const [bundle,version,...extras]=await Promise.all(["assets/dashboard-data.js","dashboard-version.json",...auxiliary].map(readRaw));
      const result=await archive.purgeBundle(bundle,removals);
      files.push(["assets/dashboard-data.js",result.bundle],["dashboard-version.json",JSON.stringify({...JSON.parse(version),dataRevision:result.revision})+"\n"]);
      for(const [index,path] of auxiliary.entries()) {
        const content=archive.purgeAuxiliary(path,extras[index],removals);
        if(content!==extras[index]) files.push([path,content]);
      }
    }
    // De volledige resultaatbundel is groter dan een normale configuratiewijziging.
    // Upload blobs afzonderlijk en publiceer alle bestanden via één fast-forward commit.
    if(removals.length) {
      const post=async (path,body,method="POST")=>{
        const response=await fetch(repo+path,{method,headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify(body)});
        checkResponse(response);
        return response.json();
      };
      const parent=await request(repo+"/git/commits/"+head);
      const tree=[];
      for(const [path,content] of files) {
        const blob=await post("/git/blobs",{content:base64(content),encoding:"base64"});
        if(!blob.sha) throw new Error("GitHub kon een verwijderbestand niet opslaan.");
        tree.push({path:"Diestroyers/"+path,mode:"100644",type:"blob",sha:blob.sha});
      }
      const updatedTree=await post("/git/trees",{base_tree:parent.tree.sha,tree});
      const commit=await post("/git/commits",{message:"Verwijder verkoper en individuele historiek",tree:updatedTree.sha,parents:[head]});
      await post("/git/refs/heads/main",{sha:commit.sha,force:false},"PATCH");
    } else {
    const response=await fetch("https://api.github.com/graphql",{method:"POST",headers:{...headers,"Content-Type":"application/json"},
      body:JSON.stringify({
        query:"mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid}}}",
        variables:{input:{branch:{repositoryNameWithOwner:"michske86/VDB208Tools",branchName:"main"},expectedHeadOid:head,
          message:{headline:"Corrigeer Diestroyers-maandarchief"},
          fileChanges:{additions:files.map(([path,content])=>({path:"Diestroyers/"+path,contents:base64(content)}))}}}
      })});
    checkResponse(response);
    const result=await response.json();
    if (!result.data?.createCommitOnBranch?.commit?.oid) throw new Error("GitHub kon het archief niet opslaan. Vernieuw Admin als er intussen nieuwe cijfers zijn.");
    }
    storedArchive=next;
    window.DIESTROYERS_ARCHIEF=next;
    window.DIESTROYERS_CONFIG_DATA=saved;
    archive.apply(window);
    state.archiefVersie=next.versie;
  }
  async function save(event) {
    const buttons=[$("saveConfig"),$("saveData"),$("forgetGithubToken"),$("indexLinksPublish"),$("newsPublish")];
    if (buttons.some(button=>button.disabled)) return;
    const carousel=$("adminSection").value==="carousel";
    const indexLinks=$("adminSection").value==="index-links";
    const news=$("adminSection").value==="newsticker"; const output=news?$("newsSaveStatus"):indexLinks?$("indexLinksSaveStatus"):event?.currentTarget?.id==="saveData"?$("editorSaveStatus"):$("saveStatus");
    if (carousel && !carouselAdmin.hasChanges()) { status(output,["Er zijn geen carrouselwijzigingen om op te slaan."],true); return; }
    const errors=news?newsAdmin.validationErrors():indexLinks?indexLinksAdmin.validationErrors():carousel?[]:validate();
    if (indexLinks && !errors.length && !indexLinksAdmin.hasChanges()) { status(output,["Er zijn geen linkwijzigingen om op te slaan."],true); return; }
    if (errors.length) { status(output,errors); return; }
    buttons.forEach(button=>{button.disabled=true;});
    $("targetEditor").inert=true;
    $("targetCopy").inert=true;
    if (carousel) carouselAdmin.lock(true);
    if (indexLinks) indexLinksAdmin.lock(true); if (news) newsAdmin.lock(true);
    try {
      const storedToken=readToken();
      const {token,persistent}=storedToken?{token:storedToken}:await requestToken();
      if (!token) return;
      const tokenNotes=()=>!storedToken && !rememberToken(token,persistent)
        ? ["De browser kon de token alleen voor dit tabblad onthouden."] : [];
      output.textContent=indexLinks?"208Tools-links opslaan op GitHub…":"Configuratie wordt opgeslagen op GitHub…";
      const headers={Authorization:"Bearer "+token,Accept:"application/vnd.github+json"};
      if (news) {
        if (!newsAdmin.hasChanges()) { status(output,["Geen wijzigingen."],true); return; }
        await newsAdmin.save(headers);
        status(output,["Aankondigingen opgeslagen. GitHub Pages publiceert de wijzigingen.",...tokenNotes()],true);
        return;
      }
      if (indexLinks) {
        await indexLinksAdmin.save(headers);
        status(output,["Links opgeslagen op GitHub. GitHub Pages publiceert de wijzigingen op 208Tools.",...tokenNotes()],true);
        return;
      }
      if (carousel) {
        await carouselAdmin.save(headers);
        status(output,["Carrousel opgeslagen op GitHub. De TV neemt dit over na publicatie.",...tokenNotes()],true);
        return;
      }
      const pendingErrors = validate();
      if (pendingErrors.length) { status(output,pendingErrors); return; }
      const saved=structuredClone(snapshot());
      const submittedDrafts=state.verkopers.filter(person=>sellerDrafts.has(person));
      const items=archivedDrafts();
      const removals=pendingDeletes.slice();
      if (items.length || removals.length) {
        const keep=corrections().filter(row=>!items.includes(row));
        if (keep.length) saved.resultaatCorrecties=keep;
        else delete saved.resultaatCorrecties;
        await publishArchive(headers,saved,items,removals);
        pendingDeletes.splice(0,removals.length);
        if (keep.length) state.resultaatCorrecties=keep;
        else delete state.resultaatCorrecties;
      } else {
        const file=await readCurrentConfig(headers);
        if (parseConfig(file)!==published) throw new Error("De configuratie is intussen gewijzigd. Download je versie en herlaad Admin.");
        checkResponse(await writeConfig(headers,file,saved,"Update Diestroyers configuration from Admin"));
      }
      const sent=JSON.stringify(saved);
      published=sent;
      publishedCorrections=JSON.parse(sent).resultaatCorrecties || [];
      submittedDrafts.forEach(person=>sellerDrafts.delete(person));
      for(const person of state.verkopers) sellerOriginal.set(person,structuredClone(person));
      renderRecords("verkopers");
      if (["targets","resultaten"].includes($("adminSection").value)) renderTargets();
      if ($("adminSection").value==="archief") renderArchive();
      status(output,[removals.length?"Verkoper en individuele historiek definitief verwijderd. GitHub Pages verwerkt de publicatie.":items.length?"Opgeslagen in het maandarchief. De website en TV lezen dit na de publicatie van GitHub Pages."
        : "Opgeslagen op GitHub. De wijziging wordt zichtbaar nadat GitHub Pages de configuratie heeft gepubliceerd.",...tokenNotes()],true);
    } catch (error) {
      status(output,[error.message || "Opslaan op GitHub is mislukt."]);
    } finally {
      $("targetEditor").inert=false;
      $("targetCopy").inert=false;
      if (carousel) carouselAdmin.lock(false);
      if (indexLinks) indexLinksAdmin.lock(false); if (news) newsAdmin.lock(false);
      buttons.forEach(button=>{button.disabled=false;});
    }
  }
  function download() {
    if (pendingDeletes.length) {
      status($("saveStatus"),["Publiceer eerst de definitieve verwijdering vanuit Admin."]);
      return;
    }
    if (archivedDrafts().length) {
      status($("saveStatus"),["Sla de archiefcorrecties op en download de maand daarna via Archief."]);
      return;
    }
    const errors = validate();
    if (errors.length) { status($("saveStatus"),errors); return; }
    const link = document.createElement("a");
    const data=snapshot();
    link.href=URL.createObjectURL(new Blob([serialize(data)],{type:"text/javascript;charset=utf-8"}));
    link.download="config-data.js";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }

  function awaitingExcel(period) {
    return publishedCorrections.some(row=>row.periode===period && Object.entries(row.waarden || {}).some(([key,value])=>
      resultEdits.imported({id:row.id,type:row.type,name:row.naam},period,key)!==value));
  }

  function renderArchive() {
    const container=$("archiveMonths");
    if (!archiveReady) {
      container.innerHTML='<p class="admin-warning">Het archief kon niet worden ingelezen. Vernieuw Admin.</p>';
      return;
    }
    const label=new Intl.DateTimeFormat("nl-BE",{month:"long",year:"numeric",timeZone:"UTC"});
    const current=archive.currentMonth();
    const periods=[...new Set([...archive.periods(),...Object.keys(storedArchive.maanden)])].sort().reverse();
    const publishedTo=window.DIESTROYERS_IMPORT_STATUS?.winkelTot;
    container.innerHTML=(publishedTo?`<p class="score-muted">Laatste gepubliceerde winkelstand t.e.m. ${escape(publishedTo)}.</p>`:"")+
      (periods.length?'<div class="admin-records">'+periods.map(period=>{
        const item=storedArchive.maanden[period];
        const name=label.format(new Date(period+"-01T00:00:00Z"));
        const waiting=awaitingExcel(period);
        const descriptor=item?`Afgesloten · ${item.resultaten.length} resultaatrijen · ${item.wijzigingen.length} correcties`
          : period>=current?"Lopende maand · via Dagstart":waiting?"Wacht op oudere Excel-correctie":"Wacht op afsluiting via Dagstart";
        const recent=item?.wijzigingen.slice(-10).reverse()||[];
        const history=recent.length?`<div class="admin-editor"><strong>Laatste correcties</strong><ul>${recent.map(change=>{
          const member=item.resultaten.find(row=>change.type==="Winkel"
            ? norm(row.EntiteitType)==="winkel"
            : String(row.PersoneelsNr||row.personeelsNr)===change.id);
          const previous=change.van===null?"leeg":formatNumber.format(change.van);
          return `<li>${escape((member?.Naam||change.id)+" · "+change.kpiVeld+" · "+previous+" → "+formatNumber.format(change.naar)+" · "+change.op.slice(0,10))}</li>`;
        }).join("")}</ul></div>`:"";
        return `<details class="admin-record"><summary>${escape(name)} <small>${escape(descriptor)}</small></summary>
          <div class="admin-editor admin-actions">
          <a class="score-button" href="home.html#resultaten?periode=${period}">Bekijk resultaten</a>
          ${item?`<button type="button" class="score-button primary" data-edit-month="${period}">Bewerk resultaten</button>
            <button type="button" class="score-button" data-download-month="${period}">Download JSON</button>
            <small class="score-muted">Afgesloten op ${escape(item.afgeslotenOp.slice(0,10))}.</small>`:""}
          </div>${history}</details>`;
      }).join("")+"</div>":'<p class="score-empty">Er zijn nog geen resultaten.</p>');
    for (const button of container.querySelectorAll("[data-edit-month]")) button.onclick=()=>{
      $("adminSection").value="resultaten";
      $("editorPeriod").value=button.dataset.editMonth;
      yearView=false;
      $("targetMode").value="winkel";
      $("editorFilter").value="all";
      showSection();
    };
    for (const button of container.querySelectorAll("[data-download-month]")) button.onclick=()=>{
      const period=button.dataset.downloadMonth;
      const link=document.createElement("a");
      link.href=URL.createObjectURL(new Blob([JSON.stringify(storedArchive.maanden[period],null,2)+"\n"],{type:"application/json"}));
      link.download="Diestroyers-"+period+".json";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    };
  }

  function renderQuality() {
    const per=$("qualityPeriod").value, scope=$("qualityScope").value;
    const published=window.DIESTROYERS_IMPORT_STATUS || {};
    const districtPeriod=(window.DIESTROYERS_DISTRICT || []).map(row=>row.Periode).sort().at(-1);
    const closed=per<resultEdits.closedMonth();
    const sources=[
      ["Omzetgegevens t.e.m.",published.omzetTot],
      ["Winkelgegevens t.e.m.",published.winkelTot],
      ["Resultatencontrole uitgevoerd",published.checkedAt,published.valid===false?"Controle meldde een probleem":null],
      ["Regionale resultaten · periode",districtPeriod],
      ["NPS-export opgebouwd",window.DIESTROYERS_NPS?.generatedAt],
      ["Akte Van Vertrouwen-export opgebouwd",window.DIESTROYERS_AVV?.generatedAt],
      ["Portfolio-export opgebouwd",window.DIESTROYERS_PORTFOLIO_STATUS?.generatedAt,
        window.DIESTROYERS_PORTFOLIO_STATUS?.available===false?"Portfolio niet beschikbaar":null]
    ];
    const shortDate=new Intl.DateTimeFormat("nl-BE",{day:"numeric",month:"short",timeZone:"UTC"});
    const shortMonth=new Intl.DateTimeFormat("nl-BE",{month:"short",year:"numeric",timeZone:"UTC"});
    $("qualitySources").innerHTML='<h3>Gepubliceerde bronstanden</h3><dl class="score-source-list">'+sources.map(([label,value,note])=>{
      const date=String(value||"");
      const day=date.slice(0,10);
      const monthOnly=periodFormat.test(date);
      const at=new Date((monthOnly?date+"-01":day)+"T00:00:00Z");
      const formatted=isNaN(at)?"Onbekend":(monthOnly?shortMonth:shortDate).format(at);
      return `<div><dt>${escape(label)}${note?`<small class="admin-source-warning">${escape(note)}</small>`:""}</dt>
        <dd>${value?`<time datetime="${escape(date.replace(" ","T"))}" title="${escape(date.replace("T"," "))}">${escape(formatted)}</time>`:formatted}</dd></div>`;
    }).join("")+'</dl>';
    if (!periodFormat.test(per)) {
      $("qualityResults").innerHTML='<p class="score-empty">Kies een geldige maand.</p>';
      return;
    }
    const targetPeople=entities(scope).filter(entity=>entity.id && entity.name);
    const targetIds=new Set(targetPeople.map(entity=>entity.id));
    const resultsAvailable=scope!=="district" || per===districtPeriod;
    const people=(resultsAvailable?editorEntities(scope,true):targetPeople).filter(entity=>
      targetIds.has(entity.id) || resultEdits.lookup(corrections(),entity,per) || (closed && resultEdits.kpis.some(kpi=>kpi.fields.some(field=>
        resultEdits.imported(entity,per,field.key)!==null))));
    const missingTargets=[], missingResults=[], knownStates=[], statuses=[];
    for (const entity of people) {
      for (const kpi of resultEdits.kpis) {
        const checks=cellData(entity,kpi,per,true);
        if (targetIds.has(entity.id) && checks.missingTarget) missingTargets.push({entity,kpi,mode:"targets",label:"Geen target"});
        if (!resultsAvailable) continue;
        const absent=checks.missingFields;
        if (absent.length) missingResults.push({entity,kpi,mode:"resultaten",
          label:absent.map(field=>field.label).join(", "),field:absent[0].key});
        if (checks.noChances || checks.noSurveys || checks.measuredZero) knownStates.push({entity,kpi,mode:"resultaten",
          label:[checks.noChances?"Geen geregistreerde kansen":null,checks.noSurveys?"Geen enquêtes":null,
            checks.measuredZero?"Gemeten nul":null].filter(Boolean).join(" · ")});
        const saved=resultEdits.lookup(publishedCorrections,entity,per);
        for (const field of checks.fields.filter(field=>field.overridden)) {
          const progress=saved?.waarden?.[field.key]===field.value?fieldOrigin(field,true):"Nog op te slaan in Admin";
          statuses.push({entity,kpi,mode:"resultaten",label:field.label+" · "+progress,field:field.key});
        }
      }
    }
    const groups=[
      {key:"targets",label:"Ontbrekende targets",items:missingTargets},
      {key:"resultaten",label:"Ontbrekende resultaten",items:resultsAvailable?missingResults:null},
      {key:"status",label:"Nul of geen kansen",items:resultsAvailable?knownStates:null},
      {key:"correcties",label:isArchived(per)?"Correcties in het archief":"Correcties in Excel",items:statuses}
    ];
    if (!groups.some(group=>group.key===qualityGroup && group.items)) {
      qualityGroup=(groups.find(group=>group.items?.length) || groups[0]).key;
    }
    const qualityList=({key,label,items})=>`<section class="score-quality-panel" id="quality-${key}" data-quality-panel="${key}"${key!==qualityGroup?" hidden":""}>
      <h3>${escape(label)}</h3>
      ${items?.length?'<ul class="score-list">'+items.map(({entity,kpi,mode,label,field})=>
        `<li><button type="button" class="score-row name-only" data-quality-mode="${mode}" data-quality-id="${escape(entity.id)}"
          data-quality-kpi="${escape(kpi.id)}" data-quality-key="${escape(field||"")}"><span class="score-name">
          <span>${escape(entity.name+" · "+kpi.label)}<small class="score-meta">${escape(label)}</small></span></span></button></li>`).join("")+'</ul>':
        '<p class="score-empty">Geen meldingen.</p>'}</section>`;
    $("qualityResults").innerHTML=`<div class="score-quality-list">
      <div class="score-quality-counts" role="group" aria-label="Datakwaliteit filteren">${groups.map(({key,label,items})=>
        `<button type="button" data-quality-group="${key}" aria-controls="quality-${key}" aria-pressed="${key===qualityGroup}"${items?"":" disabled"}>
          <strong>${items?.length??"—"}</strong><span>${escape(label)}</span></button>`).join("")}</div>
      ${resultsAvailable?"":'<p class="score-muted">Districtsresultaten zijn beschikbaar voor de laatst gepubliceerde maand.</p>'}
      ${groups.map(qualityList).join("")}</div>`;
  }

  function openQualityItem(event) {
    const group=event.target.closest("[data-quality-group]");
    if (group && !group.disabled) {
      qualityGroup=group.dataset.qualityGroup;
      for (const control of $("qualityResults").querySelectorAll("[data-quality-group]")) {
        control.setAttribute("aria-pressed",String(control===group));
      }
      for (const panel of $("qualityResults").querySelectorAll("[data-quality-panel]")) {
        panel.hidden=panel.dataset.qualityPanel!==qualityGroup;
      }
      return;
    }
    const item=event.target.closest("[data-quality-mode]");
    if (!item) return;
    const {qualityMode,qualityId,qualityKpi,qualityKey}=item.dataset;
    const scope=$("qualityScope").value;
    $("adminSection").value=qualityMode;
    $("targetMode").value=scope;
    $("editorPeriod").value=$("qualityPeriod").value;
    yearView=false;
    $("editorFilter").value="all";
    $("editorLayout").value="entity";
    chosenEntities.set(scope,qualityId);
    showSection();
    const row=$("targetEditor").querySelector(`[data-admin-kpi="${CSS.escape(qualityKpi)}"]`);
    const field=qualityKey?row?.querySelector(`[data-key="${CSS.escape(qualityKey)}"]`):row?.querySelector("input");
    if (field) {
      field.scrollIntoView({block:"center"});
      field.focus({preventScroll:true});
    }
  }

  function showSection() {
    const current = $("adminSection").value;
    const editor=current==="targets" || current==="resultaten";
    const carousel=current==="carousel";
    const indexLinks=current==="index-links";
    const ownPublish=indexLinks || current==="meldingbeheer" || current==="newsticker";
    for (const panel of document.querySelectorAll(".admin-section")) panel.hidden=panel.id!==(editor?"targets":current);
    $("saveConfig").hidden=editor || ownPublish || ["datakwaliteit","archief"].includes(current);
    $("saveConfig").textContent=carousel?"Carrousel opslaan":"Wijzigingen opslaan";
    $("downloadConfig").hidden=$("validateConfig").hidden=carousel || ownPublish;
    $("adminPublishHint").hidden=ownPublish;
    $("adminPublishHint").textContent=carousel
      ? "Opslaan publiceert de bestanden en de afspeellijst samen op GitHub. Je hebt een GitHub-token met schrijfrechten nodig."
      : "Opslaan publiceert de configuratie op GitHub. Daarvoor heb je een GitHub-token met schrijfrechten nodig.";
    if (editor) { updateShop(); renderTargets(); }
    if (current==="datakwaliteit") renderQuality();
    if (current==="archief") renderArchive();
    if (carousel && !$("adminApp").inert) carouselAdmin.show();
    if (indexLinks && !$("adminApp").inert) indexLinksAdmin.show(); if (current==="newsticker" && !$("adminApp").inert) newsAdmin.show();
    if (current==="tv-incentives") { updateShop(); showIncentives(); }
    if (current==="validatie") validate();
  }
  function init() {
    state.shop ??= {shopNr:"208",naam:"Diest"};
    for (const key of ["district","verkopers","targets","tvIncentives"]) if (!Array.isArray(state[key])) state[key]=[];
    if (!Array.isArray(state.carouselDisabled)) delete state.carouselDisabled;
    $("shopNr").value=state.shop.shopNr || "";
    $("shopName").value=state.shop.naam || "";
    $("adminShop").textContent=[state.shop.naam,state.shop.shopNr].filter(Boolean).join(" · ");
    $("shopNr").onchange=updateShop;
    $("shopName").onchange=updateShop;
    $("adminSection").onchange=showSection;
    $("addSeller").onclick=()=>{
      const person={Naam:"",PersoneelsNr:"",ShopNr:state.shop.shopNr,Avatar:"",Actief:"Ja",ImportAlias:""};
      sellerDrafts.add(person);
      state.verkopers.push(person);
      renderRecords("verkopers",state.verkopers.length-1);
    };
    $("addDistrict").onclick=()=>{
      state.district.push({ShopNr:"",Winkel:"",Regio:"Regio",Actief:"Ja"});
      renderRecords("district",state.district.length-1);
    };
    carouselAdmin=window.createCarouselAdmin({escape,readToken,checkResponse,base64});
    indexLinksAdmin=window.createIndexLinksAdmin({checkResponse,base64}); newsAdmin=window.createNewsAdmin({checkResponse,base64});
    $("addTvIncentive").onclick=addIncentive;
    const date=new Date();
    const latest=(window.DIESTROYERS_RESULTATEN || [])
      .filter(row=>norm(row.EntiteitType || row.entiteitType)==="winkel" && periodFormat.test(row.Periode))
      .map(row=>row.Periode).sort().at(-1);
    $("editorPeriod").value=latest || period(date.getFullYear(),date.getMonth());
    $("qualityPeriod").value=$("editorPeriod").value;
    $("qualityPeriod").onchange=$("qualityScope").onchange=renderQuality;
    $("qualityResults").onclick=openQualityItem;
    for (const key of ["editorPeriod","editorYear","targetMode","editorLayout","editorFilter"]) $(key).onchange=renderTargets;
    $("editorYearToggle").onclick=toggleYearView;
    $("targetEntity").onchange=()=>{
      chosenEntities.set($("targetMode").value,$("targetEntity").value);
      renderTargets();
    };
    $("targetKpi").onchange=()=>{
      chosenKpi=$("targetKpi").value;
      renderTargets();
    };
    $("editorPrev").onclick=()=>stepPeriod(-1);
    $("editorNext").onclick=()=>stepPeriod(1);
    $("saveData").onclick=save;
    $("copyPreviousYear").onclick=()=>copyTargets(true);
    $("copyJanuaryTargets").onclick=()=>copyTargets(false);
    $("saveConfig").onclick=save;
    $("indexLinksPublish").onclick=save; $("newsPublish").onclick=save;
    $("forgetGithubToken").onclick=()=>{
      const cleared=forgetToken();
      status($("saveStatus"),[cleared?"GitHub-token gewist op dit toestel.":"De browser kon de opgeslagen token niet volledig wissen."],cleared);
    };
    $("downloadConfig").onclick=download;
    $("validateConfig").onclick=()=>{ $("adminSection").value="validatie"; showSection(); };
    renderRecords("verkopers");
    renderRecords("district");
    bindDecember();
    const section=new URLSearchParams(location.search).get("sectie");
    if (["archief","carousel","index-links","meldingbeheer","newsticker"].includes(section)) $("adminSection").value=section;
    showSection();
    showEntry();
  }
  document.addEventListener("DOMContentLoaded",init,{once:true});
})();
