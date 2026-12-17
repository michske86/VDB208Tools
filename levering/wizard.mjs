import { node } from "../meldingen/ui.mjs";
import { deliverySearchRoutes, deliveryStep } from "./rules.mjs?v=8";

const launch = document.querySelector("#levering-open");
const dialog = document.querySelector("#leveringswizard");
const title = dialog.querySelector("#levering-vraag");
const choices = dialog.querySelector("#levering-opties");
const lines = dialog.querySelector("#levering-codics");
const notes = dialog.querySelector("#levering-notities");
const gasForm = dialog.querySelector("#levering-gas-formulier");
const overview = dialog.querySelector("#levering-overzicht");
const comments = dialog.querySelector("#levering-opmerkingen");
const commentText = dialog.querySelector("#levering-opmerkingstekst");
const checks = dialog.querySelector("#levering-controle");
const checkList = dialog.querySelector("#levering-controles");
const back = dialog.querySelector("#levering-terug");
const reset = dialog.querySelector("#levering-opnieuw");
const copy = dialog.querySelector("#levering-kopieer");
const status = dialog.querySelector("#levering-status");
let history = [{}];
let codes = [];

function render() {
  const step = deliveryStep(history.at(-1));
  title.textContent = step.title;
  status.textContent = "";
  back.hidden = history.length === 1;
  reset.hidden = history.length === 1;
  choices.replaceChildren();
  lines.replaceChildren();
  notes.replaceChildren();
  overview.replaceChildren();
  const details = [["Leveringsmodus", step.mode], ["Planning", step.timing]].filter(([, value]) => value);
  overview.hidden = details.length === 0;
  for (const [label, value] of details) {
    const row = node("div");
    row.append(node("dt", label), node("dd", value));
    overview.append(row);
  }
  commentText.textContent = step.comments?.join("\n") || "";
  comments.hidden = !step.comments?.length;
  checkList.replaceChildren(...(step.checks ?? []).map(check => node("li", check)));
  checks.hidden = !step.checks?.length;
  codes = step.codes ?? [];
  lines.hidden = copy.hidden = codes.length === 0;
  notes.hidden = !step.notes?.length;
  gasForm.hidden = !step.gasQuestionnaire;
  if (step.options) {
    for (const [value, label] of step.options) {
      const button = node("button", label, "meld-button levering-option");
      button.type = "button";
      button.addEventListener("click", () => {
        history.push({ ...history.at(-1), [step.id]: value });
        render();
      });
      choices.append(button);
    }
  } else {
    for (const [code, label] of codes) {
      const row = node("li");
      row.append(node("strong", code), node("span", label));
      lines.append(row);
    }
    notes.append(...step.notes.map(note => node("li", note)));
  }
  if (dialog.open) {
    dialog.scrollTop = 0;
    title.focus({ preventScroll: true });
  }
}

export { deliverySearchRoutes };

export function openDeliveryWizard(path = []) {
  history = [{}];
  for (const value of path) {
    const answers = history.at(-1);
    const step = deliveryStep(answers);
    if (!step.options?.some(([option]) => option === value)) break;
    history.push({ ...answers, [step.id]: value });
  }
  render();
  if (!dialog.open) dialog.showModal();
  title.focus();
}

launch.addEventListener("click", () => openDeliveryWizard());
back.addEventListener("click", () => {
  if (history.length > 1) history.pop();
  render();
});
reset.addEventListener("click", () => {
  history = [{}];
  render();
});
async function copyText(text, feedback) {
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = feedback;
  } catch {
    status.textContent = "Kopiëren lukt hier niet. Je kunt de tekst hierboven selecteren.";
  }
}

copy.addEventListener("click", () => copyText(codes.map(([code]) => code).join("\n"), "CODIC’s gekopieerd."));
dialog.querySelector("#levering-kopieer-opmerkingen").addEventListener("click", () =>
  copyText(commentText.textContent, "Opmerkingen gekopieerd."));
