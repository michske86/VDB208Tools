/* Invoerdefinities en gepubliceerde bronwaarden voor historische Excel-correcties. */
(() => {
  "use strict";
  const w = window;
  const config = w.DIESTROYERS_CONFIG_DATA || {};
  const district = w.DIESTROYERS_DISTRICT || [];
  const initialNps = w.DIESTROYERS_NPS || {};
  const now = text(config.shop?.shopNr || "208");
  const currency = (key,label) => ({key,label,step:"any"});
  const count = (key,label) => ({key,label,step:"1",min:0});
  const percentage = (key,label) => ({key,label,step:"any",min:0,max:100});
  const ratio = (id,key,label,target) => ({id,key,label,target,fields:[count(key+"Stuks","Stuks"),count(key+"Kansen","Kansen")]});
  const kpis = [
    {id:"omzet",key:"Omzet",label:"Omzet",target:"OmzetTarget",fields:[currency("Omzet","Omzet in €")]},
    {id:"life",key:"Life",label:"Life",target:"LifeTarget",fields:[count("Life","Stuks")]},
    ratio("insurance","Insurance","Insurance","InsuranceTargetPct"),
    ratio("abonnementen","Abo","Abonnementen","AboTargetPct"),ratio("dsp","DSP","DSP","DSPTargetPct"),
    ratio("spg","SPG","SPG","SPGTargetPct"),ratio("srp","SRP","SRP","SRPTargetPct"),
    {id:"accessoires",key:"Accessoires",label:"Accessoires",target:"AccessoiresTargetPct",fields:[currency("Accessoires","Omzet in €")]},
    {id:"link",key:"Link",label:"Link",target:"LinkTargetPct",fields:[percentage("LinkPct","Link in %")]},
    {id:"monster",key:"Monster",label:"Monster",target:"MonsterTarget",fields:[currency("Monster","Omzet in €")]},
    ratio("buyway","BuyWay","BuyWay","BuyWayTarget"),ratio("leaders","Leaders","Leaders","LeadersTargetPct"),
    {id:"s",key:"S",label:"Laatste stuks – S",fields:[percentage("SRatio","Ratio in %"),count("SStuks","Stuks"),currency("SEuro","Bedrag in €")]},
    {id:"nps",key:"NPS",label:"NPS",target:"NPSTarget",fields:[{key:"NPS",label:"NPS-score",min:-100,max:100,step:"any"},count("NPSResponses","Enquêtes")]}
  ];
  const fields = new Map(kpis.flatMap(kpi => kpi.fields.map(field => [field.key,field])));
  const kpiByField = new Map(kpis.flatMap(kpi => kpi.fields.map(field => [field.key,kpi.key.toLowerCase()])));
  const periodIndexes = new WeakMap();
  const norm = value => text(value).toLowerCase();
  const alias = key => key[0].toLowerCase()+key.slice(1);
  const sellerId = row => text(row?.PersoneelsNr || row?.personeelsNr);
  const shopId = row => text(row?.ShopNr || row?.shopNr);
  const nameOf = row => row?.Naam || row?.naam || row?.Winkel || row?.winkel;
  const rawPeriod = row => text(row?.Periode || row?.periode);
  const rawType = row => norm(row?.EntiteitType || row?.entiteitType);
  const validPeriod = /^\d{4}-(0[1-9]|1[0-2])$/;
  function text(value) { return String(value ?? "").trim(); }
  function numeric(value) {
    if (value===null || value===undefined || text(value)==="") return null;
    const parsed = Number(text(value).replace(",","."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  function get(row,key) { return numeric(row?.[key] ?? row?.[alias(key)]); }
  function valid(type,key,value) {
    const field=fields.get(key);
    return ["Winkel","Verkoper"].includes(type) && !["NPS","NPSResponses"].includes(key) && field && typeof value==="number" &&
      Number.isFinite(value) && Math.abs(value)<=Number.MAX_SAFE_INTEGER &&
      (field.min===undefined || value>=field.min) && (field.max===undefined || value<=field.max) &&
      (field.step!=="1" || Number.isSafeInteger(value));
  }
  function canonical(entity) {
    const id=text(entity.id);
    return {type:entity.type==="DistrictWinkel" && id===now ? "Winkel" : entity.type,id};
  }
  function keyFor(entity,per) {
    const id=canonical(entity);
    return [id.type,id.id,per].join("|");
  }
  function allowed(row) {
    return row && ["Winkel","DistrictWinkel","Verkoper"].includes(row.type) && text(row.id)!=="" && validPeriod.test(row.periode);
  }
  function lookup(records,entity,per) {
    const key=keyFor(entity,per);
    return records.find(row => allowed(row) && keyFor(row,row.periode)===key);
  }
  function sameRow(row,entity,per) {
    if (rawPeriod(row)!==per) return false;
    if (entity.type==="Verkoper") {
      return rawType(row)==="verkoper" && (sellerId(row) ? sellerId(row)===text(entity.id) : norm(nameOf(row))===norm(entity.name));
    }
    if (entity.type==="DistrictWinkel") return shopId(row)===text(entity.id);
    return rawType(row)==="winkel" && (shopId(row) ? shopId(row)===text(entity.id) : text(entity.id)===now);
  }
  function importedRow(entity,per) {
    const rows=entity.type==="DistrictWinkel" ? district : w.DIESTROYERS_RESULTATEN;
    return byPeriod(rows)?.get(per)?.find(row => sameRow(row,entity,per));
  }
  function byPeriod(rows) {
    if (!rows) return;
    if (!periodIndexes.has(rows)) {
      const index=new Map();
      for (const row of rows) {
        const per=rawPeriod(row);
        if (!index.has(per)) index.set(per,[]);
        index.get(per).push(row);
      }
      periodIndexes.set(rows,index);
    }
    return periodIndexes.get(rows);
  }
  function hasActivity(row) {
    return ["Omzet","Life","InsuranceKansen","AboKansen","DSPKansen","SPGKansen","SRPKansen","LinkPct","SRatio"].some(key=>get(row,key));
  }
  function importedNps(entity,per) {
    return entity.type==="Verkoper" ? initialNps.sellers?.[entity.id]?.month?.[per]
      : text(entity.id)===now ? initialNps.store?.month?.[per] : null;
  }
  function imported(entity,per,field) {
    const row=importedRow(entity,per);
    if (field==="NPS" || field==="NPSResponses") {
      const survey=importedNps(entity,per);
      if (survey) return field==="NPS" ? survey.cards>0 ? numeric(survey.nps) : null : numeric(survey.cards);
      if (entity.type!=="DistrictWinkel") return null;
    }
    const direct=get(row,field);
    if (direct!==null && (direct!==0 || entity.type!=="Verkoper" || hasActivity(row))) return direct;
    if (entity.type==="DistrictWinkel") return null;
    const kpi=kpiByField.get(field);
    if (!kpi) return null;
    const matchesDetail=item=>sameRow(item,entity,per) && norm(item.KPI)===kpi && ["","totaal"].includes(norm(item.SubKPI));
    const detail=byPeriod(w.DIESTROYERS_HISTORIEK_MAAND)?.get(per)?.find(matchesDetail)
      || byPeriod(w.DIESTROYERS_KPI_DETAIL)?.get(per)?.find(matchesDetail);
    if (!detail) return null;
    const matches={SRatio:"WaardePct",SStuks:"Stuks",SEuro:"Waarde",LinkPct:"WaardePct"};
    const detailKey=matches[field] || (field.endsWith("Stuks")?"Stuks":field.endsWith("Kansen")?"Kansen":"Waarde");
    const backup=get(detail,detailKey);
    return backup===0 && entity.type==="Verkoper" && !hasActivity(row) && !get(detail,"Kansen") && norm(detail.Bron)!=="admin" ? null : backup;
  }

  function hasSellerHistory(person) {
    const entity={...person,type:"Verkoper"};
    const nps=initialNps.sellers?.[person.id];
    const avv=w.DIESTROYERS_AVV?.sellers?.[person.id];
    if (Object.values(nps?.month || {}).some(month=>month.cards>0) ||
      Object.values(avv?.ytd || {}).some(metric=>metric.responses>0)) return true;
    const periods=new Set([w.DIESTROYERS_RESULTATEN,w.DIESTROYERS_HISTORIEK_MAAND,w.DIESTROYERS_KPI_DETAIL]
      .flatMap(rows=>[...(byPeriod(rows)?.keys() || [])]).filter(period=>validPeriod.test(period)));
    return [...periods].some(period=>kpis.some(kpi=>kpi.id!=="nps" &&
      kpi.fields.some(field=>imported(entity,period,field.key)!==null)));
  }

  function closedMonth(nowDate = new Date()) {
    const localDate = new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Brussels",year:"numeric",month:"2-digit"}).formatToParts(nowDate);
    return localDate.find(part=>part.type==="year").value+"-"+localDate.find(part=>part.type==="month").value;
  }

  w.ScorebladResultEdits={kpis,valid,canonical,lookup,imported,importedRow,hasSellerHistory,closedMonth};
})();
