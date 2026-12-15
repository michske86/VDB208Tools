export const fieldTypes = {
  text: "Korte tekst", textarea: "Lange tekst", choice: "Keuzelijst", yesno: "Ja/nee",
  number: "Aantal", money: "Bedrag (€)", date: "Datum", products: "Productregels"
};

export function optionsFor(field) {
  return field?.kind === "yesno" ? ["Ja", "Nee"] : field?.kind === "choice" ? field.options : [];
}

export function matches(rule, answers) {
  return !rule || answers[rule.field] === rule.value;
}

const field = (id, label, kind = "text", required = false, extra = {}) => ({ id, label, kind, required, ...extra });
const contact = () => field("contact", "Contactpersoon in de winkel", "text", true);
const when = (id, value) => ({ when: { field: id, value } });

export const initialTypes = [
  { id: "klant", name: "Opvolging klant", enabled: true, infoWhen: { field: "opvolging", value: "Ter info" }, fields: [
    contact(),
    field("opvolging", "Wat is het doel van deze melding?", "choice", true, { options: ["Ter info", "Opvolging nodig"] }),
    field("gebeurd", "Wat is er gebeurd?", "textarea", true),
    field("bestelbon", "Bestelbonnummer"),
    field("codic", "CODIC"),
    field("actie", "Wat moet er gebeuren?", "textarea", true, when("opvolging", "Opvolging nodig")),
    field("deadline", "Tegen wanneer?", "date", false, when("opvolging", "Opvolging nodig"))
  ] },
  { id: "xmm", name: "XMM gedaan", enabled: true, fields: [
    contact(), field("codic", "CODIC", "text", true),
    field("reden", "Reden van XMM", "textarea", true),
    field("plek", "Waar ligt het product nu?", "choice", true, { options: ["In de winkel", "In stock", "Opzij voor controle"] }),
    field("locatie", "Waar ligt het precies?", "text", false, when("plek", "Opzij voor controle"))
  ] },
  { id: "vervallen", name: "Vervallen producten", enabled: true, fields: [
    contact(), field("producten", "Vervallen producten", "products", true)
  ] },
  { id: "tq", name: "Aanvraag TQ", enabled: true, fields: [
    contact(), field("codic", "CODIC", "text", true), field("verkoopprijs", "Huidige verkoopprijs", "money", true),
    field("reden", "Reden van de aanvraag", "textarea", true), field("voorstel", "Voorgestelde verkoopprijs", "money")
  ] },
  { id: "rayon", name: "Rayonmanagement", enabled: true, fields: [
    contact(), field("rayon", "Welk rayon?", "text", true),
    field("probleem", "Wat is er aan de hand?", "choice", true, { options: ["Materiaal ontbreekt", "Lege expoplek", "Andere"] }),
    field("materiaal", "Welk materiaal ontbreekt?", "text", true, when("probleem", "Materiaal ontbreekt")),
    field("aantal", "Hoeveel stuks?", "number", false, when("probleem", "Materiaal ontbreekt")),
    field("plaats", "Welke expoplek is leeg?", "text", true, when("probleem", "Lege expoplek")),
    field("product", "Welk product hoort daar?", "text", false, when("probleem", "Lege expoplek")),
    field("anders", "Wat ontbreekt er of wat moet er gebeuren?", "textarea", true, when("probleem", "Andere"))
  ] },
  { id: "planning", name: "Planning", enabled: true, fields: [
    contact(), field("soort", "Waar gaat het over?", "choice", true, { options: ["Verlof", "Andere wijziging"] }),
    field("van", "Gewenste datum / begindatum", "date", true), field("tot", "Einddatum (bij een periode)", "date"),
    field("shift", "Welke shift of afspraak moet wijzigen?", "text", true, when("soort", "Andere wijziging")),
    field("voorstel", "Wat stel je voor?", "textarea", true, when("soort", "Andere wijziging")),
    field("opmerking", "Praktische opmerking", "textarea")
  ] },
  { id: "andere", name: "Andere", enabled: true, fields: [
    contact(), field("onderwerp", "Onderwerp", "text", true), field("bericht", "Wat wil je doorgeven?", "textarea", true),
    field("actie", "Gewenste opvolging", "textarea"), field("deadline", "Eventuele deadline", "date")
  ] }
];
