/* Spelerstunnel: one A4 for each selected seller/period. */
(() => {
  "use strict";
  const data = window.ScorebladData;
  const review = window.ScorebladReview;
  const customer = window.ScorebladKlantbeleving;
  const $ = id => document.getElementById(id);
  const escape = value => String(value ?? "").replace(/[&<>"']/g,char => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[char]);
  const monthFormat = new Intl.DateTimeFormat("nl-BE",{month:"long",timeZone:"UTC"});
  const dateFormat = new Intl.DateTimeFormat("nl-BE",{dateStyle:"medium",timeZone:"UTC"});
  const euro = new Intl.NumberFormat("nl-BE",{style:"currency",currency:"EUR",maximumFractionDigits:0});
  const integer = new Intl.NumberFormat("nl-BE",{maximumFractionDigits:0});
  const percentage = new Intl.NumberFormat("nl-BE",{minimumFractionDigits:1,maximumFractionDigits:1});
  const monthOf = period => monthFormat.format(new Date(period + "-01T00:00:00Z"));
  const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
  const shortMonths = ["Jan","Feb","Mrt","Apr","Mei","Jun","Jul","Aug","Sep","Okt","Nov","Dec"];
  const calendar = year => shortMonths.map((_,index)=> year + "-" + String(index+1).padStart(2,"0"));
  const finite = value => Number.isFinite(value);
  const saleDefs = data.kpis.filter(def=>def.id!=="nps");
  const customerDefs = customer.measurements.map(([key,label,warning,target])=>({
    id:key,label,warning,target,type:"percentage",customer:true
  }));
  const groups = [
    {label:"Verkoop en services",defs:saleDefs},
    {label:"Klantbeleving",defs:[data.byId.nps,...customerDefs]}
  ];
  const statusLabels = {
    good:"Op target",near:"Dichtbij",bad:"Onder target",small:"Kleine steekproef",
    unscored:"Geen target",empty:"Geen cijfers"
  };
  const avatarRows = data.config.verkopers || window.DIESTROYERS_VERKOPERS || [];
  const genericAvatar = "assets/GenericProfile.png";
  const assetUrl = file => "assets/" + encodeURIComponent(file);
  let pages = [];
  let exporting = false;

  function format(def,value) {
    if (!finite(value)) return "—";
    if (def.type==="bedrag") return euro.format(value);
    if (def.type==="stuks") return integer.format(value) + " st.";
    if (["ratio","percentage","accessoires"].includes(def.type)) return percentage.format(value) + "%";
    return integer.format(value);
  }

  function npsYear(person,period,result) {
    const profile = data.npsProfile(person);
    if (profile?.ytd?.[period]) return result;
    const measured = Object.entries(profile?.month || {})
      .filter(([month,entry])=>month.startsWith(period.slice(0,4)+"-") && month<=period && entry.cards>0
        && finite(entry.promoters) && finite(entry.detractors));
    const count = measured.reduce((total,[,entry])=>total+entry.cards,0);
    const balance = measured.reduce((total,[,entry])=>total+entry.promoters-entry.detractors,0);
    return count>0 ? {...result,value:balance/count*100,count} : {...result,value:null,count:null};
  }

  function accessoryRatio(person,period,result,annual) {
    const rows = annual ? calendar(period.slice(0,4)).filter(month=>month<=period)
      .map(month=>data.month(person,"accessoires",month)).filter(row=>finite(row.value)) : [result];
    const comparable = rows.length && rows.every(row=>finite(row.revenue) && row.revenue>=0);
    const revenue = comparable ? rows.reduce((total,row)=>total+row.revenue,0) : 0;
    return {...result,value:finite(result.value)&&revenue>0?result.value/revenue*100:null,
      target:annual ? finite(result.target)&&revenue>0?result.target/revenue*100:null : result.targetRate};
  }

  function reading(person,def,period,annual=false) {
    if (def.customer) {
      const sample = customer.snapshot(person,def.id,period,annual?"ytd":"month");
      return {value:sample?.value??null,target:def.target,volume:sample?.count??null,unit:"antw."};
    }
    let result = (annual?data.annual:data.month)(person,def.id,period);
    if (def.id==="accessoires") result = accessoryRatio(person,period,result,annual);
    if (annual && def.id==="nps") result = npsYear(person,period,result);
    const isNps = def.id==="nps";
    const withVolume = isNps || def.type==="ratio";
    return {...result,volume:withVolume ? (isNps?result.count:result.chances) ?? null : null,unit:isNps?"enq.":"kansen"};
  }

  function tone(def,result) {
    if (!finite(result.value)) return "empty";
    if ((def.customer || def.id==="nps" || def.type==="ratio") &&
        !(result.volume>=review.minimumChances)) return "small";
    if (!(result.target>0)) return "unscored";
    if (def.customer) return result.value>=def.target ? "good" : result.value>=def.warning ? "near" : "bad";
    return ({3:"good",1:"near",0:"bad"})[data.points(result)] || "unscored";
  }

  function color(status) {
    return ["good","near","bad"].includes(status) ? status : "none";
  }

  function rows(columns,draw) {
    return groups.map((group,index)=>
      `<tr class="vr-group${index?" vr-customer":""}"><th colspan="${columns}">${group.label}</th></tr>`+
      group.defs.map(draw).join("")).join("");
  }

  function monthTable(person,period) {
    return `<table class="vr-table" aria-label="Maandresultaten"><thead><tr>
      <th>Parameter</th><th>Resultaat</th><th>Target</th><th>Volume</th><th>Status</th>
      </tr></thead><tbody>${rows(5,def=>{
      const result = reading(person,def,period);
      const status = tone(def,result);
      return `<tr><th scope="row">${escape(def.label)}</th>
        <td class="vr-value">${escape(format(def,result.value))}</td><td>${escape(format(def,result.target))}</td>
        <td class="vr-volume">${result.volume!==null?escape(integer.format(result.volume)+" "+result.unit):"—"}</td>
        <td class="vr-${color(status)}">${statusLabels[status]}</td></tr>`;
    })}</tbody></table>`;
  }

  function yearTable(person,period) {
    const months = calendar(period.slice(0,4));
    const current = review.activeMonth();
    return `<table class="vr-table vr-year-table" aria-label="Jaarstand en targetstatus per maand">
      <colgroup><col class="vr-metric-col"><col class="vr-total-col"><col class="vr-target-col">${months.map(()=>"<col>").join("")}</colgroup>
      <thead><tr><th>Parameter</th><th>YTD</th><th>Target</th>${months.map((month,index)=>
        `<th class="vr-mark">${shortMonths[index]}${month===period&&period===current?"*":""}</th>`).join("")}</tr></thead>
      <tbody>${rows(15,def=>{
      const total = reading(person,def,period,true);
      const monthly = months.map(month=>{
        const status = month<=period ? tone(def,reading(person,def,month)) : "empty";
        const label = escape(monthOf(month) + " · " + statusLabels[status]);
        return status==="empty" ? `<td class="vr-mark vr-empty-month" aria-label="${label}"></td>`
          : `<td class="vr-mark"><span class="vr-dot vr-${color(status)}" role="img" aria-label="${label}"></span></td>`;
      }).join("");
      return `<tr><th scope="row">${escape(def.label)}</th>
        <td class="vr-value vr-${color(tone(def,total))}">${escape(format(def,total.value))}</td>
        <td>${escape(format(def,total.target))}</td>${monthly}</tr>`;
    })}</tbody></table>`;
  }

  function avatar(person) {
    const row = avatarRows.find(entry=>String(entry.PersoneelsNr || entry.personeelsNr || "")===person.id);
    const file = row?.Avatar || row?.avatar;
    return typeof file==="string" && /^[^/\\]+\.(png|webp|jpe?g)$/i.test(file) ? assetUrl(file) : genericAvatar;
  }

  function periodLabel(period,annual) {
    const year = period.slice(0,4);
    const month = monthOf(period);
    const active = review.activeMonth();
    const date = review.importStatus.winkelTot;
    const until = period===active && /^\d{4}-\d{2}-\d{2}$/.test(date||"") && date.startsWith(period)
      ? dateFormat.format(new Date(date + "T00:00:00Z")) : month + " " + year;
    return annual ? "Januari t.e.m. " + until : (period===active && until!==month+" "+year ? "Stand t.e.m. " : "") + until;
  }

  function renderPage({person,period,annual,index,total}) {
    const year = period.slice(0,4);
    const label = periodLabel(period,annual);
    const title = "Jouw " + (annual?year:monthOf(period));
    const yearKey = `<div class="vr-key" aria-label="Legenda">
      <span><i class="vr-dot vr-good"></i> Op target</span><span><i class="vr-dot vr-near"></i> Dichtbij</span>
      <span><i class="vr-dot vr-bad"></i> Onder target</span><span><i class="vr-dot vr-none"></i> Te weinig volume of geen target</span>
      <span><i class="vr-empty-key"></i> Geen cijfers</span></div>`;
    const note = period!==data.avv.latestPeriod || annual && calendar(year).some(month=>month<period)
      ? '<p class="vr-report-note">De vijf metingen van Klantbeleving zijn alleen beschikbaar voor de laatst gepubliceerde maand en de bijbehorende jaarstand.</p>' : "";
    $("rapportVoorbeeld").innerHTML = `<article class="vr-page">
      <header class="vr-brand"><div><img src="assets/jaarreview/diestroyers-logo.webp" alt=""><strong>The Diestroyers</strong></div>
        <address>${escape(person.name)} · ${escape(data.store.name)} ${escape(data.store.id)}
          <small>Verkopersrapport · ${annual?"Jaartussenstand":"Maand"}</small></address></header>
      <section class="vr-hero${annual?" vr-hero-year":""}"><div>
        <p class="vr-eyebrow">Arena · Persoonlijk verkopersrapport</p><h2>${escape(title)}</h2><p>${escape(label)}</p></div>
        <img class="vr-avatar" src="${escape(avatar(person))}" alt="Persoonlijk icoon van ${escape(person.name)}">
      </section>
      <div class="vr-table-title"><h3>${annual?"Jaarstand per parameter":"Maandstand per parameter"}</h3>
        <small>${annual?(period===review.activeMonth()?"* lopende maand":"Groen, geel en rood per maand"):"Resultaat tegenover maandtarget"}</small></div>
      ${annual?yearTable(person,period)+yearKey:monthTable(person,period)}${note}
      <footer class="vr-footer"><span>${escape(label)}</span><strong>${index+1} / ${total}</strong></footer></article>`;
    const page = $("rapportVoorbeeld").firstElementChild;
    const image = page.querySelector(".vr-avatar");
    image.addEventListener("error",()=>{ if (image.getAttribute("src")!==genericAvatar) image.src=genericAvatar; });
    return page;
  }

  const availablePeriods = [...new Set([
    ...data.periods,...(data.nps.periods || Object.keys(data.nps.store?.month || {})),data.avv.latestPeriod
  ].filter(period=>monthPattern.test(period || "")))].sort();
  const years = [...new Set(availablePeriods.map(period=>period.slice(0,4)))].reverse();
  const people = data.sellers.slice().sort((a,b)=>Number(b.active)-Number(a.active) || a.name.localeCompare(b.name,"nl-BE"));
  const selected = id => [...$(id).querySelectorAll("input:checked:not(:disabled)")].map(input=>input.value);
  const labelChoice = (value,label,disabled=false)=>`<label class="vr-choice"><input type="checkbox" value="${escape(value)}"${disabled?" disabled":""}>${escape(label)}</label>`;
  const options = entries => entries.map(([value,label])=>`<option value="${escape(value)}">${escape(label)}</option>`).join("");

  function refreshPeriodControls() {
    const year = $("rapportJaar").value;
    const periods = availablePeriods.filter(period=>period.startsWith(year+"-"));
    $("rapportMaanden").innerHTML = year ? calendar(year).map(period=>labelChoice(period,monthOf(period),!periods.includes(period))).join("") : "";
    $("rapportTot").innerHTML = options(periods.map(period=>[period,data.monthLabel(period)]));
    const latest = periods.at(-1);
    if (latest) {
      $("rapportTot").value = latest;
      $("rapportMaanden").querySelector(`input[value="${latest}"]`).checked = true;
    }
    $("rapportNeemJaar").disabled = !latest;
    $("rapportAlleMaanden").disabled = $("rapportWisMaanden").disabled = !latest;
  }

  function refreshPreview() {
    const ids = new Set(selected("rapportVerkopers"));
    const periods = selected("rapportMaanden");
    const annual = $("rapportNeemJaar").checked ? $("rapportTot").value : "";
    const preview = $("rapportPagina");
    const prior = preview.selectedOptions[0]?.dataset.key;
    const chosen = people.filter(person=>ids.has(person.id)).flatMap(person=>[
      ...periods.map(period=>({person,period,annual:false})),
      ...(annual ? [{person,period:annual,annual:true}] : [])
    ]);
    pages = chosen.map((item,index)=>({...item,index,total:chosen.length,
      key:item.person.id+"|"+(item.annual?"jaar":item.period)}));
    $("rapportTotVeld").hidden = !$("rapportNeemJaar").checked;
    $("rapportDownload").disabled = !pages.length || exporting;
    $("rapportAantal").textContent = pages.length ? pages.length + (pages.length===1?" A4-pagina":" A4-pagina’s") : "";
    $("rapportPaginaVeld").hidden = pages.length<2;
    $("rapportTip").hidden = !pages.length;
    $("rapportLeeg").hidden = Boolean(pages.length);
    preview.innerHTML = pages.map(item=>`<option value="${item.index}" data-key="${escape(item.key)}">
      ${escape(item.person.name)} · ${escape(item.annual ? "Jaar t.e.m. "+monthOf(item.period) : data.monthLabel(item.period))}
      </option>`).join("");
    const priorIndex = pages.findIndex(item=>item.key===prior);
    preview.value = String(Math.max(0,priorIndex));
    if (pages.length) renderPage(pages[Number(preview.value)]);
    else $("rapportVoorbeeld").replaceChildren();
  }

  async function readyImage(image) {
    try { await image.decode(); }
    catch {
      if (image.classList.contains("vr-avatar") && !image.src.endsWith(genericAvatar)) {
        image.src = genericAvatar;
        await image.decode();
      } else throw new Error("Een Diestroyers-afbeelding is niet geladen. Probeer opnieuw.");
    }
  }

  async function download(event) {
    event.preventDefault();
    if (exporting || !pages.length) return;
    const report = pages.slice();
    const preview = Number($("rapportPagina").value || 0);
    const status = $("rapportStatus");
    exporting = true;
    $("rapportDownload").disabled = true;
    $("rapportForm").inert = true;
    $("rapportPagina").disabled = true;
    delete status.dataset.error;
    status.textContent = "PDF wordt voorbereid…";
    try {
      if (!window.jspdf?.jsPDF || typeof window.html2canvas!=="function") {
        throw new Error("PDF-export kon niet laden. Vernieuw de pagina en probeer opnieuw.");
      }
      const pdf = new window.jspdf.jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true});
      await document.fonts.ready;
      for (const [index,item] of report.entries()) {
        status.textContent = `Pagina ${index+1} van ${report.length} · ${item.person.name}`;
        const page = renderPage(item);
        const host = $("rapportVoorbeeld");
        host.scrollLeft = 0;
        await Promise.all([...page.querySelectorAll("img")].map(readyImage));
        const canvas = await window.html2canvas(page,{
          scale:2,width:page.offsetWidth,height:page.offsetHeight,logging:false,
          windowWidth:Math.max(document.documentElement.clientWidth,page.offsetWidth),useCORS:true
        });
        if (index>0) pdf.addPage("a4","portrait");
        pdf.addImage(canvas.toDataURL("image/jpeg",.94),"JPEG",0,0,210,297,undefined,"FAST");
        canvas.width = canvas.height = 0;
      }
      const person = new Set(report.map(item=>item.person.id)).size===1 ? report[0].person.name : "Team";
      const name = person.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"");
      pdf.save("Diestroyers-Verkopersrapport-" + (name||"Verkoper") + "-" + report[0].period.slice(0,4) + ".pdf");
      status.textContent = `PDF-download gestart · ${report.length} ${report.length===1?"pagina":"pagina’s"}.`;
    } catch (error) {
      status.dataset.error = "";
      status.textContent = error.message || "De PDF kon niet worden gemaakt.";
    } finally {
      exporting = false;
      $("rapportForm").inert = false;
      $("rapportPagina").disabled = false;
      $("rapportDownload").disabled = false;
      renderPage(report[preview] || report[0]);
    }
  }

  function setChecks(id,predicate) {
    for (const checkbox of $(id).querySelectorAll("input:not(:disabled)")) checkbox.checked=predicate(checkbox.value);
    refreshPreview();
  }

  window.addEventListener("DOMContentLoaded",()=>{
    $("rapportWinkel").textContent = data.store.name + " · " + data.store.id;
    $("rapportJaar").innerHTML = options(years.map(year=>[year,year]));
    $("rapportVerkopers").innerHTML = people.map(person=>labelChoice(person.id,person.name+(person.active?"":" · Historiek"))).join("");
    $("rapportActieven").onclick = ()=>setChecks("rapportVerkopers",id=>people.some(person=>person.active && person.id===id));
    $("rapportWisVerkopers").onclick = ()=>setChecks("rapportVerkopers",()=>false);
    $("rapportAlleMaanden").onclick = ()=>setChecks("rapportMaanden",()=>true);
    $("rapportWisMaanden").onclick = ()=>setChecks("rapportMaanden",()=>false);
    $("rapportForm").onchange = event=>{
      if (event.target===$("rapportJaar")) refreshPeriodControls();
      $("rapportStatus").textContent = "";
      refreshPreview();
    };
    $("rapportForm").onsubmit = download;
    $("rapportPagina").onchange = event=>renderPage(pages[Number(event.target.value)]);
    refreshPeriodControls();
    refreshPreview();
  },{once:true});
})();
