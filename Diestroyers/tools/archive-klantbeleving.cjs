/* Bewaar afgesloten AVV-maanden uit de officiële Dagstart-publicaties. */
const fs = require("node:fs");
const {execFileSync} = require("node:child_process");

const archivePath = "Diestroyers/assets/klantbeleving-archief.js";
const bundlePath = "Diestroyers/assets/dashboard-data.js";
const monthFormat = /^\d{4}-(0[1-9]|1[0-2])$/;
const keys = ["trust","price","information","wait","friendly"];
const git = args => execFileSync("git",args,{encoding:"utf8",maxBuffer:24*1024*1024});
const activeMonth = date => new Intl.DateTimeFormat("sv-SE",{
  timeZone:"Europe/Brussels",year:"numeric",month:"2-digit"
}).format(date);

function assignment(text,name) {
  const match = text.match(new RegExp("^window\\." + name + "\\s*=\\s*(\\{[^\\r\\n]*\\});\\s*$","m"));
  return match ? JSON.parse(match[1]) : null;
}

function monthTotals(metrics) {
  return Object.fromEntries(keys.map(key=>{
    const {value,responses} = metrics?.[key] || {};
    if (!Number.isSafeInteger(responses) || responses<=0 || !Number.isFinite(value) || value<0 || value>100) {
      return [key,{total:0,responses:0}];
    }
    // Elke gepubliceerde maandwaarde is al afgerond. Herstel een exacte
    // tellersom als de gehele 1-5-schaal of ja/nee-schaal die ondubbelzinnig toelaat.
    const step = key==="trust" || key==="price" ? 100 : 20;
    const weighted = responses*value;
    const nearest = Math.round(weighted/step)*step;
    const tolerance = responses*.05 + Number.EPSILON*weighted;
    const total = tolerance<step/2 && Math.abs(nearest-weighted)<=tolerance+1e-8 ? nearest : weighted;
    return [key,{total,responses}];
  }));
}

function archiveClosed(archive,latest,candidates,now=new Date()) {
  const publishedMonth = latest?.latestPeriod;
  if (!monthFormat.test(publishedMonth||"")) return [];
  const cutoff = [publishedMonth,activeMonth(now)].sort()[0];
  const added = [];
  for (const snapshot of candidates) {
    const period = snapshot?.latestPeriod;
    if (!monthFormat.test(period||"") || period>=cutoff || Object.hasOwn(archive.months,period)) continue;
    const store = monthTotals(snapshot.store?.month);
    if (!keys.some(key=>store[key].responses>0)) continue;
    const sellers = Object.fromEntries(Object.entries(snapshot.sellers || {})
      .filter(([id])=>/^\d+$/.test(id)).map(([id,person])=>[id,monthTotals(person.month)])
      .filter(([,metrics])=>keys.some(key=>metrics[key].responses>0)));
    archive.months[period] = {store,sellers};
    added.push(period);
  }
  return added.sort();
}

function* snapshotsAfter(period) {
  const commits = git(["log","--first-parent","--format=%H","--",bundlePath]).trim().split(/\s+/).filter(Boolean);
  for (const commit of commits) {
    const avv = assignment(git(["show",commit+":"+bundlePath]),"DIESTROYERS_AVV");
    if (monthFormat.test(avv?.latestPeriod||"") && avv.latestPeriod<=period) return;
    if (avv) yield avv;
  }
}

function main() {
  const archive = assignment(fs.readFileSync(archivePath,"utf8"),"DIESTROYERS_AVV_ARCHIVE");
  if (archive?.format!==1 || !archive.months) throw new Error("Ongeldig klantbelevingsarchief.");
  const latest = assignment(fs.readFileSync(bundlePath,"utf8"),"DIESTROYERS_AVV");
  const last = Object.keys(archive.months).sort().at(-1) || "";
  const next = last ? new Date(last+"-01T00:00:00Z") : null;
  if (next) next.setUTCMonth(next.getUTCMonth()+1);
  if (!monthFormat.test(latest?.latestPeriod || "") || (next && latest.latestPeriod<=next.toISOString().slice(0,7))) {
    console.log("Geen nieuwe afgesloten klantbelevingsmaanden.");
    return;
  }
  const added = archiveClosed(archive,latest,snapshotsAfter(last));
  if (!added.length) { console.log("Geen nieuwe afgesloten klantbelevingsmaanden."); return; }
  archive.months = Object.fromEntries(Object.entries(archive.months).sort(([a],[b])=>a.localeCompare(b)));
  fs.writeFileSync(archivePath,"window.DIESTROYERS_AVV_ARCHIVE = "+JSON.stringify(archive)+";\n");
  console.log("Klantbeleving afgesloten: "+added.join(", "));
}

if (require.main===module) main();
module.exports = {archiveClosed,assignment};
