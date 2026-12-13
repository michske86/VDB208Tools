const element = id => document.getElementById(id);
const welcome = element("welcome");
const game = element("game");
const screen = element("screen");
const ctx = screen.getContext("2d", { alpha: false });
const savePanel = element("save-panel");
const saveState = element("save-state");
const play = element("play");
const details = element("screen-text");
const offlineState = element("offline-state");
const installedMode = matchMedia("(display-mode: standalone)");
const palettes = new Map();
const portraits = new Map();
const font = (size, bold) => `${bold ? 700 : 400} ${size}px ui-monospace, Menlo, Consolas, monospace`;
function color(rgb) {
  if (!palettes.has(rgb)) palettes.set(rgb, "#" + (rgb & 0xffffff).toString(16).padStart(6, "0"));
  return palettes.get(rgb);
}
globalThis.retrovoltGraphics = {
  ctx,
  begin() { ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.imageSmoothingEnabled = false; },
  clip(x, y, right, bottom) { ctx.beginPath(); ctx.rect(x, y, right - x, bottom - y); ctx.clip(); },
  rect(x, y, w, h, rgb) { ctx.fillStyle = color(rgb); ctx.fillRect(x, y, w, h); },
  text(value, x, y, size, bold, rgb) {
    ctx.font = font(size, bold);
    ctx.fillStyle = color(rgb);
    ctx.fillText(value, x, y);
  },
  measure(value, size, bold) { ctx.font = font(size, bold); return ctx.measureText(value).width; },
  image(name, x, y, w, h) {
    if (!portraits.has(name)) {
      const picture = new Image();
      picture.src = "./assets/" + name + ".png";
      portraits.set(name, picture);
    }
    const picture = portraits.get(name);
    if (picture.complete && picture.naturalWidth) ctx.drawImage(picture, x, y, w, h);
  }
};

const empty = { main: "", reserve: "", settings: "2/3/true/false" };
const storageKey = "diestroyers-expeditie-retrovolt-web";
let record = empty;
let engine, storage, lastFailed, pendingInstall, registration;
let saving = Promise.resolve(true);
let active = false;
let importing = false;
let requestReload = false;

function openStorage() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(storageKey, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("save");
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Lokale opslag is geblokkeerd."));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve({
        read() {
          return new Promise((result, failure) => {
            const read = db.transaction("save").objectStore("save").get("campaign");
            read.onsuccess = () => result(read.result);
            read.onerror = () => failure(read.error);
          });
        },
        write(next) {
          return new Promise((result, failure) => {
            const tx = db.transaction("save", "readwrite");
            tx.objectStore("save").put(next, "campaign");
            tx.oncomplete = result;
            tx.onabort = () => failure(tx.error);
          });
        }
      });
    };
  });
}

async function loadStorage() {
  try {
    storage = await openStorage();
    return await storage.read();
  } catch {
    try {
      storage = { write: async value => localStorage.setItem(storageKey, JSON.stringify(value)) };
      return JSON.parse(localStorage.getItem(storageKey) || "null");
    } catch {
      storage = undefined;
      return null;
    }
  }
}

function storeSave(next, notify = false) {
  record = next;
  engine.savePending(true);
  saving = saving.then(async () => {
    try {
      if (!storage) throw new Error("Lokale opslag is niet beschikbaar.");
      await storage.write(next);
      lastFailed = undefined;
      if (record === next) {
        engine.savePending(false);
        element("game-state").hidden = true;
      }
      if (notify) engine.saved();
      saveState.textContent = next.main ? "Voortgang lokaal bewaard." : "Je voortgang wordt automatisch bewaard zodra je een Diestroyer kiest.";
      return true;
    } catch {
      lastFailed = next;
      saveState.textContent = "Opslaan is mislukt. Exporteer je save voordat je de webapp sluit.";
      element("game-state").textContent = saveState.textContent;
      element("game-state").hidden = false;
      return false;
    }
  });
  return saving;
}

function keepProgress(notify = false) {
  const main = engine.checkpoint();
  const settings = engine.settings();
  const reset = engine.consumedReset();
  if (!reset && main === record.main && settings === record.settings && lastFailed !== record) return saving;
  const reserve = reset ? "" : record.main && record.main !== main ? record.main : record.reserve;
  return storeSave({ main, reserve, settings }, notify);
}

function exportSave() {
  const checkpoint = engine.checkpoint() || record.main;
  if (!checkpoint) {
    saveState.textContent = "Kies eerst een Diestroyer om een save te maken.";
    return;
  }
  const date = new Date();
  const content = JSON.stringify({ game: "expeditie-retrovolt", format: 1, checkpoint, exportedAt: date.toISOString() });
  const file = new File([content], `Retrovolt-save-${date.toISOString().slice(0, 10)}.json`, { type: "application/json" });
  if (/iPad|iPhone|iPod/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file], title: "Expeditie Retrovolt-save" }).catch(error => {
      if (error.name !== "AbortError") download(file);
    });
  } else download(file);
}

function download(file) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  document.body.append(link);
  link.click();
  const url = link.href;
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  saveState.textContent = "Save geëxporteerd. Bewaar het bestand op een plek die je later kunt terugvinden.";
}

async function importSave(file) {
  let checkpoint;
  try {
    if (file.size > 65536) throw new Error("Bestand is te groot.");
    const data = JSON.parse(await file.text());
    if (data.game !== "expeditie-retrovolt" || data.format !== 1 || typeof data.checkpoint !== "string"
      || !engine.validCheckpoint(data.checkpoint)) throw new Error("Ongeldige save.");
    checkpoint = data.checkpoint;
  } catch {
    saveState.textContent = "Dit bestand bevat geen geldige Retrovolt-save.";
    return;
  }
  if (engine.checkpoint() && !confirm("Wil je je huidige voortgang vervangen door deze save?")) return;
  importing = true;
  stopHold();
  const previous = record;
  try {
    if (!await storeSave({ main: checkpoint, reserve: checkpoint, settings: engine.settings() })) {
      record = previous;
      lastFailed = previous;
      return;
    }
    engine.importCheckpoint(checkpoint);
    saveState.textContent = "Save ingelezen. Kies ‘Verder als’ op het titelscherm.";
    syncAudio();
    if (active) refresh();
  } finally { importing = false; }
}

function syncInstall() {
  const standalone = installedMode.matches || navigator.standalone === true;
  element("install-instructions").hidden = standalone;
  element("install-open").hidden = standalone;
  element("install-native").hidden = standalone || !pendingInstall;
}
installedMode.addEventListener("change", syncInstall);
addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  pendingInstall = event;
  syncInstall();
});
addEventListener("appinstalled", () => {
  pendingInstall = undefined;
  syncInstall();
  offlineState.textContent = "Start Retrovolt via het icoon op je beginscherm.";
});
element("install-native").onclick = async () => {
  if (!pendingInstall) return;
  await pendingInstall.prompt();
  pendingInstall = undefined;
  syncInstall();
};

async function offlineSetup() {
  if (!("serviceWorker" in navigator)) {
    offlineState.textContent = "Offline spelen is niet beschikbaar in deze browser.";
    return;
  }
  const timeout = setTimeout(() => {
    offlineState.textContent = "Offline bestanden worden nog geladen. Laat deze pagina even open.";
  }, 10000);
  try {
    registration = await navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" });
    function showUpdate() {
      element("update").hidden = !registration.waiting || !navigator.serviceWorker.controller;
    }
    registration.addEventListener("updatefound", () => {
      registration.installing?.addEventListener("statechange", showUpdate);
    });
    showUpdate();
    const worker = registration.installing || registration.active || registration.waiting;
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => {
        function verify() { if (worker?.state === "redundant") reject(new Error("Offline bestanden ontbreken.")); }
        worker?.addEventListener("statechange", verify);
        verify();
      })
    ]);
    offlineState.textContent = "Offline klaar · na installatie speel je verder via het icoon.";
    if (installedMode.matches || navigator.standalone === true) offlineState.textContent = "Offline klaar · je save blijft op dit toestel.";
  } catch {
    offlineState.textContent = "Offline voorbereiden is mislukt. Open de pagina opnieuw met internet.";
  } finally { clearTimeout(timeout); }
}

element("update").onclick = async () => {
  if (!await keepProgress()) return;
  requestReload = true;
  registration?.waiting?.postMessage({ type: "ACTIVATE" });
};
navigator.serviceWorker?.addEventListener("controllerchange", () => {
  if (requestReload) location.reload();
});

const tracks = ["theme", "depth", "central"];
const sounds = new Map();
let audio, audioTrack, trackSource, musicGain, effectsGain;
function unlockAudio() {
  if (!audio) {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) return;
    try {
      audio = new Audio();
      musicGain = audio.createGain();
      effectsGain = audio.createGain();
      musicGain.connect(audio.destination);
      effectsGain.connect(audio.destination);
    } catch { audio = undefined; }
  }
  audio?.resume().catch(() => {});
}
function sound(name) {
  if (!sounds.has(name)) sounds.set(name, fetch("./assets/" + name + ".wav")
    .then(response => { if (!response.ok) throw new Error("Audio"); return response.arrayBuffer(); })
    .then(data => audio.decodeAudioData(data))
    .catch(() => { sounds.delete(name); return null; }));
  return sounds.get(name);
}
function syncAudio(effect) {
  if (!audio) return;
  const [music, effects] = engine.settings().split("/").map(Number);
  musicGain.gain.value = music / 4 * .42;
  effectsGain.gain.value = effects / 4 * .66;
  const choice = music && active && !document.hidden ? tracks[engine.musicTrack()] : undefined;
  if (choice !== audioTrack) {
    audioTrack = choice;
    trackSource?.stop();
    trackSource = undefined;
    if (choice) sound(choice).then(buffer => {
      if (!buffer || audioTrack !== choice || trackSource) return;
      trackSource = audio.createBufferSource();
      trackSource.buffer = buffer;
      trackSource.loop = true;
      trackSource.connect(musicGain);
      trackSource.start();
    }).catch(() => {});
  }
  if (effects && effect && !document.hidden) sound("fx-" + effect).then(buffer => {
    if (!buffer) return;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(effectsGain);
    source.start();
  }).catch(() => {});
}

const controlLabels = {
  FIELD: "A praten of gebruiken · B menu",
  CINEMA: "A volgende dialoog · B scène overslaan",
  PUZZLE: "A bedienen · B terug",
  BATTLE: "A bevestigen · B terug"
};
let labels = "";
function refreshTargets() {
  if (!details.open) return;
  const items = Array.from({ length: engine.targetCount() }, (_, index) =>
    [engine.targetLabel(index), engine.targetClickable(index)]);
  const key = JSON.stringify(items);
  if (key === labels) return;
  labels = key;
  const container = element("semantic-targets");
  const focused = container.contains(document.activeElement) ? document.activeElement.dataset.target : undefined;
  container.replaceChildren(...items.map(([label, clickable], index) => {
    const item = document.createElement(clickable ? "button" : "p");
    item.textContent = label;
    if (clickable) {
      item.dataset.target = index;
      item.onclick = () => act(() => engine.activate(index));
    }
    return item;
  }));
  if (focused !== undefined) (container.querySelector(`[data-target="${focused}"]`) || details.querySelector("summary")).focus();
}
function refresh() {
  engine.frame();
  const status = engine.status();
  game.dataset.screen = status;
  element("controls-hint").textContent = controlLabels[status] || "A kiezen · B terug";
  refreshTargets();
}
function act(change) {
  if (!active || !engine || importing) return;
  const before = engine.location();
  change();
  if (before !== engine.location()) stopHold();
  const effect = engine.effect();
  keepProgress(effect === "save");
  syncAudio(effect);
  refresh();
}
function start() {
  unlockAudio();
  navigator.storage?.persist?.().catch(() => {});
  active = true;
  welcome.hidden = true;
  game.hidden = false;
  play.textContent = "Terug naar het spel";
  syncAudio();
  refresh();
  game.querySelector(".button-a").focus({ preventScroll: true });
}
play.onclick = start;
element("install-open").onclick = () => {
  active = false;
  stopHold();
  game.hidden = true;
  welcome.hidden = false;
  syncAudio();
  element("install-instructions").scrollIntoView({ block: "nearest" });
};
element("save-open").onclick = () => {
  savePanel.hidden = !savePanel.hidden;
  if (!savePanel.hidden) savePanel.scrollIntoView({ block: "nearest" });
};
element("save-export").onclick = exportSave;
element("save-import").onclick = () => element("save-file").click();
element("save-file").onchange = event => {
  const file = event.target.files[0];
  if (file) importSave(file);
  event.target.value = "";
};
details.addEventListener("toggle", refreshTargets);

let holdTimer, holdPointer;
function stopHold() {
  clearTimeout(holdTimer);
  holdPointer = undefined;
}
for (const button of game.querySelectorAll("[data-key]")) {
  const key = Number(button.dataset.key);
  button.addEventListener("click", event => {
    if (key >= 4 || event.detail === 0) act(() => engine.key(key));
  });
  if (key >= 4) continue;
  button.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    stopHold();
    holdPointer = event.pointerId;
    button.setPointerCapture(event.pointerId);
    act(() => engine.key(key));
    function repeat() {
      if (holdPointer !== event.pointerId || !engine.canRepeat()) return;
      act(() => engine.key(key));
      holdTimer = setTimeout(repeat, 135);
    }
    holdTimer = setTimeout(repeat, 275);
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(event, e => { if (e.pointerId === holdPointer) stopHold(); });
  }
}
screen.addEventListener("pointerup", event => {
  if (!event.isPrimary || event.button !== 0) return;
  const bounds = screen.getBoundingClientRect();
  act(() => engine.tap((event.clientX - bounds.left) * 256 / bounds.width,
    (event.clientY - bounds.top) * 318 / bounds.height));
});
const keys = new Map(Object.entries({
  ArrowUp: 0, w: 0, ArrowRight: 1, d: 1, ArrowDown: 2, s: 2, ArrowLeft: 3, a: 3,
  Enter: 4, z: 4, Escape: 5, x: 5
}));
addEventListener("keydown", event => {
  const key = keys.get(event.key) ?? keys.get(event.key.toLowerCase());
  if (!active || key === undefined || event.ctrlKey || event.metaKey || event.altKey
    || !savePanel.hidden || event.target.closest?.("input,textarea,select,summary,[contenteditable]")
    || event.key === "Enter" && event.target.closest?.("button")
    || event.repeat && (key >= 4 || !engine.canRepeat())) return;
  event.preventDefault();
  act(() => engine.key(key));
});
addEventListener("resize", stopHold);
addEventListener("blur", stopHold);
document.addEventListener("visibilitychange", () => {
  stopHold();
  if (engine) syncAudio();
});
let lastFrame = 0;
function animate(now) {
  if (active && !document.hidden && now - lastFrame >= (engine?.battleAnimating?.() ? 31 : 85)) {
    lastFrame = now;
    refresh();
  }
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

async function boot() {
  syncInstall();
  offlineSetup();
  try {
    const [module, saved] = await Promise.all([import("./engine.js"), loadStorage()]);
    engine = module;
    record = {
      main: typeof saved?.main === "string" ? saved.main : "",
      reserve: typeof saved?.reserve === "string" ? saved.reserve : "",
      settings: typeof saved?.settings === "string" ? saved.settings
        : matchMedia("(prefers-reduced-motion: reduce)").matches ? "2/3/true/true" : empty.settings
    };
    engine.boot(record.main, record.reserve, record.settings);
    const restored = engine.checkpoint();
    if (restored !== record.main) await storeSave({ main: restored, reserve: restored, settings: engine.settings() });
    saveState.textContent ||= restored ? "Voortgang lokaal bewaard." : "Je voortgang wordt automatisch bewaard zodra je een Diestroyer kiest.";
    play.disabled = false;
    element("save-open").disabled = false;
  } catch (error) {
    console.error(error);
    const box = element("game-error");
    box.hidden = false;
    box.textContent = "Retrovolt kon niet starten. Open de pagina opnieuw met internet om de spelbestanden te laden.";
  }
}
boot();
