import { api, formatAmount, personHash, sorted } from "./shared.mjs";

const section = document.querySelector("#overuren-sidebar");
const status = document.querySelector("#overuren-status");
const list = document.querySelector("#overuren-personen");
const personId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
let requestNumber = 0;

function personLink(person) {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = "overuren/" + personHash(person.id);
  link.target = "_blank";
  link.rel = "noopener";
  const name = document.createElement("span");
  name.className = "overtime-person";
  name.textContent = person.name;
  const balance = document.createElement("span");
  balance.className = "overtime-amount";
  balance.classList.toggle("positive", person.balance > 0);
  balance.classList.toggle("negative", person.balance < 0);
  balance.textContent = formatAmount(person.balance);
  const action = document.createElement("span");
  action.className = "link-action";
  action.setAttribute("aria-hidden", "true");
  action.textContent = "↗";
  link.append(name, balance, action);
  item.append(link);
  return item;
}

async function loadBalances() {
  const current = ++requestNumber;
  if (!section.open) return;
  list.hidden = true;
  status.textContent = "Saldi laden…";
  try {
    const response = await fetch(api + "/people", { cache: "no-store", signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error();
    const { people } = await response.json();
    if (current !== requestNumber || !section.open) return;
    if (!Array.isArray(people) || people.some(person => !personId.test(person?.id) ||
        typeof person.name !== "string" || !Number.isSafeInteger(person.balance))) throw new Error();
    list.replaceChildren(...sorted(people).map(personLink));
    list.hidden = !people.length;
    status.textContent = people.length ? "" : "Er zijn nog geen actieve personeelsleden.";
  } catch {
    if (current === requestNumber && section.open) {
      status.textContent = "Saldi konden niet laden. Klap Overuren opnieuw open om het opnieuw te proberen.";
    }
  }
}

section.addEventListener("toggle", loadBalances);
