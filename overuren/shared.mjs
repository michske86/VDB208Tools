const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
export const api = local ? "http://localhost:8791" : "https://diestroyers-208-overuren.michske86.workers.dev";

const names = new Intl.Collator("nl-BE", { sensitivity: "base" });

export function sorted(people) {
  return people.sort((first, second) => names.compare(first.name, second.name));
}

export function personHash(id, archived = false) {
  return (archived ? "#archief/" : "#kaart/") + id;
}

export function formatAmount(value, showPlus = false) {
  const absolute = Math.abs(value);
  const sign = value < 0 ? "−" : value > 0 && showPlus ? "+" : "";
  return sign + Math.floor(absolute / 60) + " u " + String(absolute % 60).padStart(2, "0");
}
