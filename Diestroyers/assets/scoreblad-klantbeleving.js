/* Analyse van enquêtegegevens en opvolging van coachingsafspraken op dit toestel. */
(() => {
  "use strict";
  const data = window.ScorebladData;
  const review = window.ScorebladReview;
  const storageKey = "diestroyers.scoreblad.coaching.v1";
  const measurements = [
    ["trust","Akte van Vertrouwen",70,80,"Op welk moment kun je de Akte van Vertrouwen uitleggen in woorden die de klant zelf zou gebruiken?"],
    ["price","Laagste Prijs Garantie",70,80,"Hoe leg je de Laagste Prijs Garantie kort uit en hoe check je of de klant weet wanneer die geldt?"],
    ["information","Inlichtingen",90,95,"Welke vraag blijft vaak open na het advies? Hoe check je vóór het afscheid of de uitleg duidelijk was?"],
    ["wait","Wachttijd",90,95,"Wat kun je klanten die wachten meteen meegeven, en wanneer kom je met een update?"],
    ["friendly","Vriendelijkheid",90,95,"Op welk moment in het gesprek kun je duidelijker laten merken dat je de behoefte van de klant begrijpt?"]
  ];
  const themes = [
    {key:"wachttijd",label:"Wachttijd",pattern:/\b(?:wacht\w*|aanschuiv\w*|aangeschoven|wachtrij\w*|rij aan de kassa|file aan de kassa)\b/iu},
    {key:"uitleg",label:"Uitleg en advies",pattern:/\b(?:uitleg\w*|uitgelegd|advis\w*|advies|inlichtingen|toelicht\w*|kennis van zaken|geïnformeerd)\b/iu},
    {key:"verwachting",label:"Verwachting en belofte",pattern:/\b(?:beloof\w*|belofte\w*|verwacht\w*|prijsverschil\w*|laagste prijs\w*|prijs\s?garantie\w*|akte van vertrouwen)\b/iu},
    {key:"opvolging",label:"Opvolging en service",pattern:/\b(?:opvolg\w*|terugbel\w*|teruggebeld|levering\w*|herstelling\w*|reparatie\w*|dienst na verkoop|retour\w*|omruil\w*|omgeruild)\b/iu},
    {key:"onthaal",label:"Onthaal en vriendelijkheid",pattern:/\b(?:vriendelijk\w*|onvriendelijk\w*|beleefd\w*|onbeleefd\w*|onthaal\w*|begroet\w*|behulpzaam\w*|luister\w*)\b/iu}
  ];
  const metricThemes = {trust:"verwachting",price:"verwachting",information:"uitleg",wait:"wachttijd",friendly:"onthaal"};
  const history = {...window.DIESTROYERS_AVV_ARCHIVE?.months};
  const archiveUrl = "https://raw.githubusercontent.com/michske86/VDB208Tools/main/Diestroyers/assets/klantbeleving-archief.js";
  let historyRequest;
  const matches = (comment,theme) => theme.pattern.test(String(comment.comment || "").normalize("NFC"));
  const isMonth = value => /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value || "");
  function shiftMonth(period,offset) {
    const date = new Date(period+"-01T00:00:00Z");
    date.setUTCMonth(date.getUTCMonth()+offset);
    return date.toISOString().slice(0,7);
  }
  function historyPeriods() {
    return Object.keys(history).filter(isMonth).sort();
  }
  function ensureHistory() {
    const livePeriod = data.avv.latestPeriod;
    if (!isMonth(livePeriod) || historyPeriods().at(-1)>=shiftMonth(livePeriod,-1)) return Promise.resolve(false);
    // A GitHub Actions commit is available on main before the next Pages build.
    historyRequest ||= fetch(archiveUrl,{cache:"no-cache",signal:AbortSignal.timeout?.(7000)}).then(async response=>{
      if (!response.ok) return false;
      const match = (await response.text()).match(/^\s*window\.DIESTROYERS_AVV_ARCHIVE\s*=\s*(\{[\s\S]+\});\s*$/);
      const archive = match && JSON.parse(match[1]);
      if (archive?.format!==1 || !archive.months || Array.isArray(archive.months)) return false;
      let updated = false;
      for (const [period,bucket] of Object.entries(archive.months)) {
        if (!isMonth(period) || !bucket?.store || !bucket.sellers || Object.hasOwn(history,period)) continue;
        history[period] = bucket;
        updated = true;
      }
      return updated;
    }).catch(()=>false);
    return historyRequest;
  }
  function monthlyTotal(entity,key,period) {
    const bucket = history[period];
    if (bucket) return (entity.type==="Verkoper" ? bucket.sellers[entity.id] : bucket.store)?.[key] || null;
    const live = period===data.avv.latestPeriod ? data.avvProfile(entity)?.month?.[key] : null;
    return live?.responses>0 && Number.isFinite(live.value)
      ? {total:live.value*live.responses,responses:live.responses} : null;
  }
  function snapshot(entity,key,period,bucket="month") {
    if (key==="nps") {
      const row = data.npsProfile(entity)?.[bucket]?.[period];
      return row?.cards>0 && Number.isFinite(row.nps) ? {value:row.nps,count:row.cards} : null;
    }
    if (!isMonth(period)) return null;
    if (bucket==="month") {
      const row = monthlyTotal(entity,key,period);
      return row?.responses>0 && Number.isFinite(row.total)
        ? {value:Math.round(row.total/row.responses*10)/10,count:row.responses} : null;
    }
    // The latest workbook YTD covers the live month. For closed cutoffs,
    // use archived totals and response counts to keep the annual rate weighted.
    const livePeriod = data.avv.latestPeriod;
    if (isMonth(livePeriod) && livePeriod.slice(0,4)===period.slice(0,4) && period>=livePeriod && !history[livePeriod]) {
      const live = data.avvProfile(entity)?.ytd?.[key];
      if (live?.responses>0 && Number.isFinite(live.value)) return {value:live.value,count:live.responses};
    }
    const included = historyPeriods().filter(month=>month.slice(0,4)===period.slice(0,4) && month<=period);
    if (!included.length) return null;
    const totals = included.map(month=>monthlyTotal(entity,key,month))
      .filter(row=>row?.responses>0 && Number.isFinite(row.total));
    const count = totals.reduce((sum,row)=>sum+row.responses,0);
    const total = totals.reduce((sum,row)=>sum+row.total,0);
    return count>0 ? {value:Math.round(total/count*10)/10,count} : null;
  }
  function measurementProfile(entity,period,bucket="month") {
    return Object.fromEntries(measurements.map(([key])=>{
      const row = snapshot(entity,key,period,bucket);
      return [key,{value:row?.value??null,responses:row?.count??0}];
    }));
  }
  function previousClosed(period) {
    return isMonth(period) ? shiftMonth([period,review.activeMonth()].sort()[0],-1) : null;
  }
  function personalSignals(entity,definitions,period,bucket) {
    const historyEnd = previousClosed(period);
    const readings = definitions.flatMap(({key,label,target})=>{
      const current = snapshot(entity,key,period,bucket);
      if (!current || current.count<review.minimumChances || !Number.isFinite(target)) return [];
      const positive = current.value>=target;
      const previous = historyEnd ? [historyEnd,shiftMonth(historyEnd,-1)]
        .filter(month=>bucket==="month" || month.slice(0,4)===period.slice(0,4)).map(month=>({
        month,reading:snapshot(entity,key,month,bucket)
      })).filter(item=>item.reading?.count>=review.minimumChances) : [];
      // Overlapping YTD readings provide context. They do not count as repeated months.
      const repeated = bucket==="month" ? previous.filter(item=>(item.reading.value>=target)===positive).length : 0;
      return [{key,label,target,positive,current,previous,repeated}];
    }).sort((a,b)=>b.repeated-a.repeated || b.current.count-a.current.count);
    return {strength:readings.find(row=>row.positive),focus:readings.find(row=>!row.positive)};
  }
  function readAgreements() {
    try {
      const raw = localStorage.getItem(storageKey);
      const records = raw ? JSON.parse(raw) : [];
      return Array.isArray(records) ? records : null;
    } catch { return null; }
  }
  function writeAgreement(record) {
    const records = readAgreements();
    if (!records) return false;
    const index = records.findIndex(item=>item.id===record.id);
    if (index===-1) records.push(record);
    else records[index]=record;
    try {
      localStorage.setItem(storageKey,JSON.stringify(records));
      return true;
    } catch { return false; }
  }
  window.ScorebladKlantbeleving = {
    measurements,themes,metricThemes,matches,isMonth,shiftMonth,snapshot,measurementProfile,historyPeriods,ensureHistory,
    previousClosed,personalSignals,readAgreements,writeAgreement
  };
})();
