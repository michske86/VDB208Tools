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
  const quarters = [0,3,6,9].map(start=>months.slice(start,start+3)).filter(group=>group.length);
  const quarterOf = month => Math.floor((Number(month.slice(5))-1)/3);
  const minimumAwardMonths = Math.ceil(months.length/2);
  const open = cutoff===activeMonth;
  const rangeLabel = "Januari t.e.m. "+data.monthLabel(cutoff);
  const markedMonth = month => data.monthLabel(month)+(month===activeMonth?" · lopende maand":"");
  const teams = [
    {title:"Omzet & volume",ids:["omzet","life","accessoires","monster","s"]},
    {title:"Kwaliteiten",ids:["insurance","abonnementen","dsp","spg","srp","link","buyway","leaders"]},
    {title:"Klantbeleving",ids:["nps"]}
  ];
  const chartKeys = ["omzet","life","dsp","nps"].filter(key=>months.some(month=>data.month(store,key,month).value!==null));
  const badgeFiles = new Set(["bert","foeke","freek","jonathan","myron","rodrick"]);
  const sellers = [...(window.DIESTROYERS_VERKOPERS||[]),...(data.config.verkopers||[])];
  const badges = new Map(sellers.map(row=>[
    String(row.PersoneelsNr||row.personeelsNr||""),
    String(row.Avatar||row.avatar||"").toLowerCase().replace(/\.png$/,"")
  ]).filter(([,name])=>badgeFiles.has(name)));

  function winners(def) {
    const usesSample = def.type==="ratio" || def.id==="nps";
    const candidates = data.sellers.map(person=>({person,result:data.annual(person,def.id,cutoff)}))
      .filter(({result})=>result.value!==null && result.value>0 && (!usesSample || sample(result,def)>=review.minimumChances*3))
      .sort((a,b)=>b.result.value-a.result.value);
    const middle = Math.ceil(months.length/2);
    const broad = candidates.filter(({person})=>{
      const measured=months.filter(month=>{
        const row=data.month(person,def.id,month);
        return row.value!==null && (!usesSample || sample(row,def)>0);
      });
      return measured.length>=minimumAwardMonths && measured.some(month=>month<=months[middle-1]) &&
        (months.length<4 || measured.some(month=>month>=months[middle]));
    });
    const pool = broad.length ? broad : candidates;
    return {leaders:pool.filter(item=>item.result.value===pool[0]?.result.value),short:!broad.length};
  }
  function awardCard(key) {
    const def = data.byId[key];
    const award = winners(def);
    const {leaders} = award;
    if (!leaders.length) return null;
    const score = leaders[0].result.value;
    const names = leaders.map(item=>item.person.name).join(" & ");
    const evidence = leaders.map(({person,result})=>{
      const volume = sample(result,def);
      const detail = [volume>0?`${count(volume)} ${sampleUnit(def)}`:null,`${result.coverage}/${result.total} maanden met resultaat`].filter(Boolean).join(" · ");
      return leaders.length>1 ? person.name+" · "+detail : detail;
    });
    const first = leaders[0].person;
    const href = "home.html#resultaten?"+new URLSearchParams({verkoper:first.id,kpi:key,periode:cutoff,termijn:"jaar"});
    return {short:award.short,markup:`<article class="yr-award"><div class="yr-award-badges" aria-hidden="true">${leaders.map(({person})=>{
        const name=badges.get(person.id);
        return name?`<img src="assets/jaarreview/${name}.webp" width="300" height="300" alt="" loading="lazy">`
          : `<span>${esc(person.name.slice(0,1))}</span>`;
      }).join("")}</div>
      <span class="yr-award-label">${esc(def.label)}</span><strong>${esc(names)}</strong>
      <span class="yr-award-number">${esc(format(score,def))}</span>
      ${award.short?'<span class="yr-award-short">Sterk in een kortere meetperiode</span>':""}
      ${evidence.map(line=>`<p>${esc(line)}</p>`).join("")}
      ${leaders.length===1?`<a href="${esc(href)}">Bekijk resultaat <span aria-hidden="true">↗</span></a>`:""}</article>`};
  }
  function quarterCard(periods,index) {
    const displayMonth = month => shortMonth.format(new Date(month+"-01T00:00:00Z")).replace(/\.$/,"");
    const lines = [["omzet","Omzet"],["life","Life"]].map(([key,label])=>{
      const readings=periods.map(month=>data.month(store,key,month).value).filter(value=>value!==null);
      const total=readings.length?readings.reduce((sum,value)=>sum+value,0):null;
      return `<div><dt>${label}</dt><dd>${esc(format(total,data.byId[key]))}
        ${readings.length<periods.length?`<small>${readings.length}/${periods.length} maanden met cijfers</small>`:""}</dd></div>`;
    });
    const surveys = periods.map(month=>data.nps.store?.month?.[month]).filter(row=>
      row?.cards>0 && Number.isFinite(row.promoters) && Number.isFinite(row.detractors));
    const cards = surveys.reduce((sum,row)=>sum+row.cards,0);
    if (cards) {
      const nps = surveys.reduce((sum,row)=>sum+row.promoters-row.detractors,0)/cards*100;
      lines.push(`<div><dt>NPS</dt><dd>${count(nps)}<small>${count(cards)} enquêtes</small></dd></div>`);
    }
    const range = periods.length>1 ? displayMonth(periods[0])+"–"+displayMonth(periods.at(-1)) : displayMonth(periods[0]);
    return `<article><h4>K${index+1} <span>${esc(range)}${periods.includes(activeMonth)?" · lopend":""}</span></h4>
      <dl>${lines.join("")}</dl></article>`;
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
    const source = (data.nps.comments || []).map(row=>({...row,comment:String(row.comment||"").replace(/\s+/g," ").trim()}))
      .filter(row=>row.period?.startsWith(year) && row.period<=cutoff && row.type==="Promotor" && row.score>=9 &&
        row.comment.length>=26 && row.comment.length<=300 && praise.test(row.comment) && !concerns.test(row.comment) && !contact.test(row.comment))
      .sort((a,b)=>b.score-a.score || String(a.dateIso).localeCompare(String(b.dateIso)));
    const seen = new Set();
    const options = source.filter(row=>{
      const key=row.comment.toLocaleLowerCase("nl-BE");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const groups=quarters.map((_,index)=>options.filter(row=>quarterOf(row.period)===index));
    const selected=[];
    const representedMonths=new Set(), representedSellers=new Set();
    while (selected.length<8 && groups.some(group=>group.length)) {
      for (const group of groups) {
        if (!group.length || selected.length>=8) continue;
        group.sort((a,b)=>Number(representedMonths.has(a.period))-Number(representedMonths.has(b.period))
          || Number(representedSellers.has(a.sellerName))-Number(representedSellers.has(b.sellerName)));
        const row=group.shift();
        selected.push(row);
        representedMonths.add(row.period);
        representedSellers.add(row.sellerName);
      }
    }
    return selected.sort((a,b)=>String(a.dateIso).localeCompare(String(b.dateIso)));
  }

  const quotes = positiveComments();
  let quoteIndex=0;
  let chartKey=chartKeys[0];
  const totalCards = [["omzet","Omzet"],["life","Life"],["nps","Winkel-NPS"]].filter(([key])=>annual[key].value!==null);
  const survey = data.nps.store?.ytd?.[cutoff];
  const tape = [`${store.name} ${store.id}`,annual.life.value>0?`${count(annual.life.value)} Life`:null,
    survey?.promoters>0?`${count(survey.promoters)} promotoren`:null,`A Year In Review ${year}`].filter(Boolean);
  const recordCards = achievements();
  const feedbackHref = "home.html#nps?"+new URLSearchParams({termijn:"jaar",periode:cutoff,onderdeel:"nps",reactietype:"promoters",reacties:"1"});
  const date = window.DIESTROYERS_IMPORT_STATUS?.omzetTot;
  const peildatum = date?.startsWith(cutoff) ? `Omzetbron t.e.m. ${new Intl.DateTimeFormat("nl-BE",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(date.slice(0,10)+"T00:00:00Z"))}` : "";
  document.title = `Diestroyers: A Year In Review · ${year}`;
  root.innerHTML = `
    <section class="yr-hero" aria-labelledby="yr-title">
      <div class="yr-wrap yr-hero-layout">
        <div class="yr-hero-copy">
          <p class="yr-overline">Shop ${esc(store.id)} <span></span> ${esc(store.name)} <span></span> ${esc(year)}</p>
          <h1 id="yr-title" aria-label="Diestroyers: A Year In Review"><span>Diestroyers<span aria-hidden="true">:</span></span><strong>A YEAR<br>IN REVIEW<span aria-hidden="true">.</span></strong></h1>
          <p class="yr-period">${esc(rangeLabel)}${open?" · lopende maand inbegrepen":""}</p>
          <div class="yr-hero-actions"><a class="yr-button" href="#team">Ontdek het jaar <span aria-hidden="true">↓</span></a>
            ${years.length>1?`<label class="yr-year"><span>Editie</span><select id="yr-edition">${years.map(item=>`<option${item===year?" selected":""}>${item}</option>`).join("")}</select></label>`:""}
            <button type="button" class="yr-motion" id="yr-motion" aria-pressed="false">Beweging</button></div>
        </div>
        <div class="yr-hero-art" aria-hidden="true">
          <span class="yr-year-mark">${esc(year)}</span>
          <div class="yr-stadium-light"></div>
          <img class="yr-crew-logo" src="assets/jaarreview/diestroyers-logo.webp" width="700" height="700" alt="" fetchpriority="high">
          <span class="yr-stamp">TEAM<br><strong>${esc(store.name)}</strong></span>
          ${Array.from({length:14},(_,i)=>`<i class="yr-spark" style="--x:${(i*37+8)%96}%;--y:${(i*27+3)%94}%;--delay:${(i%7)*-.4}s;--r:${i*31}deg"></i>`).join("")}
        </div>
      </div>
    </section>
    <div class="yr-tape" aria-hidden="true"><div>${[0,1].map(()=>`<span>${[...tape,...tape].map(text=>`<b>${esc(text)} <i>✦</i></b>`).join("")}</span>`).join("")}</div></div>
    <section class="yr-team" id="team" aria-labelledby="yr-team-title">
      <div class="yr-wrap">
        <h2 id="yr-team-title">Het jaar <em>in cijfers.</em></h2>
        ${totalCards.length?`<div class="yr-totals yr-reveal">${totalCards.map(([key,label])=>`<article>
          <h3>${label}</h3><strong>${esc(format(annual[key].value,data.byId[key]))}</strong>
          <p>${key==="nps" && annual[key].count!=null?`${count(annual[key].count)} enquêtes`:
            `${annual[key].coverage} van ${annual[key].total} maanden met cijfers`}</p></article>`).join("")}</div>`:""}
        <section class="yr-quarters yr-reveal" aria-labelledby="yr-quarter-title">
          <h3 id="yr-quarter-title">Van de aftrap tot nu</h3>
          <div class="yr-quarter-grid">${quarters.map(quarterCard).join("")}</div>
        </section>
        ${chartKeys.length?`<section class="yr-chart-panel" aria-labelledby="yr-chart-title">
          <div class="yr-chart-head"><h3 id="yr-chart-title">Maand voor maand</h3>
            <div class="yr-controls" role="group" aria-label="KPI in de maandgrafiek">${chartKeys.map(key=>
              `<button type="button" data-kpi="${key}" aria-pressed="${key===chartKey}">${esc(data.byId[key].label)}</button>`).join("")}</div></div>
          <div id="yr-chart"></div>
        </section>`:""}
      </div>
    </section>
    ${recordCards.length?`<section class="yr-records" id="momenten" aria-labelledby="yr-records-title">
      <div class="yr-wrap"><h2 id="yr-records-title">Momenten die <em>blijven hangen.</em></h2>
        <div class="yr-record-grid yr-reveal">${recordCards.map(item=>`<article><span aria-hidden="true">✦</span><h3>${esc(item.title)}</h3>
          <strong>${esc(item.value)}</strong><p>${esc(item.description)}</p></article>`).join("")}</div>
      </div>
    </section>`:""}
    <section class="yr-leaders" id="toppers" aria-labelledby="yr-leaders-title">
      <div class="yr-wrap"><h2 id="yr-leaders-title">De <em>uitblinkers.</em></h2>
        <p class="yr-intro">De hoogste jaarstanden per KPI met cijfers uit verschillende delen van het jaar.</p>
        <div class="yr-controls" role="group" aria-label="Groep uitblinkers">${teams.map((team,index)=>`<button type="button" data-team="${index}"
          aria-controls="yr-awards" aria-pressed="${index===1}">${team.title}</button>`).join("")}</div>
        <div class="yr-awards" id="yr-awards"></div>
        <div class="yr-awards-controls" id="yr-awards-controls" role="group" aria-label="Blader door de uitblinkers" hidden>
          <button type="button" data-award-step="-1" aria-label="Vorige uitblinker">←</button><span id="yr-award-position" aria-live="polite"></span>
          <button type="button" data-award-step="1" aria-label="Volgende uitblinker">→</button>
        </div>
        <p class="yr-method">Een jaaruitblinker heeft cijfers voor minstens ${minimumAwardMonths} van de ${months.length} maanden${months.length>=4?", verspreid over de eerste en tweede helft van de getoonde periode":""}.
          Voor ratio’s en NPS zijn minstens ${review.minimumChances*3} kansen of enquêtes nodig. Bij een kleinere dekking staat de kortere meetperiode op het kaartje.</p>
      </div>
    </section>
    <section class="yr-customers" id="klantstemmen" aria-labelledby="yr-customers-title">
      <div class="yr-wrap yr-customers-layout">
        <div><h2 id="yr-customers-title">In hun <em>eigen woorden.</em></h2>
          ${survey?.promoters>0?`<p class="yr-intro"><strong>${count(survey.promoters)}</strong> van ${count(survey.cards)} enquêtes gaven ons 9 of 10 op 10.</p>`:""}
          ${quotes.length?'<p class="yr-intro">Complimenten uit de verschillende kwartalen, op volgorde van het jaar.</p>':""}
          <a class="yr-text-link" href="${esc(feedbackHref)}">Lees alle promotorreacties <span aria-hidden="true">↗</span></a></div>
        <div class="yr-quotes yr-reveal">${quotes.length?`<div class="yr-controls yr-quote-quarters" role="group" aria-label="Kwartaal van de klantreacties">
          ${quarters.map((_,index)=>quotes.some(row=>quarterOf(row.period)===index)?`<button type="button" data-quote-quarter="${index}"
            aria-label="Klantreacties uit kwartaal ${index+1}" aria-pressed="false">K${index+1}</button>`:"").join("")}</div>
          <div id="yr-quote" aria-live="polite"></div>
          ${quotes.length>1?`<div class="yr-quote-controls"><button type="button" data-quote="-1" aria-label="Vorige reactie">←</button>
          <span id="yr-quote-position"></span><button type="button" data-quote="1" aria-label="Volgende reactie">→</button></div>`:""}`:
            "<p>Voor deze periode zijn er geen korte promotorreacties in de selectie.</p>"}</div>
      </div>
    </section>
    <footer class="yr-end"><div class="yr-wrap yr-reveal"><span aria-hidden="true">✦</span><h2>Bedankt, team <em>${esc(store.name)}.</em></h2>
      <div class="yr-end-actions"><button class="yr-button" type="button" id="yr-applause">Geef het team applaus <span aria-hidden="true">✦</span></button>
      <a class="yr-button secondary" href="home.html">Terug naar het Scoreblad <span aria-hidden="true">↗</span></a></div>
      <p id="yr-applause-status" role="status"></p>
      <p>Gebaseerd op de gepubliceerde resultaten en enquêtes van ${esc(rangeLabel.toLowerCase())}.${peildatum?" "+esc(peildatum)+".":""}</p>
    </div><div class="yr-confetti" aria-hidden="true"></div></footer>`;

  function drawChart() {
    const def = data.byId[chartKey];
    const values = months.map(month=>data.month(store,chartKey,month));
    const measured = values.filter(row=>row.value!==null);
    const high = Math.max(1,...measured.map(row=>row.value));
    const low = Math.min(0,...measured.map(row=>row.value));
    const baseline = 100*(0-low)/(high-low);
    const history = document.getElementById("yr-chart");
    history.innerHTML = `<div class="yr-chart-overview"><div class="yr-chart-reading" aria-live="polite"></div>
      <button type="button" data-chart-year aria-pressed="true">Jaarstand</button></div>
      <div class="yr-bars" role="group" aria-label="Kies een maand voor ${esc(def.label)}" style="--months:${months.length};--base:${baseline}%">
        ${values.map((result,index)=>{
          const height = result.value===null ? 0 : Math.abs(result.value)/(high-low)*100;
          const label = shortMonth.format(new Date(months[index]+"-01T00:00:00Z")).slice(0,3);
          return `<button type="button" data-month="${index}" aria-pressed="false" class="${result.value===null?"missing":result.value<0?"negative":""}"
            style="--bar:${height}%" aria-label="${esc(markedMonth(months[index])+": "+(result.value===null?"cijfers ontbreken":format(result.value,def)))}">
            <span class="yr-bar-area"><span></span></span><span class="yr-month-label">${esc(label)}</span></button>`;
        }).join("")}</div>`;
    showMonth(-1);
  }
  function showMonth(index) {
    const month = months[index];
    const def = data.byId[chartKey];
    const result = month ? data.month(store,chartKey,month) : annual[chartKey];
    const volume = sample(result,def);
    root.querySelector(".yr-chart-reading").innerHTML = `<span>${esc(month ? markedMonth(month) : rangeLabel)}</span>
      <strong>${esc(result.value===null?"Cijfers ontbreken":format(result.value,def))}</strong>
      ${volume!==null?`<span>${count(volume)} ${sampleUnit(def)}</span>`:""}`;
    for (const button of root.querySelectorAll("[data-month]")) button.setAttribute("aria-pressed",String(Number(button.dataset.month)===index));
    root.querySelector("[data-chart-year]").setAttribute("aria-pressed",String(!month));
  }
  function showTeam(index) {
    const team = teams[index];
    const deck = document.getElementById("yr-awards");
    deck.innerHTML = team.ids.map(awardCard).filter(Boolean).sort((a,b)=>Number(a.short)-Number(b.short)).map(card=>card.markup).join("") ||
      '<p class="yr-method">Voor deze editie zijn er geen uitblinkers binnen deze meetbasis.</p>';
    deck.scrollLeft = 0;
    const multiple = deck.querySelectorAll(".yr-award").length>1;
    deck.classList.toggle("yr-swipe",multiple);
    document.getElementById("yr-awards-controls").hidden = !multiple;
    syncAwards();
    for (const button of root.querySelectorAll("[data-team]")) button.setAttribute("aria-pressed",String(Number(button.dataset.team)===index));
  }
  function awardIndex(deck,cards) {
    let selected=0;
    for (let i=1;i<cards.length;i++) {
      if (Math.abs(cards[i].offsetLeft-deck.scrollLeft)<Math.abs(cards[selected].offsetLeft-deck.scrollLeft)) selected=i;
    }
    return selected;
  }
  function syncAwards() {
    const deck = document.getElementById("yr-awards");
    const cards = deck.querySelectorAll(".yr-award");
    if (cards.length<2) return;
    const index = awardIndex(deck,cards);
    const label = document.getElementById("yr-award-position");
    const position = `${index+1} / ${cards.length}`;
    if (label.textContent!==position) label.textContent=position;
    root.querySelector('[data-award-step="-1"]').disabled=index===0;
    root.querySelector('[data-award-step="1"]').disabled=index===cards.length-1;
  }
  function showQuote() {
    const row = quotes[quoteIndex];
    document.getElementById("yr-quote").innerHTML = `<div class="yr-quote-card"><span class="yr-quote-score">${esc(row.score)}/10 · Promotor</span>
      <figure><blockquote>“${esc(row.comment)}”</blockquote><figcaption>${esc(data.monthLabel(row.period))}
      ${row.sellerName?` · over ${esc(row.sellerName)}`:""}</figcaption></figure></div>`;
    const position = document.getElementById("yr-quote-position");
    if (position) position.textContent = `${quoteIndex+1} / ${quotes.length}`;
    for (const control of root.querySelectorAll("[data-quote-quarter]")) {
      control.setAttribute("aria-pressed",String(Number(control.dataset.quoteQuarter)===quarterOf(row.period)));
    }
  }
  if (chartKey) drawChart();
  showTeam(1);
  document.getElementById("yr-awards").addEventListener("scroll",syncAwards,{passive:true});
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
    if (button.hasAttribute("data-chart-year")) showMonth(-1);
    if (button.dataset.team!==undefined) showTeam(Number(button.dataset.team));
    if (button.dataset.awardStep) {
      const deck = document.getElementById("yr-awards");
      const cards = deck.querySelectorAll(".yr-award");
      const index = awardIndex(deck,cards)+Number(button.dataset.awardStep);
      if (cards[index]) deck.scrollTo({left:cards[index].offsetLeft,behavior:document.body.classList.contains("yr-still")?"auto":"smooth"});
    }
    if (button.dataset.quote) {
      quoteIndex=(quoteIndex+Number(button.dataset.quote)+quotes.length)%quotes.length;
      showQuote();
    }
    if (button.dataset.quoteQuarter!==undefined) {
      const index=quotes.findIndex(row=>quarterOf(row.period)===Number(button.dataset.quoteQuarter));
      if (index!==-1) { quoteIndex=index; showQuote(); }
    }
  });
  document.getElementById("yr-edition")?.addEventListener("change",event=>{
    location.href="jaarreview.html?"+new URLSearchParams({jaar:event.target.value});
  });
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const motion = document.getElementById("yr-motion");
  let manuallyPaused = false;
  function updateMotion() {
    const enabled = !reduce.matches && !manuallyPaused;
    document.body.classList.toggle("yr-still",!enabled);
    motion.setAttribute("aria-pressed",String(enabled));
    motion.disabled = reduce.matches;
    motion.title = reduce.matches ? "Beweging beperkt volgens je toestelinstellingen" : "";
    if (!enabled) root.querySelector(".yr-confetti").replaceChildren();
  }
  motion.addEventListener("click",()=>{manuallyPaused=!manuallyPaused;updateMotion();});
  reduce.addEventListener("change",updateMotion);
  updateMotion();
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries=>{
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("yr-in-view");
        observer.unobserve(entry.target);
      }
    },{threshold:.17});
    for (const element of root.querySelectorAll(".yr-reveal")) observer.observe(element);
  }
  let applauseTimer;
  document.getElementById("yr-applause").addEventListener("click",()=>{
    document.getElementById("yr-applause-status").textContent = "Applaus voor heel team "+store.name+"!";
    if (document.body.classList.contains("yr-still")) return;
    const layer = root.querySelector(".yr-confetti");
    layer.innerHTML = Array.from({length:26},(_,index)=>{
      const direction=index/26*2*Math.PI;
      const distance=120+(index*37%220);
      return `<i style="--tx:${Math.round(Math.cos(direction)*distance)}px;--ty:${Math.round(Math.sin(direction)*distance)-80}px;--spin:${(index*31)%480+100}deg"></i>`;
    }).join("");
    clearTimeout(applauseTimer);
    applauseTimer=setTimeout(()=>{layer.replaceChildren();},1000);
  });
  const progress = document.querySelector(".yr-scroll-progress");
  const nav = [...document.querySelectorAll(".yr-top nav a")].filter(link=>{
    const exists = Boolean(document.querySelector(link.hash));
    link.hidden = !exists;
    return exists;
  });
  const updateProgress = ()=>{
    const distance=document.documentElement.scrollHeight-window.innerHeight;
    progress.style.transform=`scaleX(${distance>0?Math.min(1,Math.max(0,scrollY/distance)):0})`;
    const current = nav.findLast(link=>document.querySelector(link.hash).getBoundingClientRect().top<110) || nav[0];
    for (const link of nav) {
      if (link===current) link.setAttribute("aria-current","location");
      else link.removeAttribute("aria-current");
    }
  };
  window.addEventListener("scroll",updateProgress,{passive:true});
  window.addEventListener("resize",()=>{updateProgress();syncAwards();});
  updateProgress();
},{once:true});
