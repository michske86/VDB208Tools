const element = id => document.getElementById(id);
const welcome = element("welcome");
const game = element("game");
const screen = element("screen");
const ctx = screen.getContext("2d", { alpha: false });
const savePanel = element("save-panel");
const saveState = element("save-state");
const gameState = element("game-state");
const play = element("play");
const offlineState = element("offline-state");
const installedMode = matchMedia("(display-mode: standalone)");
const isInstalled = () => installedMode.matches || navigator.standalone === true;
const palettes = new Map();
const portraits = new Map();
const font = (size, bold) => `${bold ? 700 : 400} ${size}px ui-monospace, Menlo, Consolas, monospace`;
let renderScale = 2;
function fitScreen() {
  const width = screen.clientWidth;
  if (!width) return;
  const next = Math.max(2, Math.min(5, Math.ceil(width * devicePixelRatio / 256)));
  if (next === renderScale) return;
  renderScale = next;
  screen.width = 256 * renderScale;
  screen.height = 318 * renderScale;
}
new ResizeObserver(fitScreen).observe(screen);
function color(rgb) {
  if (!palettes.has(rgb)) {
    const alpha = rgb >>> 24;
    palettes.set(rgb, "#" + (rgb & 0xffffff).toString(16).padStart(6, "0")
      + (alpha === 255 ? "" : alpha.toString(16).padStart(2, "0")));
  }
  return palettes.get(rgb);
}
globalThis.retrovoltGraphics = {
  ctx,
  begin() { ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0); ctx.imageSmoothingEnabled = false; },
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

const empty = { main: "", reserve: "", settings: "2/3/true/false", revision: 0 };
const storageKey = "diestroyers-expeditie-retrovolt-web";
let record = empty;
let engine, storage, lastFailed, pendingInstall, registration;
let saving = Promise.resolve(true);
let active = false;
let importing = false;
let requestReload = false;
let noticeTimer;

function showNotice(message, error = false) {
  clearTimeout(noticeTimer);
  gameState.toggleAttribute("data-error", error);
  gameState.textContent = message;
  if (!error) noticeTimer = setTimeout(() => { gameState.textContent = ""; }, 3400);
}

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
  let immediate = null;
  try { immediate = JSON.parse(localStorage.getItem(storageKey) || "null"); }
  catch { /* IndexedDB is still available in some storage configurations. */ }
  try {
    storage = await openStorage();
    const stored = await storage.read();
    if (immediate?.main && (immediate.revision || 0) > (stored?.revision || 0)) return immediate;
    return stored || immediate;
  } catch {
    storage = undefined;
    return immediate;
  }
}

function storeSave(draft, notify = false) {
  const next = { ...draft, revision: Math.max(Date.now(), (record.revision || 0) + 1) };
  let mirrored = false;
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    mirrored = true;
  } catch { /* IndexedDB can still save progress. */ }
  record = next;
  engine.savePending(true);
  saving = saving.then(async () => {
    try {
      if (storage) {
        try { await storage.write(next); }
        catch (error) { if (!mirrored) throw error; }
      } else if (!mirrored) throw new Error("Lokale opslag is niet beschikbaar.");
      lastFailed = undefined;
      if (record === next) {
        engine.savePending(false);
        if (gameState.hasAttribute("data-error")) showNotice("");
      }
      if (notify) engine.saved();
      saveState.textContent = next.main ? "Voortgang lokaal bewaard." : "Je voortgang wordt automatisch bewaard zodra je een Diestroyer kiest.";
      return true;
    } catch {
      lastFailed = next;
      saveState.textContent = "Opslaan is mislukt. Exporteer je voortgang via Back-up.";
      showNotice(saveState.textContent, true);
      return false;
    }
  });
  return saving;
}

function keepProgress(notify = false, force = false) {
  const main = engine.checkpoint();
  const settings = engine.settings();
  const reset = engine.consumedReset();
  if (!force && !reset && main === record.main && settings === record.settings && lastFailed !== record) return saving;
  const reserve = reset ? "" : record.main && record.main !== main ? record.main : record.reserve;
  return storeSave({ main, reserve, settings }, notify);
}

async function saveNow() {
  if (importing) return;
  if (!engine.checkpoint()) {
    showNotice("Kies eerst een Diestroyer om voortgang op te slaan.");
    return;
  }
  if (await keepProgress(true, true)) showNotice("Voortgang lokaal bewaard.");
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
  saveState.textContent = "Je back-up is gedownload. Bewaar dit bestand als je later op een ander toestel wilt verder spelen.";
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
    savePanel.close();
    showNotice(saveState.textContent);
    syncAudio();
    if (active) refresh();
  } finally { importing = false; }
}

function syncInstall() {
  const standalone = isInstalled();
  element("install-instructions").hidden = standalone;
  element("install-open").hidden = standalone;
  element("install-native").hidden = standalone || !pendingInstall;
  if (!active) {
    welcome.hidden = standalone;
    if (standalone && !play.disabled) showGame();
  }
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
  const firstPreparation = isInstalled() && !navigator.serviceWorker.controller;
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
    if (isInstalled()) {
      offlineState.textContent = "Offline klaar · je save blijft op dit toestel.";
      if (firstPreparation && !gameState.textContent) showNotice("Retrovolt is klaar om offline te spelen.");
    }
  } catch {
    offlineState.textContent = "De offline bestanden konden niet worden geladen. Open de pagina opnieuw met internet.";
    if (isInstalled() && !gameState.textContent) showNotice(offlineState.textContent, true);
  } finally { clearTimeout(timeout); }
}

element("update").onclick = async () => {
  if (!engine || !registration?.waiting) return;
  if (!await keepProgress()) return;
  requestReload = true;
  registration?.waiting?.postMessage({ type: "ACTIVATE" });
};
navigator.serviceWorker?.addEventListener("controllerchange", () => {
  if (requestReload) location.reload();
});

const tracks = ["theme", ...Array.from({ length: 12 }, (_, i) => "route-" + String(i).padStart(2, "0"))];
const sounds = new Map();
let audio, audioTrack, trackSource, trackEnvelope, musicGain, effectsGain;
let persistenceRequested = false;
function onPlayerGesture() {
  if (!audio || audio.state !== "running") unlockAudio();
  if (!persistenceRequested) {
    persistenceRequested = true;
    navigator.storage?.persist?.().catch(() => {});
  }
}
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
    const now = audio.currentTime;
    if (trackSource) {
      trackEnvelope.gain.cancelScheduledValues(now);
      trackEnvelope.gain.setTargetAtTime(0, now, .11);
      trackSource.stop(now + .42);
    }
    audioTrack = choice;
    trackSource = undefined;
    if (choice) sound(choice).then(buffer => {
      if (!buffer || audioTrack !== choice || trackSource) return;
      trackSource = audio.createBufferSource();
      trackSource.buffer = buffer;
      trackSource.loop = true;
      trackEnvelope = audio.createGain();
      trackEnvelope.gain.setValueAtTime(0, audio.currentTime);
      trackEnvelope.gain.linearRampToValueAtTime(1, audio.currentTime + .45);
      trackSource.connect(trackEnvelope);
      trackEnvelope.connect(musicGain);
      trackSource.start();
      for (const name of tracks) if (name !== choice && name !== "theme") sounds.delete(name);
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
  CINEMA: "A verder · B scène overslaan",
  TALK: "A verder",
  PUZZLE: "A bedienen · B hulp en opties",
  VISTA: "A verkennen",
  BATTLE: "A kiezen · B terugtrekken"
};
function refresh() {
  engine.frame();
  const status = engine.status();
  game.dataset.screen = status;
  element("controls-hint").textContent = controlLabels[status] || "A kiezen · B terug";
}
function act(change) {
  if (!active || !engine || importing) return;
  onPlayerGesture();
  const before = engine.location();
  change();
  if (before !== engine.location()) stopHold();
  const effect = engine.effect();
  keepProgress(effect === "save");
  syncAudio(effect);
  refresh();
}
function showGame() {
  active = true;
  welcome.hidden = true;
  game.hidden = false;
  play.textContent = "Terug naar het spel";
  syncAudio();
  refresh();
}
play.onclick = () => {
  onPlayerGesture();
  showGame();
  game.querySelector(".button-a").focus({ preventScroll: true });
};
element("install-open").onclick = () => {
  active = false;
  stopHold();
  game.hidden = true;
  welcome.hidden = false;
  syncAudio();
  element("install-instructions").scrollIntoView({ block: "nearest" });
};
element("save-now").onclick = saveNow;
element("save-open").onclick = () => {
  stopHold();
  savePanel.showModal();
};
savePanel.addEventListener("click", event => {
  const box = savePanel.getBoundingClientRect();
  if (event.target === savePanel
    && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)) {
    savePanel.close();
  }
});
element("save-export").onclick = exportSave;
element("save-import").onclick = () => element("save-file").click();
element("save-file").onchange = event => {
  const file = event.target.files[0];
  if (file) importSave(file);
  event.target.value = "";
};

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
    || savePanel.open || event.target.closest?.("input,textarea,select,[contenteditable]")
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
    element("save-now").disabled = false;
    element("save-open").disabled = false;
    syncInstall();
  } catch (error) {
    console.error(error);
    const box = element("game-error");
    box.hidden = false;
    box.textContent = "Retrovolt kon niet starten. Open de pagina opnieuw met internet om de spelbestanden te laden.";
  }
}
boot();
