export function belgianDate(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Brussels", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function activeAnnouncements(items, today = belgianDate()) {
  return Array.isArray(items) ? items.filter(item => item && typeof item.text === "string" && item.text.trim() && /^\d{4}-\d{2}-\d{2}$/.test(item.start) && /^\d{4}-\d{2}-\d{2}$/.test(item.end) && item.start <= today && today <= item.end) : [];
}

export function showChristmasLights(today = belgianDate()) {
  return today >= "2026-12-01" && today < "2027-01-01";
}

const ticker = typeof document !== "undefined" && document.querySelector("#news-ticker");
if (ticker) {
  const track = ticker.querySelector(".news-track");
  const lights = document.querySelector("#christmas-lights");
  let previous = "";
  async function refresh() {
    if (lights) lights.hidden = !showChristmasLights();
    try {
      const response = await fetch(new URL("../../news-ticker.json", import.meta.url), { cache: "no-store" });
      if (!response.ok) return;
      const active = activeAnnouncements(await response.json());
      const key = JSON.stringify(active);
      if (key === previous) return;
      previous = key;
      ticker.hidden = !active.length;
      track.replaceChildren();
      if (!active.length) return;
      const group = document.createElement("div");
      group.className = "news-group";
      for (const item of active) {
        const text = document.createElement("span");
        text.textContent = item.text;
        group.append(text);
      }
      track.append(group);
      const copy = group.cloneNode(true);
      copy.setAttribute("aria-hidden", "true");
      track.append(copy);
      track.style.setProperty("--news-duration", Math.max(12, group.scrollWidth / 45) + "s");
    } catch { /* Retry on the next refresh. */ }
  }
  refresh();
  setInterval(refresh, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
}
