/* Maandsnapshots en hun projectie naar de bestaande website- en TV-data. */
(() => {
  "use strict";
  const w=typeof window==="undefined"?globalThis:window;
  const buckets={
    resultaten:"DIESTROYERS_RESULTATEN",
    historiek:"DIESTROYERS_HISTORIEK_MAAND",
    details:"DIESTROYERS_KPI_DETAIL"
  };
  const month=/^\d{4}-(0[1-9]|1[0-2])$/;
  const revision=/^[a-f0-9]{64}$/;
  const norm=value=>String(value??"").trim().toLowerCase();
  const alias=key=>key[0].toLowerCase()+key.slice(1);
  const text=value=>String(value??"").trim();
  const periodOf=row=>row?.Periode || row?.periode;
  const typeOf=row=>norm(row?.EntiteitType || row?.entiteitType);
  const shopOf=row=>text(row?.ShopNr || row?.shopNr);
  const idOf=row=>text(row?.PersoneelsNr || row?.personeelsNr);
  const nameOf=row=>text(row?.Naam || row?.naam);
  const amount=(key)=>({key,value:key});
  const ratio=(key)=>({key,count:key+"Stuks",chances:key+"Kansen",ratio:true});
  const metrics=[
    amount("Omzet"),{...amount("Life"),count:"Life"},ratio("Insurance"),ratio("Abo"),
    ratio("DSP"),ratio("SPG"),ratio("SRP"),amount("Accessoires"),
    {key:"Link",percentage:"LinkPct"},amount("Monster"),ratio("BuyWay"),ratio("Leaders"),
    {key:"S",value:"SEuro",percentage:"SRatio",count:"SStuks"}
  ];
  const keysFor=metric=>[metric.value,metric.percentage,metric.count,metric.chances].filter(Boolean);
  // Personeelsnummer blijft de identiteit wanneer een verkoper van naam verandert.
  function sellerMatches(people) {
    return (row) => {
      const id=text(row?.PersoneelsNr ?? row?.personeelsNr ?? row?.id);
      const name=norm(row?.Naam ?? row?.naam ?? row?.name ?? row?.sellerName);
      return people.some(person => id && person.id ? id===text(person.id)
        : name && [person.name,...(person.aliases||[])].some(value=>norm(value)===name));
    };
  }
  function purgeConfig(config,people) {
    const matches=sellerMatches(people);
    config.verkopers=(config.verkopers||[]).filter(row=>!matches(row));
    config.targets=(config.targets||[]).filter(row=>typeOf(row)!=="verkoper"||!matches(row));
    if (Array.isArray(config.resultaatCorrecties)) config.resultaatCorrecties=config.resultaatCorrecties.filter(row=>typeOf({EntiteitType:row.type})!=="verkoper"||!matches(row));
  }
  function purgeMonth(snapshot,people) {
    const matches=sellerMatches(people);
    for(const key of ["resultaten","historiek","details","targetsBijAfsluiting"]) {
      snapshot[key]=(snapshot[key]||[]).filter(row=>typeOf(row)!=="verkoper"||!matches(row));
    }
    snapshot.wijzigingen=(snapshot.wijzigingen||[]).filter(row=>norm(row.type)!=="verkoper"||!matches(row));
  }
  function purgeSource(source,people) {
    if (!people?.length) return;
    const matches=sellerMatches(people);
    for(const key of ["DIESTROYERS_RESULTATEN","DIESTROYERS_HISTORIEK_DAG","DIESTROYERS_HISTORIEK_MAAND","DIESTROYERS_KPI_DETAIL","DIESTROYERS_TARGETS"]) {
      if(Array.isArray(source[key])) source[key]=source[key].filter(row=>typeOf(row)!=="verkoper"||!matches(row));
    }
    if(Array.isArray(source.DIESTROYERS_VERKOPERS)) source.DIESTROYERS_VERKOPERS=source.DIESTROYERS_VERKOPERS.filter(row=>!matches(row));
    for(const key of ["DIESTROYERS_GISTEREN_SERVICE","DIESTROYERS_OMZET_DAG"]) {
      if(Array.isArray(source[key]?.sellers)) source[key].sellers=source[key].sellers.filter(row=>!matches(row));
    }
    for(const key of ["DIESTROYERS_AVV","DIESTROYERS_NPS"]) {
      const data=source[key];
      if(!data) continue;
      for(const id of Object.keys(data.sellers||{})) if(matches({id})) delete data.sellers[id];
      if(key==="DIESTROYERS_NPS") for(const field of ["details","comments"]) {
        if(Array.isArray(data[field])) data[field]=data[field].filter(row=>!matches({id:row.sellerBips,name:row.sellerName}));
      }
    }
    for(const id of Object.keys(source.DIESTROYERS_PORTFOLIO||{})) if(matches({id})) delete source.DIESTROYERS_PORTFOLIO[id];
    for(const month of Object.values(source.DIESTROYERS_AVV_ARCHIVE?.months||{})) {
      for(const id of Object.keys(month.sellers||{})) if(matches({id})) delete month.sellers[id];
    }
  }
  async function purgeBundle(bundle,people) {
    const newline=bundle.indexOf("\n");
    if(newline<0) throw new Error("Onleesbare resultaatbundel.");
    const body=bundle.slice(newline+1);
    const assignments=/^window\.(DIESTROYERS_[A-Z_]+)\s*=\s*([\s\S]*?);[ \t]*\r?$/gm;
    const data={};
    for(const match of body.matchAll(assignments)) {
      // De Excel-export bevat JS-getallen zoals 123. die geen geldige JSON zijn.
      const json=match[2].replace(/"(?:\\.|[^"\\])*"|-?\d+\.(?=[,\]}\s])/g, token=>token.startsWith('"')?token:token+"0");
      data[match[1]]=JSON.parse(json);
    }
    if(!Array.isArray(data.DIESTROYERS_RESULTATEN)) throw new Error("Resultaatbundel kon niet worden gecontroleerd.");
    const before=Object.fromEntries(Object.entries(data).map(([key,value])=>[key,JSON.stringify(value)]));
    purgeSource(data,people);
    const next=body.replace(assignments,(whole,key)=>JSON.stringify(data[key])===before[key]?whole:"window."+key+" = "+JSON.stringify(data[key])+";");
    const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(next));
    const revision=Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,"0")).join("");
    return {bundle:'window.DIESTROYERS_DATA_REVISION = "'+revision+'";\n'+next,revision};
  }
  function purgeAuxiliary(path,content,people) {
    const matches=sellerMatches(people);
    if(path.endsWith("klantbeleving-archief.js")) {
      const match=content.match(/^\s*window\.DIESTROYERS_AVV_ARCHIVE\s*=\s*([\s\S]+);\s*$/);
      if(!match) throw new Error("Ongeldig klantbelevingsarchief.");
      const data={DIESTROYERS_AVV_ARCHIVE:JSON.parse(match[1])};
      purgeSource(data,people);
      return "window.DIESTROYERS_AVV_ARCHIVE = "+JSON.stringify(data.DIESTROYERS_AVV_ARCHIVE)+";\n";
    }
    if(path.endsWith("december-sales.json")) {
      const data=JSON.parse(content);
      for(const [date,rows] of Object.entries(data.days||{})) data.days[date]=rows.filter(row=>!matches(row));
      return JSON.stringify(data,null,2)+"\n";
    }
    if(path.endsWith("nps-reviews-last-good.json")) {
      return JSON.stringify(JSON.parse(content).filter(row=>!matches({name:row.sellerName})),null,2)+"\n";
    }
    if(path.endsWith("omzet-snapshots.tsv")) return content.split("\n").filter(line=>!matches({id:line.split("\t")[1]})).join("\n");
    if(path.endsWith("resultaten-recovery.tsv")) {
      const [header,...lines]=content.split("\n");
      const cols=header.trimEnd().split("\t");
      return [header,...lines.filter(line=>{
        const values=line.split("\t");
        return norm(values[cols.indexOf("EntiteitType")])!=="verkoper"||!matches({id:values[cols.indexOf("PersoneelsNr")],name:values[cols.indexOf("Naam")]});
      })].join("\n");
    }
    throw new Error("Onbekende verwijderbron: "+path);
  }
  function currentMonth(date=new Date()) {
    const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Brussels",year:"numeric",month:"2-digit"}).formatToParts(date);
    return parts.find(part=>part.type==="year").value+"-"+parts.find(part=>part.type==="month").value;
  }
  function read(source=w) {
    return Object.fromEntries(Object.entries(buckets).map(([name,key])=>[name,Array.isArray(source[key])?source[key]:[]]));
  }
  function valid(snapshot,period,limit=currentMonth()) {
    return snapshot?.format===1 && month.test(period) && period<limit && snapshot.periode===period &&
      revision.test(snapshot.bronRevisie) && typeof snapshot.afgeslotenOp==="string" &&
      Array.isArray(snapshot.wijzigingen) && Array.isArray(snapshot.targetsBijAfsluiting) &&
      Object.keys(buckets).every(key=>Array.isArray(snapshot[key]) && snapshot[key].every(row=>row && periodOf(row)===period)) &&
      snapshot.resultaten.some(row=>typeOf(row)==="winkel");
  }
  function periods(source=w) {
    return [...new Set(read(source).resultaten.filter(row=>typeOf(row)==="winkel").map(periodOf))].filter(period=>month.test(period)).sort();
  }
  function capture(source,period,targets,date=new Date()) {
    const snapshot={
      format:1,periode:period,afgeslotenOp:date.toISOString(),bronRevisie:source.DIESTROYERS_DATA_REVISION,
      targetsBijAfsluiting:(targets||[]).filter(row=>periodOf(row)===period),wijzigingen:[]
    };
    for (const [name,rows] of Object.entries(read(source))) snapshot[name]=rows.filter(row=>periodOf(row)===period);
    if (!valid(snapshot,period,currentMonth(date))) throw new Error("Deze maand heeft geen geldige afgesloten resultaatstand.");
    return JSON.parse(JSON.stringify(snapshot));
  }
  function compatible(rows,archive,bucket) {
    const output=[];
    const positions=new Map();
    for (const row of rows) {
      const period=periodOf(row);
      const snapshot=archive[period];
      if (!snapshot) output.push(row);
      else {
        const index=positions.get(period)||0;
        if (index<snapshot[bucket].length) output.push(snapshot[bucket][index]);
        positions.set(period,index+1);
      }
    }
    for (const period of Object.keys(archive).sort()) {
      output.push(...archive[period][bucket].slice(positions.get(period)||0));
    }
    return output;
  }
  function apply(source=w) {
    const removed=source.DIESTROYERS_CONFIG_DATA?.verwijderdeVerkopers||[];
    purgeSource(source,removed);
    const published=source.DIESTROYERS_ARCHIEF;
    const expected=source.DIESTROYERS_CONFIG_DATA?.archiefVersie;
    const entries=Object.entries(published?.maanden || {});
    if (published?.format!==1 || !expected || published.versie!==expected ||
      !entries.every(([period,snapshot])=>valid(snapshot,period))) return false;
    const archive=Object.fromEntries(entries);
    if(removed.length) for(const snapshot of Object.values(archive)) purgeMonth(snapshot,removed);
    const data=read(source);
    for (const [bucket,key] of Object.entries(buckets)) source[key]=compatible(data[bucket],archive,bucket);
    return true;
  }
  function matching(row,entity,shop) {
    if (typeOf(row)!==norm(entity.type)) return false;
    return entity.type==="Winkel" ? (shopOf(row)||shop)===entity.id
      : idOf(row) ? idOf(row)===entity.id : norm(nameOf(row))===norm(entity.naam);
  }
  function put(row,key,value) {
    row[key]=value;
    if (Object.hasOwn(row,alias(key))) row[alias(key)]=value;
  }
  const number=(row,key)=>{
    if (!key) return null;
    const value=row[key]??row[alias(key)];
    return typeof value==="number" && Number.isFinite(value)?value:null;
  };
  function update(snapshot,correction,editor,shop,date=new Date()) {
    if (!valid(snapshot,correction.periode,currentMonth(date)) ||
      !/^[0-9]+$/.test(correction.id) || (correction.type==="Winkel" && correction.id!==shop) ||
      !correction.naam) throw new Error("Ongeldige archiefcorrectie.");
    const values=Object.entries(correction.waarden||{});
    if (!values.length || values.some(([key,value])=>!metrics.some(metric=>keysFor(metric).includes(key)) ||
      !editor.valid(correction.type,key,value))) throw new Error("Ongeldige waarde voor het archief.");
    const own=row=>matching(row,correction,shop);
    const rows=snapshot.resultaten.filter(own);
    if (rows.length>1) throw new Error("Er staan meerdere resultaatrijen voor "+correction.naam+" in deze archiefmaand.");
    const identity={Periode:snapshot.periode,EntiteitType:correction.type,Naam:correction.naam,
      ShopNr:correction.type==="Winkel"?shop:correction.shopNr||shop,PersoneelsNr:correction.type==="Verkoper"?correction.id:""};
    const row=rows[0] || {...identity};
    if (!rows.length) snapshot.resultaten.push(row);
    const stamp=date.toISOString();
    for (const [key,value] of values) {
      const previous=number(row,key);
      if (previous!==value) snapshot.wijzigingen.push({op:stamp,type:correction.type,id:correction.id,kpiVeld:key,van:previous,naar:value});
      put(row,key,value);
    }
    for (const metric of metrics.filter(item=>keysFor(item).some(key=>Object.hasOwn(correction.waarden,key)))) {
      const subtotal=["Insurance","Link"].includes(metric.key)?"Totaal":"";
      const compatibleDetail=item=>own(item) && norm(item.KPI)===norm(metric.key) && ["",norm(subtotal)].includes(norm(item.SubKPI));
      const count=number(row,metric.count), chances=number(row,metric.chances);
      const percentage=metric.ratio?(count!==null && chances>0?count/chances*100:null):number(row,metric.percentage);
      if (metric.ratio && (Object.hasOwn(row,metric.key+"Pct") || ["BuyWay","Leaders"].includes(metric.key))) put(row,metric.key+"Pct",percentage);
      const historical=snapshot.historiek.filter(compatibleDetail);
      if (!historical.length) {
        const item={...identity,KPI:metric.key,SubKPI:subtotal};
        snapshot.historiek.push(item);
        historical.push(item);
      }
      for (const item of [...historical,...snapshot.details.filter(compatibleDetail)]) {
        if (metric.value) item.Waarde=number(row,metric.value);
        if (metric.ratio || metric.percentage) item.WaardePct=percentage;
        if (metric.count) item.Stuks=count;
        if (metric.chances) item.Kansen=chances;
        const percent=metric.ratio || metric.percentage;
        const value=percent?percentage:number(row,metric.value);
        const targetField=metric.key+(percent?"TargetPct":"Target");
        const target=number(item,percent?"TargetPct":"Target")??number(row,targetField);
        if (target!==null) item[percent?"TargetPct":"Target"]=target;
        const ratio=target>0 && value!==null?value/target:null;
        item.Status=ratio===null?"":ratio>=1?"Groen":ratio>=.9?"Geel":"Rood";
        item.Punten=ratio===null?0:ratio>=1?3:ratio>=.9?1:0;
        item.Bron="Admin";
        item.LaatsteUpdate=stamp;
      }
    }
  }
  function project(archive) {
    return "window.DIESTROYERS_ARCHIEF = "+JSON.stringify(archive)+";\nwindow.ScorebladArchief.apply(window);\n";
  }
  const api={buckets,currentMonth,read,periods,valid,capture,apply,update,project,sellerMatches,purgeConfig,purgeMonth,purgeSource,purgeBundle,purgeAuxiliary};
  if (typeof module!=="undefined") module.exports=api;
  else {
    w.ScorebladArchief=api;
    purgeSource(w,w.DIESTROYERS_CONFIG_DATA?.verwijderdeVerkopers);
    const version=w.DIESTROYERS_CONFIG_DATA?.archiefVersie;
    if (w.document?.currentScript?.hasAttribute("data-load-archive") && /^[a-zA-Z0-9_.:-]{1,64}$/.test(version||"")) {
      w.document.write('<script src="assets/archief-data.js?rev='+encodeURIComponent(version)+'"><\/script>');
    }
  }
})();
