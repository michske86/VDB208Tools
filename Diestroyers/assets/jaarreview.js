/* Jaarreview op basis van dezelfde gepubliceerde resultaten als het Scoreblad. */
window.addEventListener("DOMContentLoaded",() => {
  "use strict";
  const data = window.ScorebladData;
  const review = window.ScorebladReview;
  const root = document.querySelector("#jaarreview");
  const esc = value => String(value ?? "").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
  const number = new Intl.NumberFormat("nl-BE",{maximumFractionDigits:1});
  const shortMonth = new Intl.DateTimeFormat("nl-BE",{month:"short",timeZone:"UTC"});
  const monthName = new Intl.DateTimeFormat("nl-BE",{month:"long",timeZone:"UTC"});
  const dayName = new Intl.DateTimeFormat("nl-BE",{day:"numeric",month:"long",timeZone:"UTC"});
  const monthDate = month => new Date(month+"-01T00:00:00Z");
  const monthPeriod = months => months.length===1 ? data.monthLabel(months[0])
    : monthName.format(monthDate(months[0]))+"–"+data.monthLabel(months.at(-1));
  const currency = new Intl.NumberFormat("nl-BE",{style:"currency",currency:"EUR",maximumFractionDigits:0});
  const count = value => number.format(value);
  const format = (value,def) => value===null ? "—" : ["bedrag","accessoires"].includes(def.type) ? currency.format(value) : data.format(value,def);
  const sample = (row,def) => def.type==="ratio" ? row.chances : def.id==="nps" ? row.count : null;
  const sampleUnit = def => def.id==="nps" ? "enquêtes" : "kansen";
  const activeMonth = review.activeMonth();
  const available = data.periods.filter(period=>period<=activeMonth);
  const years = [...new Set(available.map(period=>period.slice(0,4)))].reverse();
  const params = new URLSearchParams(location.search);
  const shared = params.get("delen")==="1";
  const publicEdition = document.documentElement.hasAttribute("data-yr-public");
  const homeLink = document.querySelector(".yr-home");
  if (shared) homeLink.remove();
  else homeLink.hidden=false;
  const requested = params.get("jaar");
  const year = publicEdition || years.includes(requested) ? requested : years[0];
  const cutoff = available.findLast(period=>period.startsWith(year));
  if (!cutoff) {
    root.innerHTML = `<section class="yr-empty"><h1>Diestroyers: A Year In Review</h1><p>De jaarreview verschijnt zodra er resultaten zijn gepubliceerd.</p>
      ${shared?"":'<a href="home.html">Naar het Scoreblad</a>'}</section>`;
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
  const teamJoins = new Map([
    ["2026-06",["Michiel"]],
    ["2026-09",["Jonathan","Foeke"]],
    ["2026-10",["Freek","Rodrick"]]
  ]);
  const qualities = ["insurance","abonnementen","dsp","spg","srp","link","buyway","leaders"];
  const customerAwards = new Map([
    ["cards",{label:"Meeste kaartjes",unit:"kaartjes"}],
    ["promoters",{label:"Meeste promotoren",unit:"promotoren"}],
    ["trust",{label:"Akte van Vertrouwen"}],
    ["price",{label:"Laagste Prijs Garantie"}]
  ]);
  const teams = [
    {title:"Omzet & volume",ids:["omzet","accessoires","monster","s"]},
    {title:"Kwaliteiten",ids:["life",...qualities]},
    {title:"Klantbeleving",ids:["nps",...customerAwards.keys()]}
  ];
  const minimumAwardSample = review.minimumChances*3;
  const monthlyMetrics = [
    {key:"omzet",best:"Sterkste omzetmaand",label:"Omzet"},
    {key:"life",best:"Meeste Life in één maand",label:"Life-verkopen"},
    {key:"nps",best:"Hoogste winkel-NPS in één maand",label:"Winkel-NPS"}
  ];
  const timelineMetrics = [
    ...qualities.map(key=>({key,label:data.byId[key].label,best:`Beste afgesloten maand voor ${data.byId[key].label}`})),
    ...monthlyMetrics
  ];
  const big7 = [...new Set(window.Diestroyers.config.big7)].filter(key=>data.byId[key] && !["omzet","nps"].includes(key));
  const readings = new Map([...new Set([...timelineMetrics.map(({key})=>key),...big7])]
    .map(key=>[key,months.map(month=>data.month(store,key,month))]));
  const isRate = def => def.type==="ratio" || def.type==="percentage";
  const chartGroups = [
    {label:"Omzet",keys:["omzet"]},
    {label:"Kwaliteiten · Big 7",keys:big7},
    {label:"Klantbeleving",keys:["nps"]}
  ];
  const chartKeys = chartGroups.flatMap(({keys})=>keys).filter(key=>readings.get(key).some(row=>row.value!==null));
  const highlightSample = review.minimumChances*2;
  const badgeFiles = new Set(["bert","foeke","freek","jonathan","myron","rodrick"]);
  const sellers = [...(window.DIESTROYERS_VERKOPERS||[]),...(data.config.verkopers||[])];
  const badges = new Map(sellers.map(row=>[
    String(row.PersoneelsNr||row.personeelsNr||""),
    String(row.Avatar||row.avatar||"").toLowerCase().replace(/\.png$/,"")
  ]).filter(([,name])=>badgeFiles.has(name)));

  function awardMonths(person,def) {
    return months.filter(month=>{
      const row=data.month(person,def.id,month);
      return row.value!==null && (def.type!=="ratio" || row.chances>0) && (def.id!=="nps" || row.count>0);
    });
  }
  function winners(def) {
    const usesSample = def.type==="ratio" || def.id==="nps";
    const candidates = data.sellers.map(person=>({person,result:data.annual(person,def.id,cutoff)}))
      .filter(({result})=>result.value!==null && result.value>0 && (!usesSample || sample(result,def)>=minimumAwardSample))
      .sort((a,b)=>b.result.value-a.result.value);
    const middle = Math.ceil(months.length/2);
    const broad = candidates.filter(({person})=>{
      const measured=awardMonths(person,def);
      return measured.length>=minimumAwardMonths && measured.some(month=>month<=months[middle-1]) &&
        (months.length<4 || measured.some(month=>month>=months[middle]));
    });
    const pool = broad.length ? broad : candidates;
    return {leaders:pool.filter(item=>item.result.value===pool[0]?.result.value),short:!broad.length};
  }
  function customerAward(key,def) {
    const period=def.unit?months.findLast(month=>data.nps.store?.ytd?.[month]?.cards>0):data.avv?.latestPeriod;
    if (!period || !period.startsWith(year+"-") || period>cutoff) return null;
    const candidates=data.sellers.flatMap(person=>{
      if (def.unit) {
        const profile=data.npsProfile(person);
        const survey=profile?.ytd?.[period];
        const value=survey?.[key];
        if (!Number.isFinite(value) || value<=0) return [];
        return [{person,value}];
      }
      const survey=data.avvProfile(person)?.ytd?.[key];
      if (!Number.isFinite(survey?.value) || !(survey.responses>=minimumAwardSample)) return [];
      const evidence=`${count(survey.responses)} antwoorden`+(period<cutoff?` · t.e.m. ${data.monthLabel(period)}`:"");
      return [{person,value:survey.value,evidence}];
    }).sort((a,b)=>b.value-a.value);
    if (!candidates.length) return null;
    return {
      label:def.label,
      value:def.unit?count(candidates[0].value):`${count(candidates[0].value)}%`,unit:def.unit,
      leaders:candidates.filter(item=>item.value===candidates[0].value),
      href:"home.html#nps?"+new URLSearchParams({weergave:"verkopers",verkoper:candidates[0].person.id,periode:period,termijn:"jaar",onderdeel:def.unit?"nps":key})
    };
  }
  function kpiAward(key) {
    const def=data.byId[key];
    const {leaders,short}=winners(def);
    if (!leaders.length) return null;
    return {
      label:def.label,value:format(leaders[0].result.value,def),short,
      leaders:leaders.map(({person,result})=>{
        const volume=sample(result,def);
        return {person,evidence:volume>0?`${count(volume)} ${sampleUnit(def)}`:""};
      }),
      href:"home.html#resultaten?"+new URLSearchParams({verkoper:leaders[0].person.id,kpi:key,periode:cutoff,termijn:"jaar"})
    };
  }
  function awardCard(key) {
    const def=customerAwards.get(key);
    const award=def?customerAward(key,def):kpiAward(key);
    if (!award) return null;
    const {leaders}=award;
    const names=leaders.map(({person})=>person.name).join(" & ");
    return {short:Boolean(award.short),markup:`<article class="yr-award"><div class="yr-award-badges${leaders.length>1?" yr-award-shared":""}" aria-hidden="true">${leaders.map(({person})=>{
        const name=badges.get(person.id);
        return name?`<img src="assets/jaarreview/${name}.webp" width="300" height="300" alt="" loading="lazy">`
          : `<span>${esc(person.name.slice(0,1))}</span>`;
      }).join("")}</div>
      <div class="yr-award-copy">
        <span class="yr-award-label">${esc(award.label)}</span><strong>${esc(names)}</strong>
        <span class="yr-award-number">${esc(award.value)}${award.unit?` <small>${esc(award.unit)}</small>`:""}</span>
        ${award.short?'<span class="yr-award-short">Sterk in een kortere meetperiode</span>':""}
        ${leaders.filter(({evidence})=>evidence).map(({person,evidence})=>`<p>${esc(leaders.length>1?person.name+" · "+evidence:evidence)}</p>`).join("")}
        ${!shared && leaders.length===1?`<a href="${esc(award.href)}">Bekijk resultaat <span aria-hidden="true">↗</span></a>`:""}
      </div></article>`};
  }
  function quarterNps(periods) {
    const surveys=periods.map(month=>data.nps.store?.month?.[month]).filter(row=>
      row?.cards>0 && Number.isFinite(row.promoters) && Number.isFinite(row.detractors));
    const cards=surveys.reduce((sum,row)=>sum+row.cards,0);
    if (!cards) return null;
    const value=surveys.reduce((sum,row)=>sum+row.promoters-row.detractors,0)/cards*100;
    return {value,cards,coverage:surveys.length};
  }
  function quarterCard(periods,index) {
    const displayMonth = month => shortMonth.format(new Date(month+"-01T00:00:00Z")).replace(/\.$/,"");
    const lines = [["omzet","Omzet"],["life","Life"]].map(([key,label])=>{
      const readings=periods.map(month=>data.month(store,key,month).value).filter(value=>value!==null);
      const total=readings.length?readings.reduce((sum,value)=>sum+value,0):null;
      return `<div><dt>${label}</dt><dd>${esc(format(total,data.byId[key]))}
        ${readings.length<periods.length?`<small>${readings.length}/${periods.length} maanden met cijfers</small>`:""}</dd></div>`;
    });
    const nps=quarterNps(periods);
    if (nps) lines.push(`<div><dt>NPS</dt><dd>${count(nps.value)}<small>${count(nps.cards)} enquêtes</small></dd></div>`);
    const range = periods.length>1 ? displayMonth(periods[0])+"–"+displayMonth(periods.at(-1)) : displayMonth(periods[0]);
    return `<article><h4><b>Q${index+1}</b> <span>${esc(range)}${periods.includes(activeMonth)?" · lopend":""}</span></h4>
      <dl>${lines.join("")}</dl></article>`;
  }
  function openingHighlights() {
    const cards=monthlyMetrics.slice(0,2).flatMap(({key,best})=>{
      const def=data.byId[key];
      const candidates=months.map((month,index)=>({month,value:readings.get(key)[index].value}))
        .filter(item=>item.value>0);
      const closed=candidates.filter(item=>item.month<activeMonth);
      const ranked=(closed.length?closed:candidates).sort((a,b)=>b.value-a.value);
      if (!ranked.length) return [];
      const highest=ranked[0].value;
      const dates=ranked.filter(item=>item.value===highest).map(item=>markedMonth(item.month));
      const description=key==="life" ? "In "+dates.join(" en ")+" verkochten we de meeste Life."
        : "In "+dates.join(" en ")+" draaiden we de hoogste omzet.";
      return [{title:best,value:format(highest,def)+(key==="life"?" stuks":""),description}];
    });
    const nps=quarters.map((periods,index)=>({periods,index,...quarterNps(periods)}))
      .filter(item=>item.cards>=highlightSample);
    const completed=nps.filter(item=>item.periods.length===3 && item.periods.at(-1)<activeMonth && item.coverage===3);
    const best=(completed.length?completed:nps).sort((a,b)=>b.value-a.value)[0];
    if (best) cards.push({
      title:"Hoogste winkel-NPS per kwartaal",value:count(best.value),
      description:`Q${best.index+1} · ${monthPeriod(best.periods)} · ${count(best.cards)} enquêtes${best.periods.includes(activeMonth)?" · lopend":""}`
    });
    return cards;
  }
  function monthDifference(key,rows,index) {
    const previous=rows[index-1]?.value;
    const current=rows[index]?.value;
    if (previous==null || current==null) return null;
    const rate=isRate(data.byId[key]);
    const precision=key==="nps" || rate ? 10 : 1;
    const delta=Math.round((current-previous)*precision)/precision;
    const unit=rate?" procentpunt":key==="life"?" stuks":" punten";
    const amount=key==="omzet"?currency.format(Math.abs(delta)):count(Math.abs(delta))+unit;
    return {delta,amount,month:monthName.format(monthDate(months[index-1]))};
  }
  function recordStory({key,row,label,tied}) {
    if (key==="buyway") {
      const result=`Het team telde ${count(row.count)} BuyWay-stuks.`;
      return result+(tied?" Dat is het gedeelde hoogste maandtotaal van het jaar."
        :" Dat is het hoogste maandtotaal van het jaar.");
    }
    const def=data.byId[key];
    const value=format(row.value,def);
    let story;
    if (def.type==="ratio") story=`Bij ${label} noteerde het team ${count(row.count)} stuks bij ${count(row.chances)} kansen. Dat leverde ${value} op.`;
    else if (key==="nps") story=`Onze klanten lieten van zich horen. Uit ${count(row.count)} enquêtes kwam een NPS van ${value}.`;
    else if (key==="life") story=`${count(row.value)} Life-verkopen op de teller. Dat is wat het team deze maand samen voor elkaar kreeg.`;
    else if (key==="omzet") story=`Het team zette ${value} omzet neer. Een stevige bijdrage aan de jaarstand.`;
    else story=`Op ${label} zette het team deze maand ${value} neer.`;
    return story+(tied
      ?" Dit was één van de maanden met het hoogste resultaat van het jaar voor deze KPI."
      :" Daarmee zetten we voor deze KPI onze beste afgesloten maand van het jaar neer.");
  }
  function qualifiesForTimeline(key,row) {
    if (row.value===null) return false;
    const def=data.byId[key];
    if (key==="nps") return row.count>=highlightSample;
    if (def.type==="percentage") return row.value>0;
    if (def.type==="ratio") return row.value>0 && row.chances>=review.minimumChances && row.count>0;
    return true;
  }
  function perfectScoreMonths() {
    const detailsByMonth=new Map(months.map(month=>[month,[]]));
    for (const row of data.nps.details || []) detailsByMonth.get(row.period)?.push(row);
    return months.map(month=>{
      const rows=detailsByMonth.get(month);
      const cards=data.nps.store?.month?.[month]?.cards;
      const uniqueIds=new Set(rows.map(row=>row.id));
      if (rows.length!==cards || uniqueIds.size!==cards || rows.some(row=>
        !row.id || !Number.isInteger(row.score) || row.score<0 || row.score>10)) return null;
      return rows.filter(row=>row.score===10).sort((a,b)=>String(a.dateIso).localeCompare(String(b.dateIso)));
    });
  }
  function milestonesByMonth(perfectScores) {
    const milestones=new Map(months.map(month=>[month,[]]));
    const add=(index,moment)=>milestones.get(months[index]).push({...moment,kind:"milestone"});
    const volumeThresholds=[50,100,200,250,300,500,750,1000,1500,2000,2500,3000,5000,7500,10000];
    const volumeKeys=["life",...qualities.filter(key=>data.byId[key].type==="ratio")];
    const volumeUnits={life:"Life-verkopen",insurance:"Insurance-polissen",abonnementen:"abonnementen"};
    for (const key of volumeKeys) {
      const monthlyTotals=[];
      let total=0;
      // An ordinal or round milestone needs an unbroken run of published counts from January.
      for (const {count:amount} of readings.get(key)) {
        if (!Number.isFinite(amount) || amount<0) break;
        total+=amount;
        monthlyTotals.push(total);
      }
      const threshold=volumeThresholds.findLast(point=>point<=total);
      if (!threshold) continue;
      const index=monthlyTotals.findIndex(value=>value>=threshold);
      const label=data.byId[key].label;
      const units=volumeUnits[key];
      const value=`${count(threshold)} ${units || "stuks"}`;
      const volume=units?value:`${value} voor ${label}`;
      const month=monthName.format(monthDate(months[index]));
      add(index,{key,title:`Een mijlpaal voor ${label}`,value,
        description:`In ${month} bereikte het team de kaap van ${volume} sinds januari.`});
    }
    let total=0;
    for (const [index,rows] of perfectScores.entries()) {
      if (!rows) break;
      const previous=total;
      total+=rows.length;
      const threshold=Math.floor(total/100)*100;
      if (threshold<=previous) continue;
      const day=String(rows[threshold-previous-1]?.dateIso || "").slice(0,10);
      const date=new Date(day+"T00:00:00Z");
      const exactDate=day.startsWith(months[index]+"-") && Number.isFinite(date.getTime());
      const when=exactDate?"Op "+dayName.format(date):"In "+monthName.format(monthDate(months[index]));
      add(index,{day:exactDate?day:null,title:"Perfecte klantenscores",value:`${count(threshold)} × 10/10`,
        description:`${when} kregen we onze ${count(threshold)}ste 10/10-score van ${year} binnen.`});
    }
    return milestones;
  }
  function unusualDays(perfectScores) {
    const highlights=new Map(months.map(month=>[month,[]]));
    const tensByDay=new Map();
    for (const [index,rows] of perfectScores.entries()) {
      for (const row of rows || []) {
        const day=String(row.dateIso || "").slice(0,10);
        if (day.startsWith(months[index]+"-") && Number.isFinite(Date.parse(day+"T00:00:00Z"))) {
          tensByDay.set(day,(tensByDay.get(day)||0)+1);
        }
      }
    }
    const topDay=[...tensByDay].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0]))[0];
    if (topDay?.[1]>1) {
      const [day,tens]=topDay;
      highlights.get(day.slice(0,7)).push({
        day,kind:"day",title:"De ene 10 na de andere",value:`${count(tens)} × 10/10`,
        description:`Op ${dayName.format(new Date(day+"T00:00:00Z"))} kwamen op één dag ${count(tens)} enquêtes met een 10/10 binnen.`
      });
    }
    const salesDays=window.DIESTROYERS_SALES_DAYS || [];
    for (const month of months) {
      const days=salesDays.filter(row=>row.datum?.startsWith(month+"-") && row.hasData && Number.isFinite(row.omzet) && row.omzet>0 &&
        Number.isFinite(Date.parse(row.datum+"T00:00:00Z"))).sort((a,b)=>b.omzet-a.omzet);
      const [best,runnerUp]=days;
      if (!runnerUp || best.omzet<2*runnerUp.omzet) continue;
      highlights.get(month).push({
        day:best.datum,kind:"day",title:"Een uitzonderlijke omzetdag",value:currency.format(best.omzet),
        description:`Op ${dayName.format(new Date(best.datum+"T00:00:00Z"))} draaiden we ${currency.format(best.omzet)} omzet. Dat was minstens het dubbele van de eerstvolgende gepubliceerde omzetdag in de ranglijst van die maand.`
      });
    }
    return highlights;
  }
  function monthlyHighlights() {
    const perfectScores=perfectScoreMonths();
    const milestones=milestonesByMonth(perfectScores);
    const days=unusualDays(perfectScores);
    const records=new Map(months.map(month=>[month,[]]));
    for (const {key,label,best} of timelineMetrics) {
      const byVolume=key==="buyway";
      const closed=readings.get(key).flatMap((row,index)=>{
        if (months[index]>=activeMonth) return [];
        const valid=byVolume?Number.isFinite(row.count) && row.count>=0:qualifiesForTimeline(key,row);
        return valid?[{row,month:months[index],result:byVolume?row.count:row.value}]:[];
      });
      if (closed.length<2) continue;
      const highest=Math.max(...closed.map(item=>item.result));
      if (highest<=0) continue;
      const winners=closed.filter(item=>item.result===highest);
      for (const {row,month} of byVolume?winners:winners.slice(0,1)) {
        const number=byVolume?count(row.count):format(row.value,data.byId[key]);
        const value=number+(byVolume || key==="life"?" stuks":"");
        records.get(month).push({key,kind:"record",title:best,value,description:recordStory({key,row,label,tied:winners.length>1})});
      }
    }
    return months.flatMap(month=>{
      const moments=[...milestones.get(month),...days.get(month)];
      const people=teamJoins.get(month);
      if (people) {
        const verb=people.length===1?"vervoegde":"vervoegden";
        moments.push({kind:"team",people,title:`${people.join(" en ")} ${verb} het team`});
      }
      for (const record of records.get(month)) {
        const milestone=moments.find(moment=>moment.key===record.key);
        if (milestone) milestone.description+=" "+record.description;
        else moments.push(record);
      }
      const undated=month+"-99";
      moments.sort((a,b)=>(a.day || undated).localeCompare(b.day || undated));
      return moments.length?[{month,moments}]:[];
    });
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
    return quarters.map((_,index)=>{
      const group=options.filter(row=>quarterOf(row.period)===index);
      const selected=[];
      const representedMonths=new Set(), representedSellers=new Set();
      while (selected.length<10 && group.length) {
        group.sort((a,b)=>Number(representedMonths.has(a.period))-Number(representedMonths.has(b.period))
          || Number(representedSellers.has(a.sellerName))-Number(representedSellers.has(b.sellerName)));
        const row=group.shift();
        selected.push(row);
        representedMonths.add(row.period);
        representedSellers.add(row.sellerName);
      }
      return selected.sort((a,b)=>String(a.dateIso).localeCompare(String(b.dateIso)));
    });
  }

  const quoteGroups = positiveComments();
  const firstQuoteQuarter = quoteGroups.findIndex(group=>group.length);
  let chartKey=chartKeys[0], chartMonth=-1;
  const totalCards = [["omzet","Omzet"],["life","Life"],["nps","Winkel-NPS"]].filter(([key])=>annual[key].value!==null);
  const survey = data.nps.store?.ytd?.[cutoff];
  const tape = [`${store.name} ${store.id}`,annual.life.value>0?`${count(annual.life.value)} Life`:null,
    survey?.promoters>0?`${count(survey.promoters)} promotoren`:null,`A Year In Review ${year}`].filter(Boolean);
  const openingCards = openingHighlights();
  const timeline = monthlyHighlights();
  const feedbackHref = "home.html#nps?"+new URLSearchParams({termijn:"jaar",periode:cutoff,onderdeel:"nps",reactietype:"promoters",reacties:"1"});
  const date = window.DIESTROYERS_IMPORT_STATUS?.omzetTot;
  const peildatum = date?.startsWith(cutoff) ? `Omzetbron t.e.m. ${new Intl.DateTimeFormat("nl-BE",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(date.slice(0,10)+"T00:00:00Z"))}` : "";
  document.title = `Diestroyers: A Year In Review · ${year}`;
  root.innerHTML = `
    <section class="yr-hero" aria-labelledby="yr-title">
      <div class="yr-wrap yr-hero-layout">
        <div class="yr-hero-copy">
          <p class="yr-overline">Shop ${esc(store.id)} <span></span> ${esc(store.name)} <span></span> ${esc(year)}</p>
          <h1 id="yr-title" aria-label="Diestroyers: A Year In Review"><span>Diestroyers<span aria-hidden="true">:</span></span><strong>A YEAR<br><span class="yr-hero-accent">IN REVIEW<span aria-hidden="true">.</span></span></strong></h1>
          <p class="yr-period">${esc(rangeLabel)}${open?" · lopende maand inbegrepen":""}</p>
          <div class="yr-hero-actions"><a class="yr-button" href="${openingCards.length?"#jaarhoogtepunten":"#team"}">Ontdek het jaar <span aria-hidden="true">↓</span></a>
            ${!publicEdition && years.length>1?`<label class="yr-year"><span>Editie</span><select id="yr-edition">${years.map(item=>`<option${item===year?" selected":""}>${item}</option>`).join("")}</select></label>`:""}</div>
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
    ${openingCards.length?`<section class="yr-opening" id="jaarhoogtepunten" aria-labelledby="yr-opening-title">
      <div class="yr-wrap">
        <h2 id="yr-opening-title">Het jaar in <em>hoogtepunten.</em></h2>
        <div class="yr-opening-grid">${openingCards.map(item=>`<article><h3>${esc(item.title)}</h3>
          <strong>${esc(item.value)}</strong><p>${esc(item.description)}</p></article>`).join("")}</div>
      </div>
    </section>`:""}
    <section class="yr-team" id="team" aria-labelledby="yr-team-title">
      <div class="yr-wrap">
        <h2 id="yr-team-title">Het jaar <em>in cijfers.</em></h2>
        ${totalCards.length?`<div class="yr-totals yr-reveal">${totalCards.map(([key,label])=>`<article>
          <h3>${label}</h3><strong>${esc(format(annual[key].value,data.byId[key]))}</strong>
          ${key==="nps" && annual[key].count!=null?`<p>${count(annual[key].count)} enquêtes</p>`:""}</article>`).join("")}</div>`:""}
        <section class="yr-quarters yr-reveal" aria-labelledby="yr-quarter-title">
          <h3 id="yr-quarter-title">Van de aftrap tot nu</h3>
          <div class="yr-quarter-grid">${quarters.map(quarterCard).join("")}</div>
        </section>
        ${chartKeys.length?`<section class="yr-chart-panel" aria-labelledby="yr-chart-title">
          <div class="yr-chart-head"><h3 id="yr-chart-title">Maand voor maand</h3>
            <label class="yr-chart-picker">KPI<select id="yr-chart-kpi">${chartGroups.map(({label,keys})=>{
              const available=keys.filter(key=>chartKeys.includes(key));
              return available.length?`<optgroup label="${esc(label)}">${available.map(key=>
                `<option value="${esc(key)}">${esc(data.byId[key].label)}</option>`).join("")}</optgroup>`:"";
            }).join("")}</select></label></div>
          <div id="yr-chart"></div>
        </section>`:""}
      </div>
    </section>
    ${timeline.length?`<section class="yr-records" id="momenten" aria-labelledby="yr-records-title">
      <div class="yr-wrap">
        <div class="yr-records-intro"><h2 id="yr-records-title">Momenten die <em>blijven hangen.</em></h2></div>
        <ol class="yr-timeline" aria-label="Memorabele momenten op volgorde">${timeline.map(({month,moments})=>`<li>
          <h3><time datetime="${month}">${esc(monthName.format(monthDate(month)))}${month===activeMonth?" · lopend":""}</time></h3>
          <div class="yr-timeline-moments">${moments.map(item=>`<article class="yr-timeline-moment" data-kind="${item.kind}">
            ${item.people?`<div class="yr-timeline-portraits" aria-hidden="true">${item.people.map(name=>
              `<img src="assets/jaarreview/${esc(name.toLowerCase())}.webp" width="300" height="300" alt="" loading="lazy">`).join("")}</div>`:""}
            <h4>${esc(item.title)}</h4>${item.value?`<strong>${esc(item.value)}</strong>`:""}${item.description?`<p>${esc(item.description)}</p>`:""}
          </article>`).join("")}</div>
        </li>`).join("")}</ol>
      </div>
    </section>`:""}
    <section class="yr-leaders" id="toppers" aria-labelledby="yr-leaders-title">
      <div class="yr-wrap"><h2 id="yr-leaders-title">De <em>uitblinkers.</em></h2>
        <p class="yr-intro">De hoogste jaarstanden per verkoper, met aparte uitblinkers voor kaartjes en promotoren.</p>
        <div class="yr-controls" role="group" aria-label="Groep uitblinkers">${teams.map((team,index)=>`<button type="button" data-team="${index}"
          aria-controls="yr-awards" aria-pressed="${index===1}">${team.title}</button>`).join("")}</div>
        <div class="yr-awards-stage">
          <div class="yr-awards" id="yr-awards" role="region" aria-label="Uitblinkers per KPI"></div>
          <div class="yr-awards-controls" id="yr-awards-controls" role="group" aria-label="Blader door de uitblinkers" hidden>
            <button type="button" data-award-step="-1" aria-label="Vorige uitblinker" aria-controls="yr-awards">←</button><span id="yr-award-position" aria-live="polite"></span>
            <button type="button" data-award-step="1" aria-label="Volgende uitblinker" aria-controls="yr-awards">→</button>
          </div>
        </div>
      </div>
    </section>
    <section class="yr-customers" id="klantstemmen" aria-labelledby="yr-customers-title">
      <div class="yr-wrap yr-customers-layout">
        <div><h2 id="yr-customers-title">In hun <em>eigen woorden.</em></h2>
          ${survey?.promoters>0?`<p class="yr-intro"><strong>${count(survey.promoters)}</strong> van ${count(survey.cards)} enquêtes gaven ons 9 of 10 op 10.</p>`:""}
          ${shared?"":`<a class="yr-text-link" href="${esc(feedbackHref)}">Lees alle promotorreacties <span aria-hidden="true">↗</span></a>`}</div>
        <div class="yr-quotes yr-reveal">${firstQuoteQuarter>=0?`<div class="yr-quote-toolbar">
          <div class="yr-controls yr-quote-quarters" role="group" aria-label="Kwartaal van de klantreacties">${quoteGroups.map((group,index)=>group.length?`<button type="button" data-quote-quarter="${index}"
            aria-label="Klantreacties uit kwartaal ${index+1}" aria-controls="yr-quote" aria-pressed="false">Q${index+1}</button>`:"").join("")}</div>
          <p id="yr-quote-count" role="status"></p></div><ul id="yr-quote" class="yr-quote-grid" aria-label="Klantreacties"></ul>`:
          "<p>Voor deze periode zijn er geen promotorreacties in de selectie.</p>"}</div>
      </div>
    </section>
    <footer class="yr-end"><div class="yr-wrap yr-reveal"><span aria-hidden="true">✦</span><h2>Bedankt, team <em>${esc(store.name)}.</em></h2>
      <div class="yr-end-actions"><button class="yr-button" type="button" id="yr-applause">Geef het team applaus <span aria-hidden="true">✦</span></button>
      ${shared?"":'<a class="yr-button secondary" href="home.html">Terug naar het Scoreblad <span aria-hidden="true">↗</span></a>'}</div>
      <p id="yr-applause-status" role="status"></p>
      <p>Gebaseerd op de gepubliceerde resultaten en enquêtes van ${esc(rangeLabel.toLowerCase())}.${peildatum?" "+esc(peildatum)+".":""}</p>
    </div><div class="yr-confetti" aria-hidden="true"></div></footer>`;

  function drawChart() {
    const def = data.byId[chartKey];
    const values = readings.get(chartKey);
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
          const classes=[result.value===null?"missing":result.value<0?"negative":"",months[index]===activeMonth?"current-month":""];
          const reading=result.value===null?"cijfers ontbreken":format(result.value,def);
          return `<button type="button" data-month="${index}" aria-pressed="false" class="${classes.join(" ").trim()}"
            style="--bar:${height}%" aria-label="${esc(markedMonth(months[index])+": "+reading)}">
            <span class="yr-bar-area"><span></span></span><span class="yr-month-label">${esc(label)}</span></button>`;
        }).join("")}</div>
      ${open?'<p class="yr-chart-legend"><span></span> Lopende maand</p>':""}`;
    showMonth(chartMonth);
  }
  function showMonth(index) {
    chartMonth=index;
    const month = months[index];
    const def = data.byId[chartKey];
    const rows=readings.get(chartKey);
    const result = month ? rows[index] : annual[chartKey];
    const difference = monthDifference(chartKey,rows,index);
    const volume = sample(result,def);
    const change=difference && (difference.delta?`${difference.delta>0?"+":"−"}${difference.amount} t.o.v. ${difference.month}`
      : "Gelijk aan "+difference.month);
    const reading=result.value===null?"Cijfers ontbreken":format(result.value,def);
    root.querySelector(".yr-chart-reading").innerHTML = `<span>${esc(month ? markedMonth(month) : rangeLabel)}</span>
      <strong>${esc(reading)}</strong>
      ${volume!=null?`<span>${count(volume)} ${sampleUnit(def)}</span>`:""}
      ${change?`<span class="yr-chart-change">${esc(change)}${month===activeMonth?" · voorlopig":""}</span>`:""}`;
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
    deck.tabIndex=multiple?0:-1;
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
    const index = awardIndex(deck,cards);
    cards.forEach((card,i)=>card.setAttribute("aria-current",String(i===index)));
    if (cards.length<2) return;
    const label = document.getElementById("yr-award-position");
    const position = `${index+1} / ${cards.length}`;
    if (label.textContent!==position) label.textContent=position;
    root.querySelector('[data-award-step="-1"]').disabled=index===0;
    root.querySelector('[data-award-step="1"]').disabled=index===cards.length-1;
  }
  function showQuotes(index) {
    const rows=quoteGroups[index];
    document.getElementById("yr-quote").innerHTML=rows.map(row=>`<li class="yr-quote-card">
      <span class="yr-quote-score">${esc(row.score)}/10</span>
      <figure><blockquote>“${esc(row.comment)}”</blockquote><figcaption>${esc(data.monthLabel(row.period))}
        ${row.sellerName?` · over ${esc(row.sellerName)}`:""}</figcaption></figure></li>`).join("");
    document.getElementById("yr-quote-count").textContent=`Q${index+1} · ${rows.length} ${rows.length===1?"reactie":"reacties"}`;
    for (const control of root.querySelectorAll("[data-quote-quarter]")) {
      control.setAttribute("aria-pressed",String(Number(control.dataset.quoteQuarter)===index));
    }
  }
  if (chartKey) {
    const picker=document.getElementById("yr-chart-kpi");
    picker.value=chartKey;
    picker.addEventListener("change",()=>{
      chartKey=picker.value;
      drawChart();
    });
    drawChart();
  }
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const awardDeck = document.getElementById("yr-awards");
  function stepAward(step) {
    const cards=awardDeck.querySelectorAll(".yr-award");
    const next=cards[awardIndex(awardDeck,cards)+step];
    if (next) awardDeck.scrollTo({left:next.offsetLeft,behavior:reduceMotion.matches?"auto":"smooth"});
  }
  showTeam(1);
  awardDeck.addEventListener("scroll",syncAwards,{passive:true});
  awardDeck.addEventListener("keydown",event=>{
    if (event.target!==awardDeck || !["ArrowLeft","ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    stepAward(event.key==="ArrowLeft"?-1:1);
  });
  if (firstQuoteQuarter>=0) showQuotes(firstQuoteQuarter);

  root.addEventListener("click",event=>{
    const button=event.target.closest("button");
    if (!button) return;
    if (button.dataset.month!==undefined) showMonth(Number(button.dataset.month));
    if (button.hasAttribute("data-chart-year")) showMonth(-1);
    if (button.dataset.team!==undefined) showTeam(Number(button.dataset.team));
    if (button.dataset.awardStep) stepAward(Number(button.dataset.awardStep));
    if (button.dataset.quoteQuarter!==undefined) showQuotes(Number(button.dataset.quoteQuarter));
  });
  document.getElementById("yr-edition")?.addEventListener("change",event=>{
    const edition=new URLSearchParams({jaar:event.target.value});
    if (shared) edition.set("delen","1");
    location.href="jaarreview.html?"+edition;
  });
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
    if (reduceMotion.matches) return;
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
