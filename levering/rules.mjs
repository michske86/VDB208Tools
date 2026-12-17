// Bronnen: Installatiediensten - NL, Rode Teksten 06.2026 (doc. 1–6) en NL_Flow_Instalatieoverzicht.
// De Rode Teksten zijn bepalend bij verschillen. De flow vult alleen details aan die daarmee verenigbaar zijn.
const codics = {
  delivery: ["200", "Levering door Vanden Borre"],
  newMount: ["120146", "Tv aan de muur installeren (beugel apart)"],
  existingMount: ["120145", "Tv installeren op een bestaande muurbeugel"],
  smart: ["120147", "Smart connectie tv"],
  pcBasic: ["999628", "Volledige pc-installatie"],
  pcTransfer: ["999640", "Volledige pc-installatie, begeleiding en gegevensoverdracht"],
  wifi: ["999636", "Nieuw wifi-netwerk installeren en configureren"],
  dreame: ["999645", "Dreame-robotstofzuiger installeren"],
  removeBuiltIn: ["120200", "Oud inbouwtoestel en eventuele sierdeur uitbouwen bij levering van een vrijstaand toestel"],
  builtLaundry: ["120049", "Wasmachine of droogkast inbouwen"],
  builtDishwasher: ["120073", "Vaatwasser inbouwen"],
  fridgeOne: ["120014", "Koelkast of diepvriezer met één deur inbouwen"],
  fridgeTwo: ["120057", "Koelkast of diepvriezer met twee deuren inbouwen"],
  builtSbs: ["120243", "Side-by-side of French Doors inbouwen"],
  sbsStairs: ["122076", "Side-by-side of French Doors via de trap leveren"],
  sbsDoors: ["122077", "Deuren van side-by-side of French Doors demonteren"],
  ladder: ["303", "Ladderlift"],
  oven: ["120228", "Oven of stoomoven inbouwen"],
  microwave: ["120022", "Microgolfoven inbouwen"],
  espresso: ["120219", "Espressotoestel inbouwen"],
  worktop: ["120030", "Houten werkblad aanpassen voor een kookplaat"],
  socket: ["120189", "Elektrische contactdoos vervangen"],
  hoodDecor: ["120111", "Decoratieve dampkap of afzuiggroep installeren"],
  hoodClassic: ["120065", "Klassieke dampkap installeren"],
  hoodWorktop: ["120222", "Dampkap in het werkblad installeren"],
  visitHoodWorktop: ["84835", "Verplicht voorbezoek voor een dampkap in het werkblad"],
  accessory: ["120235", "Warmhoudlade, opberglade of telescopische ovenrails plaatsen"],
  parcel: ["463523", "Levering via Taxipost"],
  tvFurniture: ["122044", "Tv-meubel monteren"],
  cinema: ["120138", "Home Cinema installeren"],
  smartEquipment: ["8696519", "Smart Connection voor ondersteunde apparatuur"]
};

const yesNo = [["yes", "Ja"], ["no", "Nee"], ["unknown", "Nog te controleren"]];
const question = (id, title, options, details = {}) => ({ id, title, options, ...details });
const receipt = (title, items = [], notes = [], details = {}) => ({
  title, codes: items.map(item => codics[item]), notes, delivery: items.includes("delivery"), ...details
});

const appointment = "De technieker komt na levering of afhaling. De dienst na verkoop neemt contact op voor een afspraak.";
const ladderTiming = "Geen D+1 of D+2";
const ladderNote = "Lever via een raam met ladderlift in L1. De ladderlift is verplicht vanaf de vierde verdieping zonder lift en bij side-by-side of French Doors met meer dan tien treden.";
const tvEligibility = "Gebruik LDD bij Vanden Borre-levering of LMM in I2 voor installatie op de leveringsdag.";

function tvAdvice(answers) {
  if (!answers.tvSize) return question("tvSize", "Hoe groot is de tv?", [
    ["small", "32 inch of kleiner"], ["large", "Groter dan 32 inch"], ["unknown", "Nog te controleren"]
  ]);
  if (answers.tvSize === "unknown") return receipt("Controleer eerst het schermformaat", [], [
    "Tv’s van 32 inch of kleiner worden uitsluitend via Taxipost geleverd."
  ]);
  if (answers.tvSize === "small") return taxipostAdvice(answers, [], [
    "Voor tv’s van 32 inch of kleiner is Taxipost de leveringswijze."
  ]);
  if (!answers.tvService) return question("tvService", "Welke tv-dienst wil de klant?", [
    ["newMount", "Wandmontage met een nieuwe muurbeugel"],
    ["existingMount", "Wandmontage op een bestaande muurbeugel"],
    ["smart", "Alleen Smart connectie tv"],
    ["connectOnly", "Uitpakken en aansluiten, zonder wandmontage"],
    ["deliveryOnly", "Alleen leveren in de verpakking (Vanden Borre)"]
  ]);
  if (answers.tvService === "deliveryOnly" || answers.tvService === "connectOnly") {
    return applianceReceipt(answers.tvService === "deliveryOnly" ? "L1" : "L3");
  }
  if (!answers.deliveryMode) return question("deliveryMode", "Hoe wordt de tv geleverd?", [
    ["ldd", "Vanden Borre-levering (LDD)"],
    ["i2", "LMM in I2"],
    ["other", "EDD (bpost), afhaling of andere leveringswijze"]
  ]);
  if (answers.deliveryMode === "other") return receipt("Kies eerst een geschikte levering", [], [tvEligibility]);
  const deliveryNote = answers.deliveryMode === "ldd"
    ? "Plaats het toestel in LDD voor Vanden Borre-levering. De installatie gebeurt op de leveringsdag."
    : "Plaats het toestel in LMM in I2. De installatie gebeurt op de leveringsdag.";
  const smartNote = "Smart connectie is beschikbaar bij Vanden Borre-leveringen in L3 en I2. Zorg dat de klant zijn app- en wifi-inloggegevens bij de hand heeft.";
  if (answers.tvService === "smart") return receipt("CODIC’s voor de bestelbon", ["delivery", "smart"], [deliveryNote, smartNote]);

  if (!answers.wallType) return question("wallType", "Welk type muur heeft de klant?", [
    ["solid", "Massieve muur"], ["gyproc", "Gyproc"], ["other", "Ander muurtype"], ["unknown", "Nog te controleren"]
  ]);
  if (answers.wallType === "unknown") return receipt("Controleer het muurtype", [], ["Noteer het bevestigde muurtype in de opmerkingen van de bestelbon."]);
  if (answers.wallType === "gyproc" && !answers.fixedMount) return question("fixedMount", "Wordt er een vaste muurbeugel gebruikt?", yesNo);
  if (answers.wallType === "gyproc" && answers.fixedMount !== "yes") return receipt("Controleer de muurbeugel", [], [
    "Voor gyproc laat het leveringsschema alleen montage met een vaste beugel toe."
  ]);
  if (!answers.wall) return question("wall", "Laat de muur wandmontage toe?", yesNo);
  if (answers.wall !== "yes") return receipt("Wandmontage eerst controleren", [], [
    answers.wall === "no"
      ? "De installateur voert geen wandmontage uit als de muur ongeschikt is. De PowerPoint vermeldt dat de tv in dat geval op zijn voet wordt geplaatst."
      : "Bevestig eerst dat het type muur geschikt is voor montage."
  ]);
  if (answers.tvService === "existingMount" && !answers.bracket) {
    return question("bracket", "Is de bestaande muurbeugel al gemonteerd én compatibel met deze tv?", yesNo);
  }
  if (answers.tvService === "existingMount" && answers.bracket !== "yes") {
    return receipt("Bestaande muurbeugel eerst controleren", [], [
      "Gebruik de dienst voor een bestaande beugel pas als die al gemonteerd én compatibel is. Kies bij een nieuwe beugel de optie voor wandmontage met een nieuwe muurbeugel."
    ]);
  }
  if (!answers.smart) return question("smart", "Wil de klant ook Smart connectie voor extra apps en uitleg?", [
    ["yes", "Ja, voeg Smart connectie tv toe"], ["no", "Nee, de basisinstallatie volstaat"]
  ]);

  const items = ["delivery", answers.tvService];
  const notes = [deliveryNote];
  if (answers.tvService === "newMount") notes.push("Voeg een compatibele muurbeugel als apart artikel toe. Die is niet inbegrepen in de installatiedienst en moet samen met de tv worden aangekocht.");
  if (answers.smart === "yes") {
    items.push("smart");
    notes.push(smartNote);
  } else {
    notes.push("Vraag de klant de app- en wifi-inloggegevens klaar te houden voor de installatie.");
  }
  const wallType = { solid: "massieve muur", gyproc: "gyproc", other: "[specificeer muurtype]" }[answers.wallType];
  return receipt("CODIC’s voor de bestelbon", items, notes, {
    mode: answers.deliveryMode === "i2" ? "I2 (LMM)" : "I2 voor wandmontage (controleer de gekozen VDB-route)",
    timing: "Vanaf D+3 volgens het leveringsschema",
    comments: ["Type muur: " + wallType]
  });
}

export function deliveryStep(answers) {
  const step = serviceStep(answers);
  if (!step.delivery) return step;

  if (answers.product === "tv" && !answers.furniture) {
    return question("furniture", "Moet Vanden Borre ook een tv-meubel monteren?", [["yes", "Ja, ook het tv-meubel monteren"], ["no", "Nee"]]);
  }
  if (!answers.ladderlift) {
    return question("ladderlift", step.requiresLadder
      ? "Voor meer dan 10 treden is een ladderlift verplicht. Kan de levering via een raam?"
      : "Is een ladderlift nodig voor deze levering?", [
      ["yes", "Ja, leveren met ladderlift"], ["no", "Nee"], ["unknown", "Nog te controleren"]
    ], { gasQuestionnaire: step.gasQuestionnaire });
  }
  if (answers.ladderlift === "unknown" || (step.requiresLadder && answers.ladderlift === "no")) {
    return receipt("Controleer eerst de leveringsroute", [], [ladderNote, "Bevestig de toegang en de mogelijkheid van de ladderlift voordat je een leverdatum afspreekt."], { gasQuestionnaire: step.gasQuestionnaire });
  }

  const withFurniture = answers.furniture === "yes";
  if (answers.ladderlift === "yes") return ladderReceipt(step, withFurniture);
  if (!withFurniture) return step;
  return {
    ...step, title: "CODIC’s voor de bestelbon", codes: [...step.codes, codics.tvFurniture],
    notes: [...step.notes, "Boek de montage van het tv-meubel als aparte dienst in L1."]
  };
}

function serviceStep(answers) {
  if (!answers.product) return question("product", "Waarvoor wil je de bestelbon invullen?", [
    ["tv", "Tv"], ["appliances", "Groot huishoudtoestel of inbouwapparaat"],
    ["pc", "Pc of wifi-netwerk"], ["dreame", "Dreame-robotstofzuiger"],
    ["cinema", "Home Cinema / multiroom"], ["taxipost", "Taxipost"], ["visits", "Voorbezoeken"],
    ["other", "Andere Vanden Borre-levering"]
  ]);
  if (answers.product === "appliances") return applianceStep(answers);
  if (answers.product === "cinema") return cinemaAdvice(answers);
  if (answers.product === "taxipost") return taxipostAdvice(answers);
  if (answers.product === "visits") return visitAdvice(answers);
  if (answers.product === "other") return applianceReceipt("L1", [], {
    notes: ["Controleer op de productpagina of Vanden Borre-levering in L1 voor dit artikel beschikbaar is."]
  });
  if (answers.product === "tv") return tvAdvice(answers);

  if (answers.product === "pc") {
    if (!answers.pcService) return question("pcService", "Welke hulp heeft de klant nodig?", [
      ["pcBasic", "Volledige pc-installatie"],
      ["pcTransfer", "Volledige installatie met gegevensoverdracht en begeleiding"],
      ["wifi", "Een nieuw wifi-netwerk installeren en configureren"]
    ]);
    const notes = answers.pcService === "pcTransfer" ? ["Gegevensoverdracht tot 100 GB en één uur uitleg zijn inbegrepen."] : [];
    return postDeliveryAdvice(answers, answers.pcService, notes);
  }

  if (!answers.floor) return question("floor", "Gaat het om één verdieping zonder niveauverschillen?", yesNo);
  if (answers.floor !== "yes") return receipt("Controleer of de Dreame-installatie mogelijk is", [], [
    "Deze dienst is uitsluitend geldig voor één verdieping zonder niveauverschillen."
  ]);
  return postDeliveryAdvice(answers, "dreame", [
    "Vraag de klant om het wifi-wachtwoord en toegang tot e-mail klaar te houden en de vloer vooraf vrij te maken."
  ]);
}

const applianceGroups = {
  laundry: [["washer", "Wasmachine"], ["dryer", "Droogkast"], ["builtLaundry", "Inbouwwasmachine of -droogkast"]],
  cold: [["fridge", "Koelkast of diepvriezer"], ["builtFridge", "Inbouwkoelkast of -diepvriezer"], ["sbs", "Side-by-side of French Doors"]],
  dishes: [["dishwasher", "Vrijstaande vaatwasser of onderbouw"], ["builtDishwasher", "Inbouwvaatwasser"]],
  cooking: [
    ["range", "Vrijstaand elektrisch, keramisch of inductiefornuis"], ["gasRange", "Vrijstaand gasfornuis"],
    ["oven", "Inbouwoven of stoomoven"], ["microwave", "Inbouwmicrogolfoven"], ["cooktop", "Inbouwkookplaat"],
    ["hood", "Dampkap of afzuiggroep"], ["espresso", "Inbouwespressotoestel"], ["accessory", "Inbouwaccessoire (lade of rails)"]
  ]
};

const standardConnection = "Controleer of de bestaande aansluiting conform is en binnen de afstand uit de Rode Teksten ligt. Voor L3 geldt normaal maximaal 1 meter.";
const connectedModes = { L1: "L1 · leveren in de verpakking", L3: "L3 · uitpakken en aansluiten", I2: "I2 · aansluiten en inbouwen" };

function applianceReceipt(mode, extra = [], { notes = [], timing = "", comments = [], checks = [], title, gasQuestionnaire } = {}) {
  const keys = ["delivery", ...extra];
  return receipt(title ?? (keys.length > 1 ? "CODIC’s voor de bestelbon" : "CODIC voor de bestelbon"), keys, notes, {
    mode: connectedModes[mode] ?? mode, timing, comments, checks, gasQuestionnaire
  });
}

function gasAdvice(a, mode, extra = [], details = {}) {
  if (!a.gasType) return question("gasType", "Welke gasaansluiting heeft de klant?", [
    ["Aardgas", "Aardgas"], ["Butaan", "Butaan"], ["Propaan", "Propaan"], ["unknown", "Nog te controleren"]
  ], { gasQuestionnaire: true });
  if (a.gasType === "unknown") return receipt("Controleer eerst de gasaansluiting", [], [
    "Laat de Vragenlijst Klant GAS invullen en controleer het gastype vóór je de installatie boekt."
  ], { gasQuestionnaire: true });
  if (!a.jets) return question("jets", "Zijn optionele gassproeiers nodig?", yesNo, { gasQuestionnaire: true });
  const notes = [...(details.notes ?? []), "Laat de Vragenlijst Klant GAS invullen en laat de juiste aansluitset controleren."];
  const comments = [...(details.comments ?? []), "Gastype: " + a.gasType];
  const checks = [...(details.checks ?? [])];
  if (a.jets === "yes") comments.push("Optionele gassproeiers vereist.");
  if (a.jets === "unknown") checks.push("Controleer of optionele gassproeiers nodig zijn.");
  return applianceReceipt(mode, extra, {
    notes, comments, checks, gasQuestionnaire: true,
    timing: a.jets === "no" ? "Geen D+1 of D+2 volgens de Rode Teksten" : "Spreek nog geen leverdatum af"
  });
}

function sbsAdvice(a) {
  if (!a.stairs) return question("stairs", "Hoeveel treden moet dit toestel op de leveringsroute over?", [
    ["few", "0 tot 2 treden"], ["three", "Exact 3 treden"], ["more", "4 tot 10 treden"], ["ladder", "Meer dan 10 treden"], ["unknown", "Nog te controleren"]
  ]);
  if (a.stairs === "unknown") return receipt("Controleer eerst de leveringsroute", [], ["Vraag naar het aantal treden en of het toestel door de deuropening kan."]);
  if (a.stairs === "ladder") {
    const step = applianceReceipt("L1", [], { comments: ["Side-by-side of French Doors, meer dan 10 treden."] });
    return { ...step, requiresLadder: true, separateInstallation: a.install === "yes" };
  }
  const extra = a.stairs === "more" ? ["sbsStairs"] : [];
  const checks = a.stairs === "three" ? ["De Rode Teksten noemen maximaal 3 treden en een toeslag tussen 3 en 10 treden. Controleer specifiek voor 3 treden of 122076 nodig is."] : [];
  const comments = a.stairs === "more" ? ["Side-by-side of French Doors, 4 tot 10 treden."] : [];
  if (!a.removeDoors) return question("removeDoors", "Moeten de deuren van het nieuwe toestel gedemonteerd worden voor de doorgang?", yesNo);
  if (a.removeDoors === "yes") { extra.push("sbsDoors"); comments.push("Deuren van het nieuwe toestel demonteren voor de doorgang."); }
  if (a.removeDoors === "unknown") checks.push("Controleer de doorgang en of deurdemontage nodig is.");
  if (a.install === "no") return applianceReceipt("L1", extra, { comments, checks });
  if (!a.built) return question("built", "Moet dit toestel ingebouwd worden?", [["yes", "Ja"], ["no", "Nee, het staat vrij"]]);
  if (a.built === "yes") extra.push("builtSbs");
  return applianceReceipt(a.built === "yes" ? "I2" : "L3", extra, {
    notes: ["Bij aansluiting geldt maximaal 1,50 m tot een conform stopcontact en de watertoevoer."], checks, comments
  });
}

function hoodAdvice(a) {
  if (!a.hood) return question("hood", "Welk type dampkap gaat de klant installeren?", [
    ["hoodDecor", "Decoratieve dampkap of afzuiggroep"], ["hoodClassic", "Klassieke dampkap"],
    ["hoodWorktop", "Dampkap in het werkblad"], ["unsupported", "Eilanddampkap of dampkap met externe motor"]
  ]);
  if (a.hood === "unsupported") return applianceReceipt("L1", [], {
    notes: ["De Rode Teksten bieden voor dit type alleen levering zonder installatie aan."]
  });
  if (a.hood === "hoodWorktop") {
    if (!a.visit) return question("visit", "Is het verplichte voorbezoek al uitgevoerd?", yesNo);
    if (a.visit !== "yes") return receipt("Boek eerst het verplichte voorbezoek", ["visitHoodWorktop"], [
      "Gebruik I1 voor het voorbezoek. Bevestig de installatie met CODIC 120222 pas na het voorbezoek."
    ], { mode: "I1 · voorbezoek" });
  }
  return applianceReceipt("I2", [a.hood], {
    notes: ["Controleer de bestaande afvoer. De installateur sluit daarop aan zonder een nieuw gat in de buitenmuur te maken."]
  });
}

function cooktopAdvice(a) {
  if (!a.cooktop) return question("cooktop", "Welk type kookplaat wordt ingebouwd?", [
    ["electric", "Elektrisch, keramisch of inductie"], ["gas", "Gas"], ["extractor", "Met geïntegreerde dampkap"]
  ]);
  if (a.cooktop === "extractor") return applianceReceipt("Controleer de installatie in de bestelapp", [], {
    checks: ["De Rode Teksten vermelden geen apart forfait voor een kookplaat met geïntegreerde dampkap. Bevestig de juiste dienst voor dit toestel in de bestelapp."]
  });
  if (!a.worktop) return question("worktop", "Moet het werkblad worden uitgesneden of aangepast?", [
    ["none", "Nee, de bestaande uitsparing past"], ["wood", "Ja, in hout, MDF of multiplex"],
    ["other", "Ja, in steen, composiet, metaal of een ander materiaal"], ["unknown", "Nog te controleren"]
  ]);
  if (a.worktop === "unknown" || a.worktop === "other") return receipt("Controleer eerst het werkblad", [], [
    "Het forfait voor uitsnijden of aanpassen geldt voor hout, MDF of multiplex. Laat een andere of onbekende situatie eerst beoordelen."
  ]);
  if (a.worktop === "wood" && !a.socket) return question("socket", "Moet ook een bestaande elektrische opbouwcontactdoos worden vervangen?", yesNo);
  const extra = a.worktop === "wood" ? ["worktop"] : [];
  if (a.socket === "yes") extra.push("socket");
  const mode = a.worktop === "wood" ? "I2" : "L3";
  const checks = a.socket === "unknown" ? ["Controleer of vervanging van de opbouwcontactdoos nodig is."] : [];
  const details = { notes: [standardConnection], checks };
  return a.cooktop === "gas" ? gasAdvice(a, mode, extra, details) : applianceReceipt(mode, extra, details);
}

function applianceStep(a) {
  if (!a.group) return question("group", "Om welke toestelgroep gaat het?", [
    ["laundry", "Wasmachine en droogkast"], ["cold", "Koelkast en diepvriezer"],
    ["dishes", "Vaatwasser"], ["cooking", "Fornuis, kookplaat en overige inbouw"]
  ]);
  if (!a.appliance) return question("appliance", "Welk toestel wordt geleverd?", applianceGroups[a.group]);
  if (!a.install) return question("install", "Wil de klant dat Vanden Borre het toestel uitpakt en aansluit of inbouwt?", [
    ["yes", "Ja, aansluiten of inbouwen"], ["no", "Nee, alleen leveren in de verpakking"]
  ]);
  if (a.appliance === "sbs") return sbsAdvice(a);
  if (a.appliance === "accessory") {
    if (!a.together) return question("together", "Wordt het accessoire samen met een ander toestel geleverd?", yesNo);
    if (a.together === "unknown") return receipt("Controleer of de levering gecombineerd is", [], [
      "Volgens de Rode Teksten is de levering van het accessoire gratis als het samen met een ander geleverd toestel meegaat."
    ]);
    const items = a.together === "yes" ? [] : ["delivery"];
    if (a.install === "yes") items.push("accessory");
    return receipt(items.length ? "CODIC’s voor de bestelbon" : "Gecombineerde levering", items, [
      a.together === "yes" ? "Bij gezamenlijke levering is er geen extra leverings-CODIC voor het accessoire." : "Reken levering aan voor het afzonderlijk geleverde accessoire."
    ], { mode: a.install === "yes" ? connectedModes.I2 : connectedModes.L1, delivery: true });
  }
  if (a.install === "no") return applianceReceipt("L1");
  if (a.appliance === "hood") return hoodAdvice(a);
  if (a.appliance === "cooktop") return cooktopAdvice(a);
  if (a.appliance === "gasRange") return gasAdvice(a, "L3");

  if (["washer", "dryer", "fridge"].includes(a.appliance)) {
    if (a.appliance !== "washer" && !a.door) return question("door", "Moet de draairichting van de deur worden omgekeerd?", yesNo);
    if (a.appliance !== "fridge" && !a.stack) return question("stack", "Moet de droogkast op de wasmachine worden geplaatst?", [["yes", "Ja"], ["no", "Nee"]]);
    return applianceReceipt("L3", [], {
      timing: a.door === "yes" ? "Vanaf D+3 volgens beschikbaarheid" : a.door === "no" ? "Vanaf D+1 volgens het leveringsschema" : "",
      notes: [standardConnection],
      comments: [a.door === "yes" && "Draairichting van de deur omkeren.", a.stack === "yes" && "Droogkast op de wasmachine plaatsen."].filter(Boolean),
      checks: a.door === "unknown" ? ["Controleer de draairichting vóór je een leverdatum afspreekt."] : []
    });
  }

  if (a.appliance === "range") {
    if (!a.cable) return question("cable", "Is de geschikte aansluitkabel bij het fornuis meegeleverd?", yesNo);
    return applianceReceipt("L3", [], {
      notes: [standardConnection],
      checks: a.cable === "no" ? ["Voeg de passende aansluitkabel als apart artikel toe."] :
        a.cable === "unknown" ? ["Controleer of de passende aansluitkabel meegeleverd is."] : []
    });
  }

  if (a.appliance === "dishwasher") {
    if (!a.oldBuilt) return question("oldBuilt", "Moet Vanden Borre een oude inbouwvaatwasser uitbouwen?", yesNo);
    return applianceReceipt("L3", a.oldBuilt === "yes" ? ["removeBuiltIn"] : [], {
      notes: [standardConnection],
      timing: a.oldBuilt === "yes" ? "Vanaf D+2 volgens het leveringsschema" : "",
      comments: a.oldBuilt === "yes" ? ["Oude inbouwvaatwasser en eventuele sierdeur uitbouwen."] : [],
      checks: a.oldBuilt === "unknown" ? ["Controleer of een oud inbouwtoestel gedemonteerd moet worden."] : []
    });
  }

  if (a.appliance === "builtFridge" && !a.fridgeDoors) {
    return question("fridgeDoors", "Hoeveel deuren heeft het inbouwtoestel?", [["fridgeOne", "Eén deur"], ["fridgeTwo", "Twee deuren"]]);
  }
  if (a.appliance === "oven" && !a.socket) return question("socket", "Moet ook een bestaande elektrische contactdoos worden vervangen?", yesNo);
  const extra = [a.fridgeDoors || a.appliance];
  if (a.socket === "yes") extra.push("socket");
  const checks = [];
  if (a.socket === "unknown") checks.push("Controleer of vervanging van de contactdoos nodig is.");
  return applianceReceipt("I2", extra, {
    notes: [standardConnection],
    checks,
    timing: ["builtDishwasher", "microwave"].includes(a.appliance) ? "Vanaf D+2 volgens het leveringsschema" : ""
  });
}

const visitTypes = {
  washer: ["Inbouwwasmachine", "84840", "84845"],
  dishwasher: ["Inbouwvaatwasser", "84859", "84864"],
  dryer: ["Inbouwdroogkast", "84867", "84872"],
  wine: ["Inbouwwijnkast", "84875", "84880"],
  fridge: ["Inbouwkoelkast of -diepvriezer", "84883", "84888"],
  oven: ["Inbouwmicrogolfoven, stoomoven of oven", "84891", "84896"],
  cooktop: ["Inbouwkookplaat", "84905", "84910"],
  hood: ["Dampkap", "84832", "84837"],
  worktop: ["Dampkap in het werkblad (verplicht voorbezoek)", "84835"],
  tv: ["Tv", "84824", "84829"],
  wired: ["Bedraad multimediasysteem", "84816", "84821"],
  wireless: ["Draadloos multimediasysteem", "84808", "84813"]
};

function visitAdvice(a) {
  if (!a.visitProduct) return question("visitProduct", "Voor welk toestel wil je een voorbezoek boeken?",
    Object.entries(visitTypes).map(([id, [label]]) => [id, label]));
  const [label, first, extra] = visitTypes[a.visitProduct];
  if (extra && !a.visitOrder) return question("visitOrder", "Is dit het eerste toestel van het voorbezoek of een extra toestel?", [
    ["first", "Eerste of enige toestel"], ["extra", "Extra toestel tijdens hetzelfde voorbezoek"]
  ]);
  const code = a.visitOrder === "extra" ? extra : first;
  const step = receipt("CODIC voor het voorbezoek", [], [], { mode: "I1 · voorbezoek" });
  return { ...step, codes: [[code, "Voorbezoek · " + label]] };
}

function ladderReceipt(step, withFurniture) {
  const deliveryCode = step.codes.includes(codics.delivery) ? [codics.delivery] : [];
  const deferredCodes = step.afterDelivery ? step.codes.filter(code => code !== codics.delivery) : [];
  const toConfirm = step.afterDelivery ? [] : step.codes.filter(code => code !== codics.delivery && code !== codics.sbsStairs);
  const checks = toConfirm.map(([code, label]) => "Apart afstemmen met de planning: " + code + " · " + label + ".");
  if (step.separateInstallation) checks.push("Stem de gewenste installatie apart af met de planning.");
  const notes = [ladderNote, ...(step.afterDelivery ? step.notes : [])];
  const furnitureCode = withFurniture ? [codics.tvFurniture] : [];
  if (withFurniture) notes.push("Boek de montage van het tv-meubel als aparte dienst in L1.");
  return {
    ...receipt("CODIC’s voor levering met ladderlift", [], notes, {
      mode: connectedModes.L1, timing: ladderTiming, checks, gasQuestionnaire: step.gasQuestionnaire,
      comments: ["Levering via een raam met ladderlift.", ...(step.requiresLadder ? step.comments : [])]
    }),
    codes: [...deliveryCode, codics.ladder, ...deferredCodes, ...furnitureCode]
  };
}

function postDeliveryAdvice(a, service, details) {
  if (!a.fulfilment) return question("fulfilment", "Hoe ontvangt de klant het toestel vóór de installatie?", [
    ["vdb", "Levering door Vanden Borre"], ["taxipost", "Levering via Taxipost (EDD)"],
    ["pickup", "Afhaling in de winkel"], ["none", "Geen nieuwe levering nodig of levering al geboekt"]
  ]);
  const notes = [appointment, ...details];
  if (a.fulfilment === "taxipost") return taxipostAdvice(a, [service], notes);
  if (a.fulfilment === "vdb") return { ...applianceReceipt("L1", [service], { notes }), afterDelivery: true };
  return receipt("CODIC voor de bestelbon", [service], notes);
}

function cinemaAdvice(a) {
  if (!a.cinema) return question("cinema", "Welke dienst wil de klant?", [
    ["delivery", "Alleen leveren in de verpakking"], ["basic", "Aansluiten en afstellen"], ["full", "Installeren en luidsprekers bevestigen"],
    ["smart", "Installatie met Smart Connection voor Bose of Sonos"]
  ]);
  if (a.cinema === "delivery") return applianceReceipt("L1");
  if (a.cinema === "basic") return applianceReceipt("L3");
  return applianceReceipt("I2", a.cinema === "smart" ? ["cinema", "smartEquipment"] : ["cinema"], {
    notes: a.cinema === "smart" ? ["Controleer of het Bose- of Sonos-toestel een app nodig heeft en op het bestaande netwerk kan worden aangesloten."] : []
  });
}

function taxipostAdvice(a, services = [], notes = []) {
  if (!a.parcelEligible) return question("parcelEligible", "Komt de zending in aanmerking voor Taxipost via EDD?", [
    ["yes", "Ja, depotvoorraad, vooraf betaald, onder € 5.000, zwaarste pak < 30 kg en doosomtrek < 300 cm"],
    ["no", "Nee of nog te controleren"]
  ]);
  if (a.parcelEligible !== "yes") return receipt("Taxipost eerst controleren", [], ["Gebruik deze route pas als aan alle voorwaarden is voldaan."]);
  return receipt(services.length ? "CODIC’s voor de bestelbon" : "CODIC voor de bestelbon", ["parcel", ...services], [
    "Verwittig de klant dat Taxipost levert en noteer het e-mailadres op de bestelbon. Taxipost sluit het toestel niet aan en neemt geen oud toestel terug.",
    ...notes
  ], { mode: "EDD · depotvoorraad", timing: "D+1 volgens de Rode Teksten" });
}

const applianceSearchAliases = {
  washer: "wasautomaat", dryer: "droger wasdroger", builtLaundry: "wasmachine droogkast ingebouwd",
  fridge: "ijskast vriezer koel-vriescombinatie", builtFridge: "inbouw ijskast vriezer ingebouwd",
  sbs: "amerikaanse koelkast sbs", dishwasher: "afwasmachine vaatwas onderbouw", builtDishwasher: "inbouw afwasmachine vaatwas",
  gasRange: "gas fornuis", oven: "bakoven stoomoven", microwave: "magnetron microgolf",
  cooktop: "inductie gaskookplaat", hood: "afzuigkap dampkap", espresso: "koffiezetapparaat koffiemachine"
};

export const deliverySearchRoutes = [
  ["Leveringswizard", [], "levering installatie bestelbon codic"],
  ["Tv", ["tv"], "televisie tv-beugel wandmontage smart connectie tv-meubel"],
  ["Pc of wifi-netwerk", ["pc"], "computer laptop wifi data gegevensoverdracht"],
  ["Dreame-robotstofzuiger", ["dreame"], "dreame robotstofzuiger robot"],
  ["Home Cinema / multiroom", ["cinema"], "sonos bose homecinema"],
  ["Taxipost", ["taxipost"], "edd bpost pakjeslevering"],
  ["Voorbezoeken", ["visits"], "voorbezoek i1"],
  ["Andere Vanden Borre-levering", ["other"], "ladderlift l1"],
  ...Object.entries(applianceGroups).flatMap(([group, devices]) =>
    devices.map(([id, label]) => [label, ["appliances", group, id], applianceSearchAliases[id] || ""]))
];
