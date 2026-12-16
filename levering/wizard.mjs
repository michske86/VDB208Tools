import { node } from "../meldingen/ui.mjs";
import { deliveryStep } from "./rules.mjs?v=1";

const launch = document.querySelector("#levering-open");
const dialog = document.querySelector("#leveringswizard");
const content = dialog.querySelector("#levering-inhoud");
const title = dialog.querySelector("#levering-vraag");
const choices = dialog.querySelector("#levering-opties");
const lines = dialog.querySelector("#levering-codics");
const notes = dialog.querySelector("#levering-notities");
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
  codes = step.codes ?? [];
  lines.hidden = copy.hidden = codes.length === 0;
  notes.hidden = !step.notes?.length;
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

launch.addEventListener("click", () => {
  history = [{}];
  render();
  dialog.showModal();
  title.focus();
});
back.addEventListener("click", () => {
  if (history.length > 1) history.pop();
  render();
});
reset.addEventListener("click", () => {
  history = [{}];
  render();
});
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(codes.map(([code]) => code).join("\n"));
    status.textContent = "CODIC’s gekopieerd.";
  } catch {
    status.textContent = "Kopiëren lukt hier niet. Je kunt de CODIC’s hierboven selecteren.";
  }
});
