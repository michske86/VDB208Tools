/* Scrub opnieuw aangeleverde individuele resultaten na definitieve verwijdering in Admin. */
const fs=require("node:fs");
const path=require("node:path");
const archive=require("../assets/archief.js");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");
const write=(file,content)=>{if(read(file)!==content)fs.writeFileSync(path.join(root,file),content);};
const parse=(source,name)=>JSON.parse(source.match(new RegExp("^\\s*window\\."+name+"\\s*=\\s*([\\s\\S]+?);\\s*(?:window\\.ScorebladArchief\\.apply\\(window\\);\\s*)?$"))[1]);
async function main(){
  const config=parse(read("assets/config-data.js"),"DIESTROYERS_CONFIG_DATA");
  const people=config.verwijderdeVerkopers||[];
  if(!people.length)return;
  const bundlePath="assets/dashboard-data.js",versionPath="dashboard-version.json";
  const result=await archive.purgeBundle(read(bundlePath),people);
  const version=JSON.parse(read(versionPath));
  if(version.dataRevision!==result.revision){
    write(bundlePath,result.bundle);
    write(versionPath,JSON.stringify({...version,dataRevision:result.revision})+"\n");
  }
  const projection=parse(read("assets/archief-data.js"),"DIESTROYERS_ARCHIEF");
  let changed=false;
  for(const [period,month] of Object.entries(projection.maanden)){
    const before=JSON.stringify(month);
    archive.purgeMonth(month,people);
    if(before!==JSON.stringify(month)){
      changed=true;
      write("archief/"+period+".json",JSON.stringify(month,null,2)+"\n");
    }
  }
  const before=JSON.stringify(config);
  archive.purgeConfig(config,people);
  if(changed){
    projection.versie=new Date().toISOString();
    config.archiefVersie=projection.versie;
    write("assets/archief-data.js",archive.project(projection));
  }
  if(changed||before!==JSON.stringify(config)){
    config.version=new Date().toISOString();
    write("assets/config-data.js","window.DIESTROYERS_CONFIG_DATA = "+JSON.stringify(config,null,2)+";\n");
  }
  for(const file of ["assets/klantbeleving-archief.js","assets/december-sales.json","assets/nps-reviews-last-good.json","assets/omzet-snapshots.tsv","assets/resultaten-recovery.tsv"]){
    write(file,archive.purgeAuxiliary(file,read(file),people));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
