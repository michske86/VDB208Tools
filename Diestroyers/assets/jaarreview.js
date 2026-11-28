/* Jaarreview op basis van dezelfde gepubliceerde resultaten als het Scoreblad. */
window.addEventListener("DOMContentLoaded",() => {
  "use strict";
  const data = window.ScorebladData;
  const review = window.ScorebladReview;
  const root = document.querySelector("#jaarreview");
  const esc = value => String(value ?? "").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
  const number = new Intl.NumberFormat("nl-BE",{maximumFractionDigits:1});
  const shortMonth = new Intl.DateTimeFormat("nl-BE",{month:"short",timeZone:"UTC"});
  const currency = new Intl.NumberFormat("nl-BE",{style:"currency",currency:"EUR",maximumFractionDigits:0});
  const count = value => number.format(value);
  const format = (value,def) => value===null ? "—" : ["bedrag","accessoires"].includes(def.type) ? currency.format(value) : data.format(value,def);
  const sample = (row,def) => def.type==="ratio" ? row.chances : def.id==="nps" ? row.count : null;
  const sampleUnit = def => def.id==="nps" ? "enquêtes" : "kansen";
  const activeMonth = review.activeMonth();
  const available = data.periods.filter(period=>period<=activeMonth);
  const years = [...new Set(available.map(period=>period.slice(0,4)))].reverse();
  const requested = new URLSearchParams(location.search).get("jaar");
  const year = years.includes(requested) ? requested : years[0];
  const cutoff = available.findLast(period=>period.startsWith(year));
  if (!cutoff) {
    root.innerHTML = '<section class="yr-empty"><h1>Diestroyers: A Year In Review</h1><p>De jaarreview verschijnt zodra er resultaten zijn gepubliceerd.</p><a href="home.html">Naar het Scoreblad</a></section>';
    return;
  }
  const months = Array.from({length:Number(cutoff.slice(5))},(_,index)=>year+"-"+String(index+1).padStart(2,"0"));
  const store = data.store;
  const annual = Object.fromEntries(data.kpis.map(def=>[def.id,data.annual(store,def.id,cutoff)]));
  const open = cutoff===activeMonth;
  const rangeLabel = "Januari t.e.m. "+data.monthLabel(cutoff);
  const markedMonth = month => data.monthLabel(month)+(month===activeMonth?" · lopende maand":"");
  const teams = [
    {title:"Omzet & volume",ids:["omzet","life","accessoires","monster","s"]},
    {title:"Kwaliteiten",ids:["insurance","abonnementen","dsp","spg","srp","link","buyway","leaders"]},
    {title:"Klantbeleving",ids:["nps"]}
  ];
  const chartKeys = ["omzet","life","dsp","nps"].filter(key=>months.some(month=>data.month(store,key,month).value!==null));

  function winners(def) {
    const usesSample = def.type==="ratio" || def.id==="nps";
    const candidates = data.sellers.map(person=>({person,result:data.annual(person,def.id,cutoff)}))
      .filter(({result})=>result.value!==null && result.value>0 && (!usesSample || sample(result,def)>=review.minimumChances*3))
      .sort((a,b)=>b.result.value-a.result.value);
    return candidates.filter(item=>item.result.value===candidates[0]?.result.value);
  }
  function awardCard(key) {
    const def = data.byId[key];
    const leaders = winners(def);
    if (!leaders.length) return "";
    const score = leaders[0].result.value;
    const names = leaders.map(item=>item.person.name).join(" & ");
    const evidence = leaders.map(({person,result})=>{
      const volume = sample(result,def);
      const detail = [volume>0?`${count(volume)} ${sampleUnit(def)}`:null,`${result.coverage}/${result.total} maanden met resultaat`].filter(Boolean).join(" · ");
      return leaders.length>1 ? person.name+" · "+detail : detail;
    });
    const first = leaders[0].person;
    const href = "home.html#resultaten?"+new URLSearchParams({verkoper:first.id,kpi:key,periode:cutoff,termijn:"jaar"});
    return `<article class="yr-award"><span class="yr-award-label">${esc(def.label)}</span>
      <strong>${esc(names)}</strong><span class="yr-award-number">${esc(format(score,def))}</span>
      ${evidence.map(line=>`<p>${esc(line)}</p>`).join("")}
      ${leaders.length===1?`<a href="${esc(href)}">Bekijk resultaat <span aria-hidden="true">↗</span></a>`:""}</article>`;
  }
  function achievements() {
    const cards = [];
    for (const [key,title] of [["omzet","Sterkste omzetmaand"],["life","Meeste Life in één maand"],["nps","Hoogste winkel-NPS"]]) {
      const def = data.byId[key];
      const results = months.map(month=>({month,result:data.month(store,key,month)}))
        .filter(({result})=>result.value>0 && (key!=="nps" || result.count>=review.minimumChances*2))
        .sort((a,b)=>b.result.value-a.result.value);
      if (!results.length) continue;
      const best=results[0].result;
      const dates=results.filter(item=>item.result.value===best.value).map(item=>markedMonth(item.month)).join(" · ");
      cards.push({title,value:format(best.value,def),description:dates+(key==="nps"?" · minstens 20 enquêtes per maand":"")});
    }
    const streaks = data.sellers.flatMap(person=>data.kpis.filter(def=>def.type==="ratio" || def.id==="life")
      .map(def=>{
        let run=0, longest=0, through=null;
        for (const month of months.filter(month=>month<activeMonth)) {
          const row = data.month(person,def.id,month);
          const hit = row.target>0 && row.value!==null && row.value>=row.target &&
            (def.type!=="ratio" || row.chances>=review.minimumChances);
          run=hit?run+1:0;
          if (run>longest) { longest=run; through=month; }
        }
        return {person,def,longest,through};
      })).filter(row=>row.longest>=3).sort((a,b)=>b.longest-a.longest);
    if (streaks.length) {
      const {person,def,longest,through}=streaks[0];
      const equals=streaks.filter(row=>row.longest===longest);
      const description=equals.length===1 ? `${person.name} · ${def.label} · t.e.m. ${data.monthLabel(through)}`
        : equals.map(row=>`${row.person.name} · ${row.def.label}`).join(" • ");
      cards.push({title:"Langste reeks op target",value:`${longest} maanden`,description});
    }
    return cards;
  }
  function positiveComments() {
    const praise = /\b(?:vriendelijk\w*|behulpzaam\w*|goeie|goede|prima|top|uitstekend\w*|perfect\w*|super\w*|tevreden|bedankt|fantastisch\w*|vlot\w*|professioneel\w*|duidelijk\w*|geduldig\w*)\b/iu;
    const concerns = /\b(?:ontevreden|onvriendelijk\w*|slecht\w*|helaas|jammer|teleurgesteld|klacht\w*|nooit meer|geen uitleg)\b/iu;
    const contact = /\S+@\S+|(?:\+32|0032)\s*[\d\s./-]{8,}|\b0[1-9](?:[ .\/-]?\d){7,8}\b/;
    const recent = (data.nps.comments || []).map(row=>({...row,comment:String(row.comment||"").replace(/\s+/g," ").trim()}))
      .filter(row=>row.period?.startsWith(year) && row.period<=cutoff && row.type==="Promotor" && row.score>=9 &&
        row.comment.length>=26 && row.comment.length<=300 && praise.test(row.comment) && !concerns.test(row.comment) && !contact.test(row.comment))
      .sort((a,b)=>String(b.dateIso).localeCompare(String(a.dateIso)));
    const seen = new Set();
    const options = recent.filter(row=>{
      const key=row.comment.toLocaleLowerCase("nl-BE");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const selected=[];
    const represented=new Set();
    for (const row of options) {
      const seller=row.sellerName||"winkel";
      if (!represented.has(seller)) { selected.push(row); represented.add(seller); }
    }
    return [...selected,...options.filter(row=>!selected.includes(row))].slice(0,8);
  }

  const quotes = positiveComments();
  let quoteIndex=0;
  let chartKey=chartKeys[0];
  const totalCards = [["omzet","Omzet"],["life","Life"],["nps","Winkel-NPS"]].filter(([key])=>annual[key].value!==null);
  const survey = data.nps.store?.ytd?.[cutoff];
  const recordCards = achievements();
  const feedbackHref = "home.html#nps?"+new URLSearchParams({termijn:"jaar",periode:cutoff,onderdeel:"nps",reactietype:"promoters",reacties:"1"});
  const date = window.DIESTROYERS_IMPORT_STATUS?.omzetTot;
  const peildatum = date?.startsWith(cutoff) ? `Omzetbron t.e.m. ${new Intl.DateTimeFormat("nl-BE",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(date.slice(0,10)+"T00:00:00Z"))}` : "";
  document.title = `Diestroyers: A Year In Review · ${year}`;
  root.innerHTML = `
    <section class="yr-hero" aria-labelledby="yr-title">
      <div class="yr-wrap yr-hero-layout">
        <div class="yr-hero-copy">
          <p class="yr-overline">${esc(store.name)} <span></span> ${esc(year)}</p>
          <h1 id="yr-title" aria-label="Diestroyers: A Year In Review"><span>Diestroyers<span aria-hidden="true">:</span></span><strong>A YEAR<br>IN REVIEW<span aria-hidden="true">.</span></strong></h1>
          <p class="yr-period">${esc(rangeLabel)}${open?" · lopende maand inbegrepen":""}</p>
          <div class="yr-hero-actions"><a class="yr-button" href="#team">Ontdek het jaar <span aria-hidden="true">↓</span></a>
            ${years.length>1?`<label class="yr-year"><span>Editie</span><select id="yr-edition">${years.map(item=>`<option${item===year?" selected":""}>${item}</option>`).join("")}</select></label>`:""}</div>
        </div>
        <div class="yr-hero-art" aria-hidden="true">
          <div class="yr-orbit one"></div><div class="yr-orbit two"></div><div class="yr-orbit three"></div>
          <div class="yr-disc"><div class="yr-disc-lines"></div><span>${esc(year.slice(0,2))}<br>${esc(year.slice(2))}</span></div>
          <div class="yr-star first">✦</div><div class="yr-star second">✦</div><div class="yr-star third">✧</div>
        </div>
      </div>
    </section>
    <section class="yr-team" id="team" aria-labelledby="yr-team-title">
      <div class="yr-wrap">
        <h2 id="yr-team-title">Het jaar <em>in cijfers.</em></h2>
        ${totalCards.length?`<div class="yr-totals">${totalCards.map(([key,label])=>`<article>
          <h3>${label}</h3><strong>${esc(format(annual[key].value,data.byId[key]))}</strong>
          <p>${key==="nps" && annual[key].count!=null?`${count(annual[key].count)} enquêtes`:
            `${annual[key].coverage} van ${annual[key].total} maanden met cijfers`}</p></article>`).join("")}</div>`:""}
        ${chartKeys.length?`<section class="yr-chart-panel" aria-labelledby="yr-chart-title">
          <div class="yr-chart-head"><h3 id="yr-chart-title">Maand voor maand</h3>
            <div class="yr-controls" role="group" aria-label="KPI in de maandgrafiek">${chartKeys.map(key=>
              `<button type="button" data-kpi="${key}" aria-pressed="${key===chartKey}">${esc(data.byId[key].label)}</button>`).join("")}</div></div>
          <div id="yr-chart"></div>
        </section>`:""}
      </div>
    </section>
    ${recordCards.length?`<section class="yr-records" aria-labelledby="yr-records-title">
      <div class="yr-wrap"><h2 id="yr-records-title">Momenten die <em>blijven hangen.</em></h2>
        <div class="yr-record-grid">${recordCards.map(item=>`<article><span aria-hidden="true">✦</span><h3>${esc(item.title)}</h3>
          <strong>${esc(item.value)}</strong><p>${esc(item.description)}</p></article>`).join("")}</div>
      </div>
    </section>`:""}
    <section class="yr-leaders" id="toppers" aria-labelledby="yr-leaders-title">
      <div class="yr-wrap"><h2 id="yr-leaders-title">De <em>uitblinkers.</em></h2>
        <p class="yr-intro">De hoogste gemeten jaarstand per KPI, met het aantal maanden en de meetbasis erbij.</p>
        <div class="yr-controls" role="group" aria-label="Groep uitblinkers">${teams.map((team,index)=>`<button type="button" data-team="${index}"
          aria-controls="yr-awards" aria-pressed="${index===1}">${team.title}</button>`).join("")}</div>
        <div class="yr-awards" id="yr-awards"></div>
        <p class="yr-method">Voor ratio’s en NPS tellen minimaal ${review.minimumChances*3} geregistreerde kansen of enquêtes. De kaartjes vermelden hoeveel maanden meetellen.</p>
      </div>
    </section>
    <section class="yr-customers" id="klantstemmen" aria-labelledby="yr-customers-title">
      <div class="yr-wrap yr-customers-layout">
        <div><h2 id="yr-customers-title">In hun <em>eigen woorden.</em></h2>
          ${survey?.promoters>0?`<p class="yr-intro"><strong>${count(survey.promoters)}</strong> van ${count(survey.cards)} enquêtes gaven ons 9 of 10 op 10.</p>`:""}
          <a class="yr-text-link" href="${esc(feedbackHref)}">Lees alle promotorreacties <span aria-hidden="true">↗</span></a></div>
        <div class="yr-quotes">${quotes.length?`<div id="yr-quote" aria-live="polite"></div>
          ${quotes.length>1?`<div class="yr-quote-controls"><button type="button" data-quote="-1" aria-label="Vorige reactie">←</button>
          <span id="yr-quote-position"></span><button type="button" data-quote="1" aria-label="Volgende reactie">→</button></div>`:""}`:
            "<p>Voor deze periode zijn er geen korte promotorreacties in de selectie.</p>"}</div>
      </div>
    </section>
    <footer class="yr-end"><div class="yr-wrap"><span aria-hidden="true">✦</span><h2>Bedankt, team <em>${esc(store.name)}.</em></h2>
      <a class="yr-button" href="home.html">Terug naar het Scoreblad <span aria-hidden="true">↗</span></a>
      <p>Gebaseerd op de gepubliceerde resultaten en enquêtes van ${esc(rangeLabel.toLowerCase())}.${peildatum?" "+esc(peildatum)+".":""}</p>
    </div></footer>`;

  function drawChart() {
    const def = data.byId[chartKey];
    const values = months.map(month=>data.month(store,chartKey,month));
    const measured = values.filter(row=>row.value!==null);
    const high = Math.max(1,...measured.map(row=>row.value));
    const low = Math.min(0,...measured.map(row=>row.value));
    const baseline = 100*(0-low)/(high-low);
    const history = document.getElementById("yr-chart");
    const initial = values.findLastIndex(result=>result.value!==null);
    history.innerHTML = `<div class="yr-chart-reading" aria-live="polite"></div>
      <div class="yr-bars" role="group" aria-label="Kies een maand voor ${esc(def.label)}" style="--months:${months.length};--base:${baseline}%">
        ${values.map((result,index)=>{
          const height = result.value===null ? 0 : Math.abs(result.value)/(high-low)*100;
          const label = shortMonth.format(new Date(months[index]+"-01T00:00:00Z")).slice(0,3);
          return `<button type="button" data-month="${index}" aria-pressed="false" class="${result.value===null?"missing":result.value<0?"negative":""}"
            style="--bar:${height}%" aria-label="${esc(markedMonth(months[index])+": "+(result.value===null?"cijfers ontbreken":format(result.value,def)))}">
            <span class="yr-bar-area"><span></span></span><span class="yr-month-label">${esc(label)}</span></button>`;
        }).join("")}</div>`;
    showMonth(initial);
  }
  function showMonth(index) {
    const month = months[index];
    if (!month) return;
    const def = data.byId[chartKey];
    const result = data.month(store,chartKey,month);
    const volume = sample(result,def);
    root.querySelector(".yr-chart-reading").innerHTML = `<span>${esc(markedMonth(month))}</span>
      <strong>${esc(result.value===null?"Cijfers ontbreken":format(result.value,def))}</strong>
      ${volume!==null?`<span>${count(volume)} ${sampleUnit(def)}</span>`:""}`;
    for (const button of root.querySelectorAll("[data-month]")) button.setAttribute("aria-pressed",String(Number(button.dataset.month)===index));
  }
  function showTeam(index) {
    const team = teams[index];
    document.getElementById("yr-awards").innerHTML = team.ids.map(awardCard).join("") ||
      '<p class="yr-method">Voor deze editie zijn er geen uitblinkers binnen deze meetbasis.</p>';
    for (const button of root.querySelectorAll("[data-team]")) button.setAttribute("aria-pressed",String(Number(button.dataset.team)===index));
  }
  function showQuote() {
    const row = quotes[quoteIndex];
    document.getElementById("yr-quote").innerHTML = `<span class="yr-quote-score">${esc(row.score)}/10 · Promotor</span>
      <figure><blockquote>“${esc(row.comment)}”</blockquote><figcaption>${esc(data.monthLabel(row.period))}
      ${row.sellerName?` · over ${esc(row.sellerName)}`:""}</figcaption></figure>`;
    const position = document.getElementById("yr-quote-position");
    if (position) position.textContent = `${quoteIndex+1} / ${quotes.length}`;
  }
  if (chartKey) drawChart();
  showTeam(1);
  if (quotes.length) showQuote();

  root.addEventListener("click",event=>{
    const button=event.target.closest("button");
    if (!button) return;
    if (button.dataset.kpi && button.dataset.kpi!==chartKey) {
      chartKey=button.dataset.kpi;
      for (const control of root.querySelectorAll("[data-kpi]")) control.setAttribute("aria-pressed",String(control===button));
      drawChart();
    }
    if (button.dataset.month!==undefined) showMonth(Number(button.dataset.month));
    if (button.dataset.team!==undefined) showTeam(Number(button.dataset.team));
    if (button.dataset.quote) {
      quoteIndex=(quoteIndex+Number(button.dataset.quote)+quotes.length)%quotes.length;
      showQuote();
    }
  });
  document.getElementById("yr-edition")?.addEventListener("change",event=>{
    location.href="jaarreview.html?"+new URLSearchParams({jaar:event.target.value});
  });
  const progress = document.querySelector(".yr-scroll-progress");
  const updateProgress = ()=>{
    const distance=document.documentElement.scrollHeight-window.innerHeight;
    progress.style.transform=`scaleX(${distance>0?Math.min(1,Math.max(0,scrollY/distance)):0})`;
  };
  window.addEventListener("scroll",updateProgress,{passive:true});
  window.addEventListener("resize",updateProgress);
  updateProgress();
},{once:true});
