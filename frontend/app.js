// configuracion central de trazos en canvas, velocidad de giro y ritmo boiled
const LINE_WIDTH_CANVAS = 4.5;
const TURNTABLE_BASE_SPEED = 0.0055;
const TURNTABLE_ENERGY_BOOST = 0.004;
const BOIL_INTERVAL_MS = 250;
const DEFAULT_ACCENT_RGB = [29, 138, 57];

// estado principal de barbiplayer
const state = {
  queue: [],
  library: [],
  localTracks: [],
  currentTrackId: null,
  isPlaying: false,
  isSeeking: false,
  coverImage: null,
  coverLoaded: false,
  turntableImage: null,
  turntableImageLoaded: false,
  turntableAngle: 0,
  turntableSpeed: 0,
  smoothBass: 0,
  bassKick: 0,
  smoothEnergy: 0,
  boilStep: 1,
  danceGifs: [],
  danceIndex: 0,
  pendingDeleteId: null,
  deleteTimer: null,
  confirmClearAll: false,
  clearAllTimer: null,
  theme: "light",
  dominantRgb: DEFAULT_ACCENT_RGB,
  canvasBg: "#fffdf7",
  canvasHalo: "rgba(140, 198, 26, 0.14)",
};

// referencias del dom
const dom = {
  appShell: document.getElementById("app-shell"),
  boilTurbulence: document.getElementById("boil-turbulence"),
  danceBg: document.getElementById("dance-bg"),
  downloadForm: document.getElementById("download-form"),
  urlInput: document.getElementById("url-input"),
  downloadBtn: document.getElementById("download-btn"),
  formFeedback: document.getElementById("form-feedback"),
  queueCount: document.getElementById("queue-count"),
  queueList: document.getElementById("queue-list"),
  clearFailedBtn: document.getElementById("clear-failed-btn"),
  clearDoneBtn: document.getElementById("clear-done-btn"),
  clearAllBtn: document.getElementById("clear-all-btn"),
  menuBtn: document.getElementById("menu-btn"),
  themeToggleBtn: document.getElementById("theme-toggle-btn"),
  themeMoonIcon: document.getElementById("theme-moon-icon"),
  themeSunIcon: document.getElementById("theme-sun-icon"),
  queueToggleBtn: document.getElementById("queue-toggle-btn"),
  libraryView: document.getElementById("library-view"),
  libraryList: document.getElementById("library-list"),
  emptyOverlay: document.getElementById("empty-overlay"),
  emptyLocalBtn: document.getElementById("empty-local-btn"),
  libraryLocalBtn: document.getElementById("library-local-btn"),
  localFileInput: document.getElementById("local-file-input"),
  visualizerWrap: document.getElementById("visualizer-wrap"),
  visualizerCoverBg: document.getElementById("visualizer-cover-bg"),
  canvas: document.getElementById("visualizer-canvas"),
  audio: document.getElementById("audio-player"),
  trackTitleMarquee: document.getElementById("track-title-marquee"),
  trackTitle: document.getElementById("track-title"),
  trackArtist: document.getElementById("track-artist"),
  progressBar: document.getElementById("progress-bar"),
  currentTime: document.getElementById("current-time"),
  totalTime: document.getElementById("total-time"),
  prevBtn: document.getElementById("prev-btn"),
  playBtn: document.getElementById("play-btn"),
  nextBtn: document.getElementById("next-btn"),
  playIcon: document.getElementById("play-icon"),
  pauseIcon: document.getElementById("pause-icon"),
};

// contexto de web audio api (se inicia con el primer gesto del usuario)
let audioCtx = null;
let analyser = null;
let freqData = null;
let timeData = null;

// etiquetas en espanol para los estados de queue.json
const STATUS_LABELS = {
  pending: "pendiente",
  downloading: "descargando",
  done: "listo",
  error: "error",
};

// svg estatico de morrocoya bailando cuando aun no hay gifs en assets/dances
const FALLBACK_DANCE_URL = "/assets/dances/morrocoya_dance.svg";

// anima el filtro svg boiled a un ritmo mas lento y comodo a la vista
function startBoilFilter() {
  let seed = 1;
  setInterval(() => {
    seed = (seed % 6) + 1;
    state.boilStep = seed;
    if (dom.boilTurbulence) {
      dom.boilTurbulence.setAttribute("seed", String(seed));
    }
  }, BOIL_INTERVAL_MS);
}

// carga el arte png del tocadiscos sin referencias a svg inexistentes
function loadTurntableArtwork() {
  const img = new Image();
  img.onload = () => {
    state.turntableImage = img;
    state.turntableImageLoaded = true;
  };
  img.onerror = () => {
    state.turntableImage = null;
    state.turntableImageLoaded = false;
  };
  img.src = "/assets/turntable_morrocoya.png";
}

// ============================================================
// tema claro / oscuro y color ambiental desde la caratula
// ============================================================

function mixRgb(rgbA, rgbB, ratioB) {
  const ratioA = 1 - ratioB;
  return [
    Math.round(rgbA[0] * ratioA + rgbB[0] * ratioB),
    Math.round(rgbA[1] * ratioA + rgbB[1] * ratioB),
    Math.round(rgbA[2] * ratioA + rgbB[2] * ratioB),
  ];
}

function rgbToCss(rgb, alpha = 1) {
  if (alpha < 1) {
    return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
  }
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function extractDominantColor(img) {
  // extrae el color dominante usando un canvas offscreen pequeno con fallback seguro
  try {
    const sampleSize = 24;
    const offscreen = document.createElement("canvas");
    offscreen.width = sampleSize;
    offscreen.height = sampleSize;
    const offCtx = offscreen.getContext("2d", { willReadFrequently: true });
    offCtx.drawImage(img, 0, 0, sampleSize, sampleSize);

    const { data } = offCtx.getImageData(0, 0, sampleSize, sampleSize);
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let weightSum = 0;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 140) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
      // prioriza colores vivos pero sin descartar portadas sobrias
      const weight = 0.35 + sat * 1.65;
      rSum += r * weight;
      gSum += g * weight;
      bSum += b * weight;
      weightSum += weight;
    }

    if (weightSum > 0) {
      return [
        Math.round(rSum / weightSum),
        Math.round(gSum / weightSum),
        Math.round(bSum / weightSum),
      ];
    }
  } catch {
    // si falla por cors o imagen invalida usa el verde base
  }
  return DEFAULT_ACCENT_RGB;
}

function boostSaturation(rgb, factor = 1.2) {
  // sube ligeramente la saturacion sin volver el color estridente
  const avg = (rgb[0] + rgb[1] + rgb[2]) / 3;
  return rgb.map((channel) =>
    Math.max(0, Math.min(255, Math.round(avg + (channel - avg) * factor)))
  );
}

function applyAmbientTheme(rgb = state.dominantRgb) {
  state.dominantRgb = rgb || DEFAULT_ACCENT_RGB;
  const vividRgb = boostSaturation(state.dominantRgb, 1.22);
  const isDark = state.theme === "dark";

  if (isDark) {
    // mezcla suave hacia verde-carbon oscuro con un toque mas visible
    const darkBase = [21, 30, 23];
    const tint = mixRgb(vividRgb, darkBase, 0.74);
    const cardTint = mixRgb(vividRgb, [27, 37, 29], 0.8);
    document.documentElement.style.setProperty("--ambient-tint", rgbToCss(tint));
    document.documentElement.style.setProperty("--ambient-glow", rgbToCss(vividRgb, 0.3));
    document.documentElement.style.setProperty("--canvas-bg", rgbToCss(cardTint));
    state.canvasBg = rgbToCss(cardTint);
    state.canvasHalo = rgbToCss(vividRgb, 0.24);
  } else {
    // mezcla pastel cozy ligeramente mas rica y notoria
    const lightBase = [244, 246, 236];
    const tint = mixRgb(vividRgb, lightBase, 0.72);
    const cardTint = mixRgb(vividRgb, [252, 253, 246], 0.8);
    document.documentElement.style.setProperty("--ambient-tint", rgbToCss(tint));
    document.documentElement.style.setProperty("--ambient-glow", rgbToCss(vividRgb, 0.28));
    document.documentElement.style.setProperty("--canvas-bg", rgbToCss(cardTint));
    state.canvasBg = rgbToCss(cardTint);
    state.canvasHalo = rgbToCss(vividRgb, 0.22);
  }
}

function setVisualizerCoverBackground(url) {
  if (!dom.visualizerCoverBg) return;
  if (url) {
    dom.visualizerCoverBg.style.backgroundImage = `url("${url}")`;
    dom.visualizerCoverBg.classList.add("has-cover");
  } else {
    dom.visualizerCoverBg.classList.remove("has-cover");
    dom.visualizerCoverBg.style.backgroundImage = "";
  }
}

function setTheme(theme) {
  state.theme = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", state.theme);
  dom.themeMoonIcon.hidden = state.theme === "dark";
  dom.themeSunIcon.hidden = state.theme !== "dark";
  dom.themeToggleBtn.title = state.theme === "dark" ? "Modo claro" : "Modo oscuro";
  try {
    localStorage.setItem("barbiplayer-theme", state.theme);
  } catch {
    // ignora si localstorage no esta disponible
  }
  applyAmbientTheme(state.dominantRgb);
}

function initTheme() {
  let saved = "light";
  try {
    saved = localStorage.getItem("barbiplayer-theme") || "light";
  } catch {
    saved = "light";
  }
  setTheme(saved);
}

// ============================================================
// marquesina / scroll horizontal del titulo
// ============================================================

function updateTitleMarquee() {
  const container = dom.trackTitleMarquee;
  const titleEl = dom.trackTitle;
  if (!container || !titleEl) return;

  // reinicia estado antes de medir el ancho real
  container.classList.remove("is-overflowing");
  titleEl.style.removeProperty("--marquee-offset");
  titleEl.style.removeProperty("--marquee-duration");

  const overflow = titleEl.scrollWidth - container.clientWidth;
  if (overflow > 6) {
    const offset = -(overflow + 24);
    const duration = Math.max(7, Math.min(20, 4.5 + overflow / 26));
    titleEl.style.setProperty("--marquee-offset", `${offset}px`);
    titleEl.style.setProperty("--marquee-duration", `${duration.toFixed(1)}s`);
    container.classList.add("is-overflowing");
  }
}

// ============================================================
// fondo en cuadricula animada por cancion
// ============================================================

async function fetchDanceGifs() {
  try {
    const res = await fetch("/api/dances");
    if (!res.ok) return;
    const gifs = await res.json();
    if (Array.isArray(gifs)) {
      state.danceGifs = gifs;
    }
  } catch {
    state.danceGifs = [];
  }
  applyDanceBackground();
}

function applyDanceBackground() {
  if (!dom.danceBg) return;

  if (state.danceGifs.length > 0) {
    const gifUrl = state.danceGifs[state.danceIndex % state.danceGifs.length];
    const probe = new Image();
    probe.onload = () => {
      dom.danceBg.style.backgroundImage = `url("${gifUrl}")`;
    };
    probe.onerror = () => {
      dom.danceBg.style.backgroundImage = `url("${FALLBACK_DANCE_URL}")`;
    };
    probe.src = gifUrl;
    return;
  }

  dom.danceBg.style.backgroundImage = `url("${FALLBACK_DANCE_URL}")`;
}

function advanceDanceBackground() {
  state.danceIndex += 1;
  applyDanceBackground();
}

function getAllTracks() {
  return [...state.library, ...state.localTracks];
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function shortenUrl(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.pathname}`.slice(0, 36);
  } catch {
    return url.slice(0, 36);
  }
}

function setFeedback(text, isError = false) {
  dom.formFeedback.textContent = text;
  dom.formFeedback.classList.toggle("is-error", isError);
}

// ============================================================
// comunicacion con el backend flask (cola y biblioteca)
// ============================================================

async function fetchQueue() {
  try {
    const res = await fetch("/api/queue");
    if (!res.ok) return;
    state.queue = await res.json();
    renderQueue();
  } catch {
    // ignora errores momentaneos si el servidor aun no responde
  }
}

async function fetchLibrary() {
  try {
    const res = await fetch("/api/library");
    if (!res.ok) return;
    state.library = await res.json();
    renderLibrary();
    renderQueue();
    updateEmptyState();

    if (!state.currentTrackId && state.library.length > 0) {
      loadTrack(state.library[0], false);
    }
  } catch {
    // ignora errores momentaneos de red local
  }
}

async function submitDownload(event) {
  event.preventDefault();
  const url = dom.urlInput.value.trim();
  if (!url) return;

  dom.downloadBtn.disabled = true;
  setFeedback("enviando a la cola...");

  try {
    const res = await fetch("/api/queue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedback(data.error || "no se pudo agregar el link", true);
    } else {
      dom.urlInput.value = "";
      setFeedback("agregado a descargas");
      await fetchQueue();
    }
  } catch {
    setFeedback("error de conexion con server.py", true);
  } finally {
    dom.downloadBtn.disabled = false;
  }
}

async function removeQueueItem(itemId) {
  try {
    const res = await fetch(`/api/queue/${encodeURIComponent(itemId)}`, {
      method: "DELETE",
    });
    if (!res.ok) return;
    state.queue = state.queue.filter((item) => item.id !== itemId);
    renderQueue();
  } catch {
    setFeedback("no se pudo quitar de la lista", true);
  }
}

function resetClearAllConfirm() {
  state.confirmClearAll = false;
  if (state.clearAllTimer) {
    clearTimeout(state.clearAllTimer);
    state.clearAllTimer = null;
  }
  dom.clearAllBtn.textContent = "Limpiar todo";
  dom.clearAllBtn.classList.remove("is-confirming");
}

async function clearQueueByScope(scope) {
  if (scope === "all" && !state.confirmClearAll) {
    state.confirmClearAll = true;
    dom.clearAllBtn.textContent = "Confirmar?";
    dom.clearAllBtn.classList.add("is-confirming");
    state.clearAllTimer = setTimeout(resetClearAllConfirm, 3000);
    return;
  }

  if (scope === "all") {
    resetClearAllConfirm();
  }

  try {
    const res = await fetch(`/api/queue?scope=${encodeURIComponent(scope)}`, {
      method: "DELETE",
    });
    if (!res.ok) return;
    const updatedQueue = await res.json();
    if (Array.isArray(updatedQueue)) {
      state.queue = updatedQueue;
      renderQueue();
    } else {
      await fetchQueue();
    }
  } catch {
    setFeedback("error al limpiar la lista", true);
  }
}

function clearPendingDelete() {
  state.pendingDeleteId = null;
  if (state.deleteTimer) {
    clearTimeout(state.deleteTimer);
    state.deleteTimer = null;
  }
}

async function handleDeleteTrack(track) {
  // confirmacion rapida en dos clics sin usar alerts nativos
  if (state.pendingDeleteId !== track.id) {
    clearPendingDelete();
    state.pendingDeleteId = track.id;
    renderLibrary();

    state.deleteTimer = setTimeout(() => {
      clearPendingDelete();
      renderLibrary();
    }, 3000);
    return;
  }

  clearPendingDelete();

  if (track.id.startsWith("local-")) {
    URL.revokeObjectURL(track.audio_url);
    state.localTracks = state.localTracks.filter((item) => item.id !== track.id);
  } else {
    try {
      const res = await fetch(`/api/library/${encodeURIComponent(track.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) return;
      state.library = state.library.filter((item) => item.id !== track.id);
    } catch {
      return;
    }
  }

  if (state.currentTrackId === track.id) {
    const remaining = getAllTracks();
    if (remaining.length > 0) {
      loadTrack(remaining[0], false);
    } else {
      resetPlayer();
    }
  }

  renderLibrary();
  updateEmptyState();
}

// ============================================================
// renderizado de descargas y biblioteca
// ============================================================

function createRemoveIconSvg() {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("aria-hidden", "true");

  const line1 = document.createElementNS(svgNS, "line");
  line1.setAttribute("x1", "3");
  line1.setAttribute("y1", "3");
  line1.setAttribute("x2", "13");
  line1.setAttribute("y2", "13");
  line1.setAttribute("stroke", "currentColor");
  line1.setAttribute("stroke-width", "2.6");
  line1.setAttribute("stroke-linecap", "round");

  const line2 = document.createElementNS(svgNS, "line");
  line2.setAttribute("x1", "13");
  line2.setAttribute("y1", "3");
  line2.setAttribute("x2", "3");
  line2.setAttribute("y2", "13");
  line2.setAttribute("stroke", "currentColor");
  line2.setAttribute("stroke-width", "2.6");
  line2.setAttribute("stroke-linecap", "round");

  svg.appendChild(line1);
  svg.appendChild(line2);
  return svg;
}

function renderQueue() {
  dom.queueCount.textContent = String(state.queue.length);

  if (state.queue.length === 0) {
    dom.queueList.innerHTML = '<p class="empty-hint">No hay descargas en cola.</p>';
    return;
  }

  const items = [...state.queue].reverse();
  dom.queueList.innerHTML = "";

  items.forEach((item) => {
    const status = item.status || "pending";
    const label = STATUS_LABELS[status] || status;
    const displayTitle = item.title || shortenUrl(item.url || "sin url");
    const isPlayable = status === "done";

    const card = document.createElement("div");
    card.className = `queue-card${isPlayable ? " is-clickable" : ""}`;

    const mainEl = document.createElement(isPlayable ? "button" : "div");
    mainEl.className = "queue-card-main";
    if (isPlayable) {
      mainEl.type = "button";
      mainEl.title = "Reproducir esta cancion";
      mainEl.addEventListener("click", () => {
        const track = getAllTracks().find((t) => t.id === item.id);
        if (track) {
          loadTrack(track, true);
        }
      });
    }

    const thumb = document.createElement("div");
    thumb.className = "queue-thumb";

    // muestra la caratula de la cancion o un placeholder limpio de morrocoya
    const matchingTrack = state.library.find((t) => t.id === item.id);
    const coverUrl = item.cover_url || (matchingTrack && matchingTrack.cover_url) || "";
    const thumbImg = document.createElement("img");
    thumbImg.alt = "";
    if (coverUrl) {
      thumbImg.className = "queue-thumb-img";
      thumbImg.src = coverUrl;
      thumbImg.onerror = () => {
        thumbImg.className = "queue-thumb-placeholder";
        thumbImg.src = FALLBACK_DANCE_URL;
      };
    } else {
      thumbImg.className = "queue-thumb-placeholder";
      thumbImg.src = FALLBACK_DANCE_URL;
    }
    thumb.appendChild(thumbImg);

    const body = document.createElement("div");
    body.className = "queue-card-body";

    const titleEl = document.createElement("p");
    titleEl.className = "queue-card-title";
    titleEl.textContent = displayTitle;
    titleEl.title = displayTitle;

    const metaEl = document.createElement("div");
    metaEl.className = "queue-card-meta";

    const pill = document.createElement("span");
    pill.className = `status-pill status-${status}`;
    pill.textContent = label;
    metaEl.appendChild(pill);

    body.appendChild(titleEl);
    body.appendChild(metaEl);

    if (status === "error" && item.error) {
      const errEl = document.createElement("p");
      errEl.className = "queue-error-text";
      errEl.textContent = item.error;
      errEl.title = item.error;
      body.appendChild(errEl);
    }

    mainEl.appendChild(thumb);
    mainEl.appendChild(body);

    // boton individual para quitar la descarga de la lista
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "queue-remove-btn";
    removeBtn.setAttribute("aria-label", "Quitar descarga de la lista");
    removeBtn.title = "Quitar de la lista";
    removeBtn.appendChild(createRemoveIconSvg());
    removeBtn.addEventListener("click", () => removeQueueItem(item.id));

    card.appendChild(mainEl);
    card.appendChild(removeBtn);
    dom.queueList.appendChild(card);
  });
}

function renderLibrary() {
  const tracks = getAllTracks();
  if (tracks.length === 0) {
    dom.libraryList.innerHTML = '<p class="empty-hint">Todavia no hay canciones descargadas.</p>';
    return;
  }

  dom.libraryList.innerHTML = "";
  tracks.forEach((track) => {
    const row = document.createElement("div");
    row.className = `library-item${track.id === state.currentTrackId ? " is-playing" : ""}`;

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "library-play-btn";
    playBtn.addEventListener("click", () => {
      clearPendingDelete();
      loadTrack(track, true);
      setLibraryVisible(false);
    });

    if (track.cover_url) {
      const img = document.createElement("img");
      img.className = "library-cover";
      img.src = track.cover_url;
      img.alt = "";
      playBtn.appendChild(img);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "library-cover";
      placeholder.textContent = "MP3";
      playBtn.appendChild(placeholder);
    }

    const meta = document.createElement("div");
    meta.className = "library-meta";

    const title = document.createElement("p");
    title.className = "library-item-title";
    title.textContent = track.title || "Sin titulo";

    const artist = document.createElement("p");
    artist.className = "library-item-artist";
    artist.textContent = track.artist || "Desconocido";

    meta.appendChild(title);
    meta.appendChild(artist);

    const dur = document.createElement("span");
    dur.className = "library-duration";
    dur.textContent = track.duration ? formatTime(track.duration) : "--:--";

    playBtn.appendChild(meta);
    playBtn.appendChild(dur);

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    const isConfirming = state.pendingDeleteId === track.id;
    deleteBtn.className = `delete-track-btn${isConfirming ? " is-confirming" : ""}`;
    deleteBtn.textContent = isConfirming ? "confirmar?" : "x";
    deleteBtn.setAttribute("aria-label", "Eliminar cancion de la biblioteca");
    deleteBtn.title = isConfirming
      ? "Haz clic de nuevo para eliminar"
      : "Eliminar cancion de la biblioteca";
    deleteBtn.addEventListener("click", () => handleDeleteTrack(track));

    row.appendChild(playBtn);
    row.appendChild(deleteBtn);
    dom.libraryList.appendChild(row);
  });
}

function updateEmptyState() {
  const hasAny = getAllTracks().length > 0 || Boolean(state.currentTrackId);
  dom.emptyOverlay.hidden = hasAny;
}

function setLibraryVisible(visible) {
  dom.libraryView.classList.toggle("is-open", visible);
  dom.libraryView.setAttribute("aria-hidden", String(!visible));
  dom.menuBtn.classList.toggle("is-active", visible);
  dom.menuBtn.setAttribute("aria-expanded", String(visible));
  if (!visible) {
    clearPendingDelete();
  }
}

// ============================================================
// reproduccion y carga de mp3 local
// ============================================================

function ensureAudioGraph() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContextClass();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.8;
    freqData = new Uint8Array(analyser.frequencyBinCount);
    timeData = new Uint8Array(analyser.fftSize);

    const source = audioCtx.createMediaElementSource(dom.audio);
    source.connect(analyser);
    analyser.connect(audioCtx.destination);
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume();
  }
}

function loadCoverImage(url) {
  state.coverImage = null;
  state.coverLoaded = false;
  if (!url) {
    setVisualizerCoverBackground("");
    applyAmbientTheme(DEFAULT_ACCENT_RGB);
    return;
  }

  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    state.coverImage = img;
    state.coverLoaded = true;
    setVisualizerCoverBackground(url);
    applyAmbientTheme(extractDominantColor(img));
  };
  img.onerror = () => {
    state.coverImage = null;
    state.coverLoaded = false;
    setVisualizerCoverBackground("");
    applyAmbientTheme(DEFAULT_ACCENT_RGB);
  };
  img.src = url;
}

function resetPlayer() {
  dom.audio.pause();
  dom.audio.removeAttribute("src");
  dom.audio.load();
  state.currentTrackId = null;
  state.isPlaying = false;
  state.coverImage = null;
  state.coverLoaded = false;
  dom.trackTitle.textContent = "SIN REPRODUCCION";
  dom.trackArtist.textContent = "Pega un link o carga un mp3 local";
  dom.currentTime.textContent = "0:00";
  dom.totalTime.textContent = "0:00";
  dom.progressBar.value = 0;
  setVisualizerCoverBackground("");
  applyAmbientTheme(DEFAULT_ACCENT_RGB);
  updateTitleMarquee();
  syncPlayIcons();
  updateEmptyState();
}

function loadTrack(track, autoPlay = true) {
  const trackChanged = state.currentTrackId !== null && state.currentTrackId !== track.id;
  state.currentTrackId = track.id;
  dom.audio.src = track.audio_url;
  dom.trackTitle.textContent = (track.title || "SIN TITULO").toUpperCase();
  dom.trackArtist.textContent = track.artist || "Desconocido";
  dom.currentTime.textContent = "0:00";
  dom.totalTime.textContent = track.duration ? formatTime(track.duration) : "0:00";
  dom.progressBar.value = 0;

  loadCoverImage(track.cover_url || "");
  if (trackChanged) {
    advanceDanceBackground();
  }

  updateTitleMarquee();
  updateEmptyState();
  renderLibrary();

  if (autoPlay) {
    playCurrent();
  }
}

async function playCurrent() {
  const tracks = getAllTracks();
  if (!state.currentTrackId && tracks.length > 0) {
    loadTrack(tracks[0], false);
  }
  if (!dom.audio.src) return;

  ensureAudioGraph();
  try {
    await dom.audio.play();
  } catch {
    // el navegador puede bloquear reproduccion automatica sin gesto previo
  }
}

function togglePlayPause() {
  if (!dom.audio.src) {
    const tracks = getAllTracks();
    if (tracks.length > 0) {
      loadTrack(tracks[0], true);
    } else {
      dom.localFileInput.click();
    }
    return;
  }

  ensureAudioGraph();
  if (dom.audio.paused) {
    dom.audio.play();
  } else {
    dom.audio.pause();
  }
}

function stepTrack(offset) {
  const tracks = getAllTracks();
  if (tracks.length === 0) return;

  const currentIndex = tracks.findIndex((t) => t.id === state.currentTrackId);
  const nextIndex =
    currentIndex === -1
      ? 0
      : (currentIndex + offset + tracks.length) % tracks.length;
  loadTrack(tracks[nextIndex], true);
}

function handleLocalFile(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const objectUrl = URL.createObjectURL(file);
  const cleanName = file.name.replace(/\.[^/.]+$/, "");
  const localTrack = {
    id: `local-${Date.now()}`,
    title: cleanName,
    artist: "Archivo local",
    duration: 0,
    audio_url: objectUrl,
    cover_url: "",
  };

  state.localTracks.push(localTrack);
  loadTrack(localTrack, true);
  setLibraryVisible(false);
  dom.localFileInput.value = "";
}

function syncPlayIcons() {
  const playing = !dom.audio.paused;
  state.isPlaying = playing;
  dom.playIcon.hidden = playing;
  dom.pauseIcon.hidden = !playing;
}

// ============================================================
// visualizador canvas 2d: tocadiscos limpio sin wiggle + onda
// ============================================================

const ctx = dom.canvas.getContext("2d");

function resizeCanvas() {
  const rect = dom.visualizerWrap.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  const dpr = window.devicePixelRatio || 1;
  dom.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  dom.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawBackgroundWaveform(context, width, height, timestamp) {
  // onda de tiempo real que cruza horizontalmente detras del tocadiscos
  const cy = height / 2;
  const maxAmp = Math.min(height * 0.24, 70);
  const sampleCount = 72;

  context.save();
  context.beginPath();

  if (analyser && timeData && state.isPlaying) {
    analyser.getByteTimeDomainData(timeData);
    for (let i = 0; i < sampleCount; i += 1) {
      const t = i / (sampleCount - 1);
      const x = t * width;
      const idx = Math.floor(t * (timeData.length - 1));
      const normalized = (timeData[idx] - 128) / 128;
      const y = cy + normalized * maxAmp;
      if (i === 0) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    }
  } else {
    for (let i = 0; i < sampleCount; i += 1) {
      const t = i / (sampleCount - 1);
      const x = t * width;
      const idleWave = Math.sin(t * Math.PI * 4 + timestamp * 0.0022) * 5;
      const y = cy + idleWave;
      if (i === 0) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    }
  }

  context.strokeStyle = state.theme === "dark" ? "#df6254" : "#d93829";
  context.lineWidth = LINE_WIDTH_CANVAS;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.stroke();
  context.restore();
}

function drawRadialSpectrum(context, cx, cy, ringRadius, minSide, timestamp) {
  // barras radiales detras de la morrocoya y el caparazon
  const barCount = 48;
  const maxBarLen = minSide * 0.14;
  const evenColor = state.theme === "dark" ? "#9cc942" : "#8cc61a";
  const oddColor = state.theme === "dark" ? "#3ea859" : "#2e9c49";

  for (let i = 0; i < barCount; i += 1) {
    const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
    let magnitude = 0.06;

    if (analyser && freqData && state.isPlaying) {
      const binIndex = Math.floor((i / barCount) * (freqData.length * 0.65));
      magnitude = freqData[binIndex] / 255;
    } else {
      magnitude = 0.05 + Math.sin(timestamp * 0.0028 + i * 0.5) * 0.025;
    }

    const barLen = 6 + magnitude * maxBarLen;
    const x1 = cx + Math.cos(angle) * (ringRadius + 2);
    const y1 = cy + Math.sin(angle) * (ringRadius + 2);
    const x2 = cx + Math.cos(angle) * (ringRadius + 2 + barLen);
    const y2 = cy + Math.sin(angle) * (ringRadius + 2 + barLen);

    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.strokeStyle = i % 2 === 0 ? evenColor : oddColor;
    context.lineWidth = Math.max(LINE_WIDTH_CANVAS * 0.85, minSide * 0.012);
    context.lineCap = "round";
    context.stroke();
  }
}

function drawTurntableMorrocoya(context, cx, cy, ringRadius, angle, bassPulse) {
  // rotacion limpia sin wiggle: usa frontend/assets/turntable_morrocoya.png si esta listo
  context.save();
  context.translate(cx, cy);
  context.rotate(angle);

  if (state.turntableImageLoaded && state.turntableImage) {
    // el radio del caparazon en el svg de referencia es 118/400 (~0.295 del tamano total)
    const artSize = (ringRadius / 0.295) * (1 + bassPulse * 0.025);
    context.drawImage(
      state.turntableImage,
      -artSize / 2,
      -artSize / 2,
      artSize,
      artSize
    );
    context.restore();
    return;
  }

  // fallback limpio en canvas si el usuario borra el archivo placeholder
  const limbOffset = ringRadius + 9;
  const pawRadius = Math.max(12, ringRadius * 0.17);
  const headRadius = Math.max(16, ringRadius * 0.23);
  const legAngles = [
    -Math.PI * 0.24,
    Math.PI * 0.24,
    Math.PI * 0.76,
    -Math.PI * 0.76,
  ];

  context.fillStyle = "#7bb531";
  context.strokeStyle = "#184c22";
  context.lineWidth = LINE_WIDTH_CANVAS * 0.9;

  legAngles.forEach((legAngle) => {
    const lx = Math.cos(legAngle) * limbOffset;
    const ly = Math.sin(legAngle) * limbOffset;
    context.save();
    context.translate(lx, ly);
    context.rotate(legAngle);
    context.beginPath();
    context.ellipse(0, 0, pawRadius * 1.15, pawRadius * 0.85, 0, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.restore();
  });

  context.beginPath();
  context.moveTo(-ringRadius * 0.13, ringRadius - 2);
  context.lineTo(ringRadius * 0.13, ringRadius - 2);
  context.lineTo(0, ringRadius + headRadius * 0.96);
  context.closePath();
  context.fillStyle = "#6ea52c";
  context.fill();
  context.stroke();

  const headY = -(ringRadius + headRadius * 0.68);
  context.beginPath();
  context.ellipse(0, headY, headRadius * 0.95, headRadius * 1.1, 0, 0, Math.PI * 2);
  context.fillStyle = "#8cc61a";
  context.fill();
  context.stroke();

  context.fillStyle = "#1f241e";
  context.beginPath();
  context.arc(-headRadius * 0.35, headY - headRadius * 0.25, 3.2, 0, Math.PI * 2);
  context.arc(headRadius * 0.35, headY - headRadius * 0.25, 3.2, 0, Math.PI * 2);
  context.fill();

  context.restore();
}

function drawCoverCenter(context, cx, cy, radius, bassPulse, bassKick) {
  // caratula fija (no gira) y sin wiggle, con pulso/zoom limpio en los graves
  const scaleFactor = 1 + bassPulse * 0.11 + bassKick * 0.14;
  const scaledRadius = radius * scaleFactor;
  const bounceY = -bassKick * 6.5;
  const drawY = cy + bounceY;
  const orangeStroke = state.theme === "dark" ? "#e5873b" : "#e6781e";

  // aro externo expansivo limpio en golpes de bajo
  if (bassKick > 0.04) {
    context.beginPath();
    context.arc(cx, drawY, scaledRadius + 6 + bassKick * 12, 0, Math.PI * 2);
    context.strokeStyle = `rgba(230, 120, 30, ${Math.min(0.6, bassKick * 0.85)})`;
    context.lineWidth = LINE_WIDTH_CANVAS * 0.8;
    context.stroke();
  }

  context.save();
  context.beginPath();
  context.arc(cx, drawY, scaledRadius, 0, Math.PI * 2);
  context.clip();

  if (state.coverLoaded && state.coverImage) {
    const img = state.coverImage;
    const size = Math.min(img.width, img.height);
    const sx = (img.width - size) / 2;
    const sy = (img.height - size) / 2;
    context.drawImage(
      img,
      sx,
      sy,
      size,
      size,
      cx - scaledRadius,
      drawY - scaledRadius,
      scaledRadius * 2,
      scaledRadius * 2
    );
  } else {
    context.fillStyle = state.theme === "dark" ? "#2a241d" : "#fff5e6";
    context.fillRect(
      cx - scaledRadius,
      drawY - scaledRadius,
      scaledRadius * 2,
      scaledRadius * 2
    );

    context.strokeStyle = orangeStroke;
    context.lineWidth = LINE_WIDTH_CANVAS * 0.8;
    context.beginPath();
    context.arc(cx, drawY, scaledRadius * 0.56, 0, Math.PI * 2);
    context.stroke();

    context.fillStyle = orangeStroke;
    context.beginPath();
    context.arc(cx, drawY, scaledRadius * 0.16, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();

  // borde naranja limpio alrededor de la caratula fija
  context.beginPath();
  context.arc(cx, drawY, scaledRadius, 0, Math.PI * 2);
  context.strokeStyle = orangeStroke;
  context.lineWidth = LINE_WIDTH_CANVAS * 1.4;
  context.stroke();
}

function renderFrame(timestamp) {
  const rect = dom.visualizerWrap.getBoundingClientRect();
  const width = rect.width;
  const height = rect.height;
  const cx = width / 2;
  const cy = height / 2;
  const minSide = Math.min(width, height);

  let bass = 0;
  let energy = 0;

  if (analyser && freqData && state.isPlaying) {
    analyser.getByteFrequencyData(freqData);
    const bassBins = 9;

    for (let i = 0; i < bassBins; i += 1) {
      bass += freqData[i];
    }
    bass = bass / (bassBins * 255);

    for (let i = 0; i < freqData.length; i += 1) {
      energy += freqData[i];
    }
    energy = energy / (freqData.length * 255);
  } else {
    const idleWave = (Math.sin(timestamp * 0.0022) + 1) * 0.5;
    bass = idleWave * 0.04;
    energy = idleWave * 0.05;
  }

  const bassDelta = Math.max(0, bass - state.smoothBass);
  state.smoothBass += (bass - state.smoothBass) * 0.16;
  state.smoothEnergy += (energy - state.smoothEnergy) * 0.14;

  const targetKick = state.isPlaying
    ? Math.min(1, bassDelta * 3.8 + Math.max(0, bass - 0.52) * 1.1)
    : 0;
  if (targetKick > state.bassKick) {
    state.bassKick += (targetKick - state.bassKick) * 0.48;
  } else {
    state.bassKick *= 0.84;
  }

  const ringRadius = Math.max(54, minSide * 0.25);
  const coverRadius = ringRadius * 0.62;

  // 1. limpia el canvas para dejar ver el fondo dinamico y la caratula difuminada
  ctx.clearRect(0, 0, width, height);

  const haloGrad = ctx.createRadialGradient(cx, cy, ringRadius * 0.3, cx, cy, minSide * 0.54);
  haloGrad.addColorStop(0, state.canvasHalo);
  haloGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = haloGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. onda horizontal de tiempo real en la capa de fondo
  drawBackgroundWaveform(ctx, width, height, timestamp);

  // 3. espectro radial detras de la morrocoya
  drawRadialSpectrum(ctx, cx, cy, ringRadius, minSide, timestamp);

  // 4. morrocoya central girando lento y limpio por encima de la onda y espectro
  const targetSpin = state.isPlaying
    ? TURNTABLE_BASE_SPEED + state.smoothEnergy * TURNTABLE_ENERGY_BOOST
    : 0;
  state.turntableSpeed += (targetSpin - state.turntableSpeed) * 0.07;
  state.turntableAngle += state.turntableSpeed;

  drawTurntableMorrocoya(ctx, cx, cy, ringRadius, state.turntableAngle, state.smoothBass);

  // 5. caparazon circular con relleno verde solido detras de la caratula
  ctx.beginPath();
  ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
  ctx.fillStyle = state.theme === "dark" ? "#246e37" : "#2f9a49";
  ctx.fill();
  ctx.strokeStyle = state.theme === "dark" ? "#4cc26a" : "#1d8a39";
  ctx.lineWidth = LINE_WIDTH_CANVAS * 1.3;
  ctx.stroke();

  // 6. caratula circular fija y limpia con pulso/zoom fuerte en graves
  drawCoverCenter(ctx, cx, cy, coverRadius, state.smoothBass, state.bassKick);

  requestAnimationFrame(renderFrame);
}

// ============================================================
// eventos e inicializacion
// ============================================================

dom.downloadForm.addEventListener("submit", submitDownload);
dom.clearFailedBtn.addEventListener("click", () => clearQueueByScope("failed"));
dom.clearDoneBtn.addEventListener("click", () => clearQueueByScope("done"));
dom.clearAllBtn.addEventListener("click", () => clearQueueByScope("all"));

dom.menuBtn.addEventListener("click", () => {
  const isOpen = dom.libraryView.classList.contains("is-open");
  setLibraryVisible(!isOpen);
});

dom.themeToggleBtn.addEventListener("click", () => {
  setTheme(state.theme === "dark" ? "light" : "dark");
});

dom.queueToggleBtn.addEventListener("click", () => {
  dom.appShell.classList.toggle("queue-collapsed");
});

dom.emptyLocalBtn.addEventListener("click", () => dom.localFileInput.click());
dom.libraryLocalBtn.addEventListener("click", () => dom.localFileInput.click());
dom.localFileInput.addEventListener("change", handleLocalFile);

dom.playBtn.addEventListener("click", togglePlayPause);
dom.prevBtn.addEventListener("click", () => stepTrack(-1));
dom.nextBtn.addEventListener("click", () => stepTrack(1));

dom.audio.addEventListener("play", syncPlayIcons);
dom.audio.addEventListener("pause", syncPlayIcons);
dom.audio.addEventListener("ended", () => stepTrack(1));

dom.audio.addEventListener("loadedmetadata", () => {
  dom.totalTime.textContent = formatTime(dom.audio.duration);
});

dom.audio.addEventListener("timeupdate", () => {
  if (state.isSeeking || !Number.isFinite(dom.audio.duration) || dom.audio.duration <= 0) {
    return;
  }
  const percent = (dom.audio.currentTime / dom.audio.duration) * 100;
  dom.progressBar.value = String(percent);
  dom.currentTime.textContent = formatTime(dom.audio.currentTime);
});

dom.progressBar.addEventListener("input", () => {
  state.isSeeking = true;
  if (Number.isFinite(dom.audio.duration) && dom.audio.duration > 0) {
    const target = (Number(dom.progressBar.value) / 100) * dom.audio.duration;
    dom.currentTime.textContent = formatTime(target);
  }
});

dom.progressBar.addEventListener("change", () => {
  if (Number.isFinite(dom.audio.duration) && dom.audio.duration > 0) {
    dom.audio.currentTime = (Number(dom.progressBar.value) / 100) * dom.audio.duration;
  }
  state.isSeeking = false;
});

window.addEventListener("resize", () => {
  resizeCanvas();
  updateTitleMarquee();
});

// observa cambios de tamano del visualizador y del titulo para responsive fluido
if (typeof ResizeObserver !== "undefined") {
  const observer = new ResizeObserver(() => {
    resizeCanvas();
    updateTitleMarquee();
  });
  observer.observe(dom.visualizerWrap);
  observer.observe(dom.trackTitleMarquee);
}

// arranque inicial: activa de inmediato tema, color base y animacion del grid
initTheme();
applyDanceBackground();
startBoilFilter();
loadTurntableArtwork();
resizeCanvas();
updateTitleMarquee();
updateEmptyState();
fetchDanceGifs();
fetchQueue();
fetchLibrary();

// sincroniza cola y biblioteca cada 2.5 segundos
setInterval(() => {
  fetchQueue();
  fetchLibrary();
}, 2500);

requestAnimationFrame(renderFrame);
