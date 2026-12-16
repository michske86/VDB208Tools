// Bron: Installatiediensten - NL, dia's 8, 10–11, 13–17, 19 en 21.
const codics = {
  delivery: ["200", "Levering door Vanden Borre"],
  newMount: ["120146", "Tv aan de muur installeren (beugel apart)"],
  existingMount: ["120145", "Tv installeren op een bestaande muurbeugel"],
  smart: ["120147", "Smart connectie tv"],
  pcBasic: ["999628", "Volledige pc-installatie"],
  pcTransfer: ["999640", "Volledige pc-installatie, begeleiding en gegevensoverdracht"],
  wifi: ["999636", "Nieuw wifi-netwerk installeren en configureren"],
  dreame: ["999645", "Dreame-robotstofzuiger installeren"]
};

const yesNo = [["yes", "Ja"], ["no", "Nee"], ["unknown", "Nog te controleren"]];
const question = (id, title, options) => ({ id, title, options });
const receipt = (title, items = [], notes = []) => ({ title, codes: items.map(item => codics[item]), notes });

const appointment = "De technieker komt na levering of afhaling. De dienst na verkoop neemt contact op voor een afspraak.";
const postDelivery = "EDD (bpost) en afhaling in de winkel zijn mogelijk. LDD is voor deze installatie niet vereist.";
const tvEligibility = "Gebruik LDD bij Vanden Borre-levering of LMM in I2 voor installatie op de leveringsdag.";

function tvAdvice(answers) {
  if (!answers.tvService) return question("tvService", "Welke tv-dienst wil de klant?", [
    ["newMount", "Wandmontage met een nieuwe muurbeugel"],
    ["existingMount", "Wandmontage op een bestaande muurbeugel"],
    ["smart", "Alleen Smart connectie tv"],
    ["deliveryOnly", "Alleen levering, zonder installatiedienst"]
  ]);
  if (answers.tvService === "deliveryOnly") return receipt("Levering zonder installatie", [], [
    "Deze PowerPoint vermeldt CODIC 200 in combinatie met installatiediensten op de leveringsdag. Gebruik voor levering zonder installatiedienst de gewone leveringsprocedure."
  ]);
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
  return receipt("CODIC’s voor de bestelbon", items, notes);
}

export function deliveryStep(answers) {
  if (!answers.product) return question("product", "Voor welk toestel zoekt de klant een installatiedienst?", [
    ["tv", "Tv"], ["pc", "Pc of wifi-netwerk"], ["dreame", "Dreame-robotstofzuiger"]
  ]);
  if (!answers.order) return question("order", "Kan de dienst op dezelfde bestelbon als het toestel?", [
    ["same", "Ja, het toestel staat op deze open bestelbon"],
    ["after", "Nee, het toestel is gefactureerd of staat op een andere bestelbon"],
    ["unknown", "Nog te controleren"]
  ]);
  if (answers.order !== "same") return receipt(
    answers.order === "after" ? "Verwijs de klant naar het Contact Center" : "Controleer eerst de bestelbon", [],
    ["Voor een gefactureerd toestel of een toestel op een andere bestelbon opent het Contact Center een dossier en geeft het de juiste CODIC door. De dienst na verkoop voert de installatie uit."]
  );
  if (answers.product === "tv") return tvAdvice(answers);

  if (answers.product === "pc") {
    if (!answers.pcService) return question("pcService", "Welke hulp heeft de klant nodig?", [
      ["pcBasic", "Volledige pc-installatie"],
      ["pcTransfer", "Volledige installatie met gegevensoverdracht en begeleiding"],
      ["wifi", "Een nieuw wifi-netwerk installeren en configureren"]
    ]);
    const notes = [appointment, postDelivery];
    if (answers.pcService === "pcTransfer") notes.push("Gegevensoverdracht tot 100 GB en één uur uitleg zijn inbegrepen.");
    return receipt("CODIC voor de bestelbon", [answers.pcService], notes);
  }

  if (!answers.floor) return question("floor", "Gaat het om één verdieping zonder niveauverschillen?", yesNo);
  if (answers.floor !== "yes") return receipt("Controleer of de Dreame-installatie mogelijk is", [], [
    "Deze dienst is uitsluitend geldig voor één verdieping zonder niveauverschillen."
  ]);
  return receipt("CODIC voor de bestelbon", ["dreame"], [
    appointment, postDelivery,
    "Vraag de klant om het wifi-wachtwoord en toegang tot e-mail klaar te houden en de vloer vooraf vrij te maken."
  ]);
}
