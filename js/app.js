/* ============================================================
   Sleep cycle math + the "dive wave" signature visualization.
   Formula (matches the 90-min cycle rule):
     wakeTime  = bedTime + fallAsleepMinutes + cycles * 90
     bedTime   = wakeTime - fallAsleepMinutes - cycles * 90
   ============================================================ */

const FALL_ASLEEP_MIN = 15;
const CYCLE_MIN = 90;
const CYCLE_OPTIONS = [6, 5, 4]; // shown best-context-first, 5 is the sweet spot
const DISPLAY_ORDER = [6, 5, 4]; // left-to-right order in the results grid: short, ideal, long
const IDEAL_CYCLES = 5;

let currentMode = "wake"; // "wake" = user gives wake time, we output bedtimes
                           // "sleep" = user gives bedtime, we output wake times
let currentFormat = "24"; // "24" = 24h clock, "12" = 12h AM/PM clock (display only)

/* ---------- time helpers ---------- */
function parseHM(str) {
  const [h, m] = str.split(":").map(Number);
  return h * 60 + m;
}
function fmtHM(totalMinutes) {
  const m = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return String(h).padStart(2, "0") + ":" + String(mm).padStart(2, "0");
}
function nowHM() {
  const d = new Date();
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}
function to12h(hm) {
  const [h, m] = hm.split(":").map(Number);
  const period = h < 12 ? "AM" : "PM";
  let h12 = h % 12;
  if (h12 === 0) h12 = 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}
/* Formats a 24h "HH:MM" string per the current 12h/24h display preference.
   Internal values (input value, localStorage, share links) always stay 24h. */
function formatTime(hm) {
  return currentFormat === "12" ? to12h(hm) : hm;
}

/* ---------- common quick-pick times ---------- */
const WAKE_PRESETS = ["04:00", "04:15", "04:30", "04:45", "05:00", "05:15", "05:30", "05:45", "06:00", "06:15", "06:30", "06:45", "07:00", "07:15", "07:30", "07:45", "08:00", "08:15", "08:30", "08:45", "09:00", "09:15", "09:30", "09:45", "10:00" ];
const SLEEP_PRESETS = ["20:00", "20:15","20:30", "20:45","21:00", "21:15", "21:30", "21:45", "22:00", "22:15", "22:30", "22:45", "23:00", "23:15", "23:30", "23:45", "00:00", "00:15", "00:30", "00:45", "01:00"];

/* ---------- wave path builder ----------
   Builds a smooth alternating peak/trough SVG path (a sine-like "dive" line)
   using simple midpoint cubic beziers — no trig needed, always smooth. */
function buildWavePoints(numDips, width, peakY, troughY) {
  const segments = numDips * 2;
  const dx = width / segments;
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    pts.push({ x: i * dx, y: i % 2 === 0 ? peakY : troughY });
  }
  return pts;
}
function pointsToPath(pts) {
  let d = `M ${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx},${p0.y} ${cx},${p1.y} ${p1.x},${p1.y}`;
  }
  return d;
}

function renderAmbientWave() {
  const width = 680, height = 180;
  const peakY = 46, troughY = 140;
  const numDips = 5;
  const pts = buildWavePoints(numDips, width, peakY, troughY);
  const path = pointsToPath(pts);

  const troughDots = pts
    .filter((_, i) => i % 2 === 1)
    .map((p) => `<circle class="bubble" cx="${p.x}" cy="${p.y}" r="4" fill="var(--tide)" opacity="0.85" style="animation-delay:${p.x / 300}s"></circle>`)
    .join("");

  const peakDots = pts
    .filter((_, i) => i % 2 === 0 && i !== 0 && i !== pts.length - 1)
    .map((p) => `<circle cx="${p.x}" cy="${p.y}" r="3" fill="var(--text-low)"></circle>`)
    .join("");

  const finalPt = pts[pts.length - 1];

  const svg = `
  <svg viewBox="0 0 ${width} ${height + 30}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="sleep cycle wave">
    <line x1="0" y1="${peakY}" x2="${width}" y2="${peakY}" stroke="#ffffff14" stroke-dasharray="2 6"/>
    <path class="dive-path" d="${path} L ${width},${height + 20} L 0,${height + 20} Z" fill="url(#waveFillAmb)" stroke="none"/>
    <path class="dive-path" d="${path}" fill="none" stroke="var(--tide)" stroke-width="2.5" stroke-linecap="round"/>
    ${troughDots}
    ${peakDots}
    <circle cx="${finalPt.x}" cy="${finalPt.y}" r="5.5" fill="var(--moon)"/>
    <defs>
      <linearGradient id="waveFillAmb" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#33d6c0" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#33d6c0" stop-opacity="0"/>
      </linearGradient>
    </defs>
  </svg>`;
  document.getElementById("heroWaveStage").innerHTML = svg;
}

/* Journey wave: shows the *actual* computed clock times along the dive,
   for the ideal-cycle option, so the visual reflects the real answer. */
function renderJourneyWave(startLabel, endLabel, numDips, midTimes) {
  const width = 680, height = 190;
  const peakY = 40, troughY = 132;
  const pts = buildWavePoints(numDips, width, peakY, troughY);
  const path = pointsToPath(pts);

  const troughDots = pts
    .filter((_, i) => i % 2 === 1)
    .map((p) => `<circle class="bubble" cx="${p.x}" cy="${p.y}" r="4" fill="var(--tide)" style="animation-delay:${p.x / 300}s"></circle>`)
    .join("");

  // transition (surface) points between dips get a small time label
  const midLabels = pts
    .filter((_, i) => i % 2 === 0 && i !== 0 && i !== pts.length - 1)
    .map((p, idx) => `<text x="${p.x}" y="${p.y - 12}" text-anchor="middle" font-family="var(--mono)" font-size="11" fill="var(--text-low)">${midTimes[idx] || ""}</text>
                       <circle cx="${p.x}" cy="${p.y}" r="3.5" fill="var(--text-low)"></circle>`)
    .join("");

  const startPt = pts[0];
  const endPt = pts[pts.length - 1];

  const svg = `
  <svg viewBox="0 0 ${width} ${height + 34}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="sleep journey">
    <line x1="0" y1="${peakY}" x2="${width}" y2="${peakY}" stroke="#ffffff14" stroke-dasharray="2 6"/>
    <path d="${path} L ${width},${height + 20} L 0,${height + 20} Z" fill="url(#waveFillJourney)" stroke="none"/>
    <path class="dive-path" d="${path}" fill="none" stroke="var(--tide)" stroke-width="2.5" stroke-linecap="round"/>
    ${troughDots}
    ${midLabels}
    <circle cx="${startPt.x}" cy="${startPt.y}" r="5.5" fill="var(--text-hi)"/>
    <text x="${startPt.x + 4}" y="${startPt.y - 14}" text-anchor="start" font-family="var(--mono)" font-weight="700" font-size="15" fill="var(--text-hi)">${startLabel}</text>
    <circle cx="${endPt.x}" cy="${endPt.y}" r="7" fill="var(--moon)"/>
    <text x="${endPt.x - 4}" y="${endPt.y - 16}" text-anchor="end" font-family="var(--mono)" font-weight="700" font-size="18" fill="var(--moon)">${endLabel}</text>
    <defs>
      <linearGradient id="waveFillJourney" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#33d6c0" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#33d6c0" stop-opacity="0"/>
      </linearGradient>
    </defs>
  </svg>`;
  const stage = document.getElementById("journeyStage");
  stage.style.display = "block";
  stage.innerHTML = svg;
}

/* ---------- quality tag per cycle count ---------- */
function qualityFor(cycles) {
  if (cycles <= 4) return { key: "quality_short", cls: "q-short" };
  if (cycles === IDEAL_CYCLES) return { key: "quality_ideal", cls: "q-ideal" };
  return { key: "quality_long", cls: "q-long" };
}

/* ---------- render result cards ---------- */
function renderResults(baseMinutes, mode) {
  const t = I18N.get();
  const container = document.getElementById("results");
  container.innerHTML = "";

  const rowsByCycle = {};
  CYCLE_OPTIONS.forEach((c) => {
    const target =
      mode === "wake"
        ? baseMinutes - FALL_ASLEEP_MIN - c * CYCLE_MIN // computing bedtime
        : baseMinutes + FALL_ASLEEP_MIN + c * CYCLE_MIN; // computing wake time
    rowsByCycle[c] = { cycles: c, time: fmtHM(target) };
  });

  DISPLAY_ORDER
    .map((c) => rowsByCycle[c])
    .forEach((row) => {
      const isIdeal = row.cycles === IDEAL_CYCLES;
      const q = qualityFor(row.cycles);
      const hours = (row.cycles * CYCLE_MIN) / 60;
      const card = document.createElement("div");
      card.className = "result-card" + (isIdeal ? " ideal" : "");
      card.innerHTML = `
        ${isIdeal ? `<span class="badge">${t.results?.ideal_badge ?? "Ideal"}</span>` : ""}
        <div class="time">${formatTime(row.time)}</div>
        <div class="cyc">${row.cycles} ${row.cycles === 1 ? (t.results?.cycles_one ?? "cycle") : (t.results?.cycles ?? "cycles")}</div>
        <div class="dur">${hours}h ${t.results?.duration ?? ""}</div>
        <span class="quality ${q.cls}">${t.results?.[q.key] ?? ""}</span>
      `;
      container.appendChild(card);
    });

  // Journey wave for the 5-cycle (ideal) result, showing real clock times
  const idealCycles = IDEAL_CYCLES;
  const startMinutes = mode === "wake" ? baseMinutes - FALL_ASLEEP_MIN - idealCycles * CYCLE_MIN : baseMinutes;
  const endMinutes = mode === "wake" ? baseMinutes : baseMinutes + FALL_ASLEEP_MIN + idealCycles * CYCLE_MIN;

  const midTimes = [];
  for (let c = 1; c < idealCycles; c++) {
    midTimes.push(formatTime(fmtHM(startMinutes + FALL_ASLEEP_MIN + c * CYCLE_MIN)));
  }
  renderJourneyWave(formatTime(fmtHM(startMinutes)), formatTime(fmtHM(endMinutes)), idealCycles, midTimes);
}

/* ---------- preset chips ---------- */
function renderPresets() {
  const list = currentMode === "wake" ? WAKE_PRESETS : SLEEP_PRESETS;
  const row = document.getElementById("chipRow");
  const currentVal = document.getElementById("timeInput").value;
  row.innerHTML = list
    .map((hm) => `<button type="button" class="chip${hm === currentVal ? " selected" : ""}" data-time="${hm}">${formatTime(hm)}</button>`)
    .join("");
  row.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const hm = chip.getAttribute("data-time");
      document.getElementById("timeInput").value = hm;
      row.querySelectorAll(".chip").forEach((c) => c.classList.toggle("selected", c === chip));
      runCalculation();
    });
  });
}

/* ---------- theme ---------- */
function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("sleepcycle_theme", theme);
}
function initTheme() {
  const saved = localStorage.getItem("sleepcycle_theme");
  setTheme(saved === "dark" ? "dark" : "light"); // light is the default
  document.getElementById("themeToggle").addEventListener("click", () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    setTheme(isDark ? "light" : "dark");
  });
}

/* ---------- mode + labels ---------- */
function applyModeLabels() {
  const t = I18N.get();
  const label = document.getElementById("timeLabel");
  const helper = document.getElementById("helperText");
  if (currentMode === "wake") {
    label.textContent = t.modes?.wake ?? "I want to wake up at";
    helper.textContent = t.input?.helper_wake ?? "";
    helper.setAttribute("data-i18n", "input.helper_wake");
  } else {
    label.textContent = t.modes?.sleep ?? "I'm going to bed at";
    helper.textContent = t.input?.helper_sleep ?? "";
    helper.setAttribute("data-i18n", "input.helper_sleep");
  }
}

function setMode(mode) {
  currentMode = mode;
  localStorage.setItem("sleepcycle_mode", mode);
  document.querySelectorAll(".mode-toggle button").forEach((b) => {
    const active = b.getAttribute("data-mode") === mode;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });
  applyModeLabels();
  renderPresets();
  document.getElementById("results").innerHTML = "";
  document.getElementById("journeyStage").style.display = "none";
  document.getElementById("resultsActions").style.display = "none";
}

/* ---------- 12h / 24h display format ---------- */
function setFormat(fmt) {
  currentFormat = fmt;
  localStorage.setItem("sleepcycle_format", fmt);
  document.querySelectorAll(".format-toggle button").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-format") === fmt);
  });
  renderPresets();
  if (document.getElementById("results").children.length) runCalculation();
}

/* ---------- remembering + sharing state via localStorage / URL ---------- */
function readUrlState() {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get("mode");
  const time = params.get("time");
  const format = params.get("format");
  return {
    mode: mode === "wake" || mode === "sleep" ? mode : null,
    time: time && /^\d{1,2}:\d{2}$/.test(time) ? time : null,
    format: format === "12" || format === "24" ? format : null,
  };
}

function loadInitialState() {
  const url = readUrlState();
  return {
    mode: url.mode || localStorage.getItem("sleepcycle_mode") || "wake",
    time: url.time || localStorage.getItem("sleepcycle_time") || "06:00",
    format: url.format || localStorage.getItem("sleepcycle_format") || "24",
  };
}

function buildShareUrl() {
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("mode", currentMode);
  url.searchParams.set("time", document.getElementById("timeInput").value);
  url.searchParams.set("format", currentFormat);
  return url.toString();
}

/* ---------- copy / share result ---------- */
function buildResultText() {
  const t = I18N.get();
  const timeInput = document.getElementById("timeInput").value;
  const heading =
    currentMode === "wake"
      ? t.share?.heading_wake ?? "Bedtime options for waking up at"
      : t.share?.heading_sleep ?? "Wake-up options for going to bed at";

  const lines = [`${heading} ${formatTime(timeInput)}`, ""];

  document.querySelectorAll("#results .result-card").forEach((card) => {
    const time = card.querySelector(".time")?.textContent ?? "";
    const cyc = card.querySelector(".cyc")?.textContent ?? "";
    const quality = card.querySelector(".quality")?.textContent ?? "";
    const star = card.classList.contains("ideal") ? " \u2605" : "";
    lines.push(`${time} \u2014 ${cyc} (${quality})${star}`);
  });

  lines.push("");
  lines.push(`${t.share?.link_label ?? "Calculate your own:"} ${buildShareUrl()}`);
  return lines.join("\n");
}

async function copyResult() {
  const text = buildResultText();

  if (navigator.share) {
    try {
      await navigator.share({ title: document.title, text });
    } catch (e) {
      /* user cancelled the native share sheet — nothing else to do */
    }
    return;
  }

  const btn = document.getElementById("copyResultBtn");
  const t = I18N.get();
  const originalLabel = t.input?.copy_result ?? "Copy result";
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = t.input?.copied ?? "Copied!";
    setTimeout(() => {
      btn.textContent = originalLabel;
    }, 1800);
  } catch (e) {
    /* clipboard blocked by the browser — silently ignore */
  }
}

function syncChipSelection() {
  const val = document.getElementById("timeInput").value;
  document.querySelectorAll("#chipRow .chip").forEach((c) => {
    c.classList.toggle("selected", c.getAttribute("data-time") === val);
  });
}

function runCalculation() {
  const input = document.getElementById("timeInput").value;
  if (!input) return;
  syncChipSelection();
  localStorage.setItem("sleepcycle_mode", currentMode);
  localStorage.setItem("sleepcycle_time", input);
  renderResults(parseHM(input), currentMode);
  document.getElementById("resultsActions").style.display = "flex";
}

/* ---------- wire up ---------- */
document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  renderAmbientWave();

  // Restore mode / time / format from a shared link (URL params) or, failing
  // that, from what the person entered last time (localStorage).
  const initial = loadInitialState();
  currentMode = initial.mode;
  currentFormat = initial.format;
  document.getElementById("timeInput").value = initial.time;

  document.querySelectorAll(".mode-toggle button").forEach((b) => {
    const active = b.getAttribute("data-mode") === currentMode;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll(".format-toggle button").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-format") === currentFormat);
  });

  renderPresets();
  syncChipSelection();

  document.querySelectorAll(".mode-toggle button").forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.getAttribute("data-mode")));
  });
  document.querySelectorAll(".format-toggle button").forEach((btn) => {
    btn.addEventListener("click", () => setFormat(btn.getAttribute("data-format")));
  });

  document.getElementById("nowBtn").addEventListener("click", () => {
    document.getElementById("timeInput").value = nowHM();
    syncChipSelection();
  });

  document.getElementById("timeInput").addEventListener("change", syncChipSelection);

  document.getElementById("calcBtn").addEventListener("click", runCalculation);
  document.getElementById("timeInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") runCalculation();
  });

  document.getElementById("copyResultBtn").addEventListener("click", copyResult);

  I18N.init().then(() => {
    applyModeLabels();
    // A remembered time/mode or a shared link means there's already an
    // answer to show — surface it immediately instead of waiting for a click.
    runCalculation();
  });

  document.addEventListener("i18n:changed", () => {
    applyModeLabels();
    // re-render results in the new language if they're already showing
    if (document.getElementById("results").children.length) {
      runCalculation();
    }
  });
});
