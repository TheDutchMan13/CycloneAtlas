import {
  basins,
  bands,
  colors,
  thresholds,
  stamp,
  utc,
  mph,
  windBand,
  readArchive,
} from "./archive.js";
import { readState, stateWriter, download } from "./storage.js";
import { setupToolbox } from "./toolbox.js";
import { drawLinkedCharts } from "./charts.js";
import { setupDiscoveries } from "./discoveries.js";
import { loadAppearance, setupAppearance } from "./appearance.js";
import { MapEffects } from "./map-effects.js";
import { Globe, ramp } from "./renderer.js";
const $ = (id) => document.getElementById(id),
  fmt = (x) => x.toLocaleString("en-US"),
  clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const opt = (s, v, t) => s.add(new Option(t, v));
const ALL = 2147483640;
let toolbox,
  workspaceSave,
  workspaceReady = false,
  pin = null,
  pickingLocation = false,
  hoverTimer = 0;
let effects,
  settings,
  landfall = null,
  idleTimer = 0;
let data,
  globe,
  visible = [],
  selection = null,
  mode = "tracks",
  yearMin,
  yearMax,
  minTime,
  maxTime,
  position = 1,
  playing = false,
  limit = 60,
  view = "filters",
  lastTick = 0,
  lastHud = 0;
let overviewTitle = "",
  overviewSummary = "";
let seasonalCounts = new Map(),
  byName = [];
function status(message) {
  $("busy").textContent = message;
  $("busy").hidden = false;
}
function showTab(tab) {
  view = tab;
  for (const k of ["filters", "index", "detail"]) $(k).hidden = k !== tab;
  $("filterTab").setAttribute("aria-pressed", tab === "filters");
  $("listTab").setAttribute("aria-pressed", tab !== "filters");
}
function rotate(on) {
  globe.camera = null;
  globe.rotating = on;
  $("rotate").setAttribute("aria-pressed", on);
  $("cinemaRotate").setAttribute("aria-pressed", on);
}
function cinema(on) {
  if (window.atlasCinema) window.atlasCinema(on);
  document.body.classList.toggle("cinema", on);
  $("exitCinema").hidden = !on;
  wakeCinema();
  globe.dirty = true;
}
function clearFocus() {
  selection = null;
  landfall = null;
  $("landfallCard").hidden = true;
  globe.focusOn(null, 0);
  if (view === "detail") showTab("index");
}
function setPlay(on) {
  playing = on;
  $("play").textContent = on
    ? "Ⅱ   Pause"
    : selection
      ? "▷   Play storm"
      : "▷   Play history";
  $("cinemaPlay").textContent = $("play").textContent;
}
function timeBounds() {
  if (selection) {
    minTime = data.minute[selection.o];
    maxTime = data.minute[selection.o + selection.n - 1];
  } else {
    minTime = Infinity;
    maxTime = -Infinity;
    for (const t of visible) {
      minTime = Math.min(minTime, data.minute[t.o]);
      maxTime = Math.max(maxTime, data.minute[t.o + t.n - 1]);
    }
    if (!visible.length) {
      minTime = 0;
      maxTime = 0;
    }
  }
  $("play").disabled = maxTime <= minTime || mode === "density";
  $("scrub").disabled = $("play").disabled;
  $("cinemaPlay").disabled = $("play").disabled;
  $("cinemaScrub").disabled = $("scrub").disabled;
}
function setPosition(p, refresh = true) {
  position = clamp(p, 0, 1);
  globe.cut =
    position === 1 ? ALL : Math.round(minTime + (maxTime - minTime) * position);
  if (selection) {
    const t = selection,
      cut = globe.cut;
    let lo = t.o,
      hi = t.o + t.n;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (data.minute[mid] <= cut) lo = mid;
      else hi = mid;
    }
    globe.at = lo;
  }
  globe.dirty = true;
  if (landfall && data.minute[landfall.i] > globe.cut) closeLandfall();
  if (refresh) {
    updateTime();
    saveWorkspace();
  }
}
function updateTime() {
  $("scrub").value = Math.round(position * 1000);
  $("playDate").textContent = !visible.length
    ? ""
    : selection
      ? utc(data.minute[globe.at]).slice(0, -4) + "Z"
      : position === 1
        ? "Entire range"
        : stamp(globe.cut).toISOString().slice(0, 10);
  if (selection) updateReading();
  updatePresentation();
  drawChart();
}
function drawChart() {
  const c = $("hist"),
    w = c.clientWidth,
    h = c.clientHeight;
  if (!w || !h) return;
  const dp = Math.min(devicePixelRatio, 2);
  if (c.width !== Math.round(w * dp) || c.height !== Math.round(h * dp)) {
    c.width = Math.round(w * dp);
    c.height = Math.round(h * dp);
  }
  const cx = c.getContext("2d");
  cx.setTransform(dp, 0, 0, dp, 0, 0);
  cx.clearRect(0, 0, w, h);
  const baseline = h - 7;
  if (selection) {
    const t = selection;
    cx.lineWidth = 2;
    let previous = null;
    for (let i = t.o; i < t.o + t.n; i++) {
      const wind = data.fix(i).usa;
      if (!wind) {
        previous = null;
        continue;
      }
      const x =
          ((data.minute[i] - minTime) / Math.max(1, maxTime - minTime)) * w,
        y = baseline - ((baseline - 2) * wind) / Math.max(1, t.peak);
      if (previous && data.minute[i] - data.minute[i - 1] <= 2880) {
        cx.strokeStyle = colors[data.band[i]];
        cx.beginPath();
        cx.moveTo(previous.x, previous.y);
        cx.lineTo(x, y);
        cx.stroke();
      }
      previous = { x, y };
    }
  } else {
    const a = +$("from").value,
      b = +$("to").value,
      step = w / (b - a + 1),
      max = Math.max(1, ...seasonalCounts.values());
    for (let y = a; y <= b; y++) {
      const n = seasonalCounts.get(y) || 0;
      const bar = n ? Math.max(2, (n / max) * (baseline - 1)) : 0;
      cx.fillStyle =
        position === 1 || (y - a) / (b - a || 1) <= position
          ? "#9b83c9"
          : "#433b59";
      cx.fillRect((y - a) * step, baseline - bar, Math.max(0.8, step - 1), bar);
    }
  }
  if (position < 1) {
    cx.fillStyle = "#e4d1ff";
    cx.fillRect(position * (w - 1), 1, 1, baseline);
  }
}
function timeline() {
  timeBounds();
  setPlay(false);
  $("timeTitle").textContent = selection
    ? "Storm timeline"
    : "Archive timeline";
  $("axisText").textContent = selection
    ? selection.peak
      ? "U.S. sustained wind"
      : "No U.S. wind estimates"
    : "Tracks per season";
  $("yearLeft").textContent = selection
    ? utc(minTime).slice(0, 10)
    : $("from").value;
  $("yearRight").textContent = selection
    ? utc(maxTime).slice(0, 10)
    : $("to").value;
  buildIntensityStrip();
  setPosition(1);
}
function legend() {
  let markup = "",
    note =
      "Bands show one-minute U.S. winds. The filter uses peak wind across all phases.";
  $("legendTitle").textContent =
    mode === "density"
      ? "Track density"
      : mode === "landfalls"
        ? "Landfall history"
        : "Track intensity";
  $("legendUnit").textContent = mode === "tracks" ? "MPH" : "";
  if (mode === "tracks")
    markup = bands
      .map(
        (b, i) =>
          '<div class="key" title="' +
          b +
          " · " +
          thresholds[i] +
          ' mph"><i style="background:' +
          colors[i] +
          '"></i>' +
          [
            "Unknown",
            "TD · <39",
            "TS · 39–73",
            "C1 · 74–95",
            "C2 · 96–110",
            "C3 · 111–129",
            "C4 · 130–156",
            "C5 · 157+",
          ][i] +
          "</div>",
      )
      .join("");
  if (mode === "density") {
    markup =
      '<div class="ramp" style="background:linear-gradient(90deg,' +
      ramp.join(",") +
      ')"></div><div class="rampLabel">1 to ' +
      fmt(globe.densityMax || 1) +
      " distinct tracks per 2° cell</div>";
    note =
      "Each track counts once per occupied cell. Colors use a logarithmic scale across the filtered archive.";
  }
  if (mode === "landfalls") {
    markup =
      '<div class="key" style="grid-column:1/-1"><i style="background:#ffb263"></i>Reported or indicated crossing</div>';
    note =
      "Dots mark recorded landfalls or the offshore fix before an indicated crossing. Select a dot to inspect the source.";
  }
  $("legend").innerHTML = markup;
  $("method").textContent = note;
  $("cinemaLegend").innerHTML = markup;
}
function apply() {
  setPlay(false);
  clearFocus();
  limit = 60;
  const a = +$("from").value,
    b = +$("to").value,
    basin = $("basin").value,
    filter = $("trackType").value,
    band = $("intensity").value;
  visible = data.tracks.filter(
    (t) =>
      t.year >= a &&
      t.year <= b &&
      (!basin || t.basins?.includes(basin)) &&
      (band === "" || windBand(t.peak) === +band) &&
      (!$("az").checked || t.az) &&
      (filter === "all" ||
        (filter === "main" && t.type === "main") ||
        (filter === "spur" && t.type.toLowerCase().startsWith("spur")) ||
        (filter === "primary" && !t.type.toLowerCase().startsWith("spur"))) &&
      (mode !== "landfalls" || t.land > 0),
  );
  seasonalCounts = new Map();
  let count = 0,
    land = 0;
  for (const t of visible) {
    seasonalCounts.set(t.year, (seasonalCounts.get(t.year) || 0) + 1);
    count += t.n;
    land += t.land;
  }
  globe.setTracks(visible, mode);
  byName = visible
    .slice()
    .sort(
      (a, b) =>
        b.year - a.year ||
        a.label.localeCompare(b.label) ||
        a.id.localeCompare(b.id),
    );
  $("summary").textContent =
    fmt(visible.length) +
    " tracks  ·  " +
    fmt(mode === "landfalls" ? land : count) +
    (mode === "landfalls" ? " landfall indicators" : " recorded positions");
  $("mapTitle").textContent =
    mode === "density"
      ? "Track density"
      : mode === "landfalls"
        ? "Landfall history"
        : $("az").checked
          ? "Arizona crossings"
          : basin
            ? basins[basin] + " tracks"
            : "Global tracks";
  overviewTitle = $("mapTitle").textContent;
  overviewSummary = $("summary").textContent;
  $("empty").hidden = visible.length > 0;
  for (const b of $("layers").children)
    b.setAttribute("aria-pressed", b.dataset.mode === mode);
  timeline();
  legend();
  results();
  saveWorkspace();
}
function results() {
  const words = $("query")
    .value.trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const list = words.length
    ? byName.filter((t) => words.every((w) => t.search.includes(w)))
    : byName;
  $("listInfo").textContent = fmt(list.length) + " matching tracks";
  $("results").innerHTML = list
    .slice(0, limit)
    .map(
      (t) =>
        '<button class="result" data-id="' +
        esc(t.id) +
        '"><i class="dot" style="background:' +
        colors[windBand(t.peak)] +
        '"></i><span><strong>' +
        esc(t.label) +
        "</strong><small>" +
        esc((t.basins || []).map((b) => basins[b] || b).join(" / ")) +
        "</small></span><em>" +
        t.year +
        " ›</em></button>",
    )
    .join("");
  if (!list.length)
    $("results").textContent =
      "No storms match this search and the active filters.";
  $("more").hidden = list.length <= limit;
}
function select(t, idx = null, center = true) {
  if (!t) return;
  selection = t;
  rotate(false);
  showTab("detail");
  globe.focusOn(t, t.o + t.n - 1);
  $("detail").innerHTML =
    '<button class="back" id="back">‹ &nbsp; Storm index</button><div class="detailHeader"><div><div class="over">' +
    esc(
      (t.basins || [])
        .map((b) => basins[b] || b)
        .join(" / ")
        .toUpperCase(),
    ) +
    "</div><h2>" +
    esc(t.label) +
    "</h2><small>" +
    t.year +
    " season · " +
    esc(t.type) +
    ' track</small></div></div><div class="statGrid"><div><small>Peak U.S. wind</small><strong>' +
    (mph(t.peak) || "—") +
    "</strong> mph</div><div><small>Lowest pressure</small><strong>" +
    (t.low || "—") +
    '</strong> mb</div></div><div class="reading"><small>OBSERVATION &nbsp; <span id="fixCount"></span></small><b id="date"></b><input type="range" id="fixSlider" min="0" max="' +
    (t.n - 1) +
    '" aria-label="Storm observation"><div id="measurements"></div><button class="back" id="locate">Center on observation</button></div><p class="muted">NOAA ID &nbsp;' +
    esc(t.id) +
    "<br>" +
    fmt(t.n) +
    " positions · " +
    fmt(t.land) +
    " landfall indicators</p>";
  $("back").onclick = () => {
    clearFocus();
    timeline();
    showTab("index");
  };
  $("locate").onclick = () => globe.center(globe.at);
  $("fixSlider").oninput = (e) => {
    setPlay(false);
    seekFix(t.o + Number(e.target.value));
  };
  timeline();
  if (idx !== null) seekFix(idx);
  if (center) globe.frameTrack(t);
  const controls = document.createElement("div");
  controls.className = "detailActions";
  controls.innerHTML =
    '<button id="saveStorm">Save storm / notes</button><button id="compareStorm">Compare this storm</button>';
  $("detail").append(controls);
  const source = document.createElement("div");
  source.id = "observationSource";
  source.className = "observationSource";
  $("detail").append(source);
  const charts = document.createElement("div");
  charts.className = "linkedCharts";
  charts.innerHTML =
    '<small>Move across a chart to inspect a recorded fix.</small><canvas id="windChart" tabindex="0" aria-label="Wind chart. Arrow keys choose observations."></canvas><canvas id="pressureChart" tabindex="0" aria-label="Pressure chart. Arrow keys choose observations."></canvas>';
  $("detail").append(charts);
  $("saveStorm").onclick = () => toolbox.edit(t);
  $("compareStorm").onclick = () => {
    $("compareSearchA").value = t.id;
    $("compareSearchA").dispatchEvent(new Event("input"));
    toolbox.open("compare");
  };
  updateReading();
  saveWorkspace();
}
function seekFix(i) {
  setPosition(
    maxTime > minTime ? (data.minute[i] - minTime) / (maxTime - minTime) : 1,
  );
  globe.at = i;
  updateReading();
  globe.dirty = true;
}
function updateReading() {
  if (!$("measurements")) return;
  if (!selection) return;
  const t = selection,
    i = globe.at,
    p = data.fix(i);
  $("fixSlider").value = i - t.o;
  $("fixCount").textContent = i - t.o + 1 + " / " + t.n;
  $("date").textContent = utc(p.time);
  const value = (k) => (k ? mph(k) + " mph" : "Unavailable");
  const marker =
    p.flags & 1
      ? "U.S. agency landfall record"
      : p.flags & 2
        ? "Offshore fix before indicated crossing"
        : "";
  $("measurements").innerHTML =
    "<div>" +
    Math.abs(p.lat).toFixed(2) +
    "°" +
    (p.lat < 0 ? "S" : "N") +
    " &nbsp; " +
    Math.abs(p.lon).toFixed(2) +
    "°" +
    (p.lon < 0 ? "W" : "E") +
    "</div>Phase &nbsp; <b>" +
    p.phase +
    "</b><br>U.S. wind &nbsp; <b>" +
    value(p.usa) +
    "</b><br>WMO wind &nbsp; <b>" +
    value(p.wmo) +
    "</b><br>Pressure &nbsp; <b>" +
    (p.p ? p.p + " mb · " + (p.flags & 4 ? "U.S." : "WMO") : "Unavailable") +
    "</b>" +
    (marker ? '<div style="color:#ffc188">' + marker + "</div>" : "");
  if ($("observationSource")) {
    const src = p.provenance;
    $("observationSource").textContent =
      "Track type · " +
      t.type +
      " | Phase · " +
      p.phase +
      " | U.S. agency · " +
      (src?.usa || "Unavailable") +
      " | WMO agency · " +
      (src?.wmo || "Unavailable") +
      " | Pressure source · " +
      (p.p ? (p.flags & 4 ? "U.S." : "WMO") : "Unavailable") +
      " | Available estimates · " +
      [
        p.usa ? "U.S. wind" : null,
        p.wmo ? "WMO wind" : null,
        p.p ? "pressure" : null,
      ]
        .filter(Boolean)
        .join(", ") +
      " | NOAA IFLAG · " +
      (src?.flags || "Unavailable in this snapshot");
    drawLinkedCharts(data, t, i, (at) => {
      setPlay(false);
      seekFix(at);
    });
  }
}
const basCam = {
  NA: [-55, 24],
  EP: [-116, 19],
  WP: [144, 20],
  NI: [78, 17],
  SI: [75, -20],
  SA: [-36, -26],
  SP: [173, -18],
};
function applyAppearance(value) {
  globe.settings = value;
  const q = quality[value.graphics] || quality.balanced;
  globe.pixelRatio = q.ratio;
  if (globe.textureQuality !== value.graphics) {
    globe.textureQuality = value.graphics;
    globe.loadEarth(q.texture).catch((e) => status(e.message));
  }
  document.documentElement.style.setProperty(
    "--label-size",
    value.labels + "px",
  );
  const bg = value.background / 100;
  const middle = [5 + bg * 25, 8 + bg * 26, 16 + bg * 40].map(Math.round);
  const edge = [bg * 10, bg * 14, bg * 25].map(Math.round);
  document.documentElement.style.setProperty(
    "--space-mid",
    "rgb(" + middle.join(",") + ")",
  );
  document.documentElement.style.setProperty(
    "--space-edge",
    "rgb(" + edge.join(",") + ")",
  );
  if (!value.motion) globe.camera = null;
  updatePresentation();
  globe.dirty = true;
}
function updatePresentation() {
  if (overviewTitle) {
    $("mapTitle").textContent = selection
      ? selection.label + " · " + selection.year
      : overviewTitle;
    $("summary").textContent = selection
      ? fmt(selection.n) +
        " positions · " +
        selection.type +
        " track · " +
        selection.basins.map((b) => basins[b] || b).join(" / ")
      : overviewSummary;
  }
  $("cinemaTitle").textContent = selection
    ? selection.label + " · " + selection.year
    : $("mapTitle").textContent;
  const date = $("playDate").textContent;
  let detail = selection ? bands[data.band[globe.at]] : "";
  if (selection) {
    const wind = mph(data.fix(globe.at).usa);
    if (wind) detail += " · " + wind + " mph";
  }
  $("cinemaDate").textContent = [date, detail].filter(Boolean).join("  ·  ");
  $("cinemaScrub").value = $("scrub").value;
  $("intensityNeedle").style.left = position * 100 + "%";
  const clock = selection
    ? stamp(data.minute[globe.at])
    : position < 1
      ? stamp(globe.cut)
      : new Date();
  globe.lightDate = clock;
  $("lightingNote").hidden = !settings.dayNight;
  $("lightingNote").textContent =
    "Approx. solar light · " +
    clock.toISOString().slice(0, 16).replace("T", " ") +
    " UTC";
}
function buildIntensityStrip() {
  const el = $("intensityBands");
  el.replaceChildren();
  $("intensityStrip").hidden = !selection;
  if (!selection) return;
  const t = selection,
    total = Math.max(1, maxTime - minTime);
  if (t.n === 1) {
    const span = document.createElement("span");
    span.style.cssText = "width:100%;background:" + colors[data.band[t.o]];
    span.title = bands[data.band[t.o]] + " · " + utc(minTime);
    el.append(span);
    return;
  }
  for (let i = t.o; i < t.o + t.n - 1; i++) {
    const elapsed = data.minute[i + 1] - data.minute[i],
      span = document.createElement("span");
    span.style.width = (elapsed / total) * 100 + "%";
    span.style.background = elapsed > 2880 ? "#283045" : colors[data.band[i]];
    span.title =
      (elapsed > 2880 ? "Observation gap" : bands[data.band[i]]) +
      " · " +
      utc(data.minute[i]);
    span.onclick = () => {
      setPlay(false);
      seekFix(i);
    };
    el.append(span);
  }
}
function wakeCinema() {
  document.body.classList.remove("controlsIdle");
  clearTimeout(idleTimer);
  if (document.body.classList.contains("cinema") && settings.motion)
    idleTimer = setTimeout(
      () => document.body.classList.add("controlsIdle"),
      3200,
    );
}
function closeLandfall() {
  landfall = null;
  $("landfallCard").hidden = true;
}
function showLandfall(t, i) {
  landfall = { t, i };
  const p = data.fix(i);
  $("landfallName").textContent = t.label + " · " + t.year;
  $("landfallDate").textContent = utc(p.time);
  $("landfallValues").textContent =
    (mph(p.usa) ? mph(p.usa) + " mph" : "U.S. wind unavailable") +
    " · " +
    (p.p ? p.p + " mb" : "Pressure unavailable");
  $("landfallSource").textContent =
    p.flags & 1
      ? "U.S. agency landfall record"
      : "Offshore fix before an indicated crossing";
  positionLandfall();
}
function positionLandfall() {
  if (!landfall) return;
  const p = globe.project(
      ...data.xyz.subarray(landfall.i * 3, landfall.i * 3 + 3),
    ),
    card = $("landfallCard");
  card.hidden =
    p.z < 0.02 ||
    p.x < 0 ||
    p.y < 0 ||
    p.x > globe.width ||
    p.y > globe.height ||
    data.minute[landfall.i] > globe.cut;
  if (card.hidden) return;
  card.style.left = clamp(p.x + 18, 8, Math.max(8, globe.width - 246)) + "px";
  card.style.top = clamp(p.y - 55, 8, Math.max(8, globe.height - 160)) + "px";
}

const quality = {
  low: { ratio: 1, texture: 1024, frame: 50 },
  balanced: { ratio: 1.25, texture: 2048, frame: 33 },
  high: { ratio: 2, texture: 8192, frame: 16 },
};
function snapshot() {
  return {
    version: 1,
    filters: Object.fromEntries(
      ["from", "to", "basin", "intensity", "trackType", "az", "query"].map(
        (id) => [id, id === "az" ? $(id).checked : $(id).value],
      ),
    ),
    mode,
    view,
    position,
    selected: selection?.id || null,
    camera: {
      lon: globe.lon,
      lat: globe.lat,
      zoom: globe.zoom,
      rotating: globe.rotating,
    },
    projection: globe.projection,
    pin,
  };
}
let saveTimer = 0,
  lastMotionSave = 0;
function saveWorkspace() {
  if (!workspaceReady) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => workspaceSave(snapshot()), 200);
}
function setProjection(value) {
  globe.projection = value === "flat" ? "flat" : "globe";
  $("projection").value = globe.projection;
  $("flatMap").hidden = globe.projection !== "flat";
  $("globe").hidden = globe.projection === "flat";
  globe.dirty = true;
  $("hoverPreview").hidden = true;
  saveWorkspace();
}
function restoreWorkspace(saved) {
  if (saved?.version !== 1) return;
  for (const [id, value] of Object.entries(saved.filters || {})) {
    if (
      ![
        "from",
        "to",
        "basin",
        "intensity",
        "trackType",
        "az",
        "query",
      ].includes(id)
    )
      continue;
    if (id === "az") $(id).checked = value === true;
    else if (id === "query")
      $(id).value = typeof value === "string" ? value.slice(0, 200) : "";
    else if ([...$(id).options].some((o) => o.value === String(value)))
      $(id).value = String(value);
  }
  if (+$("from").value > +$("to").value) $("to").value = $("from").value;
  if (["tracks", "density", "landfalls"].includes(saved.mode))
    mode = saved.mode;
  apply();
  const t = visible.find((t) => t.id === saved.selected);
  if (t) select(t, null, false);
  else if (["filters", "index"].includes(saved.view)) showTab(saved.view);
  if (typeof saved.position === "number" && Number.isFinite(saved.position))
    setPosition(saved.position);
  const cam = saved.camera || {};
  if (Number.isFinite(cam.lon)) globe.lon = ((cam.lon + 540) % 360) - 180;
  if (Number.isFinite(cam.lat)) globe.lat = clamp(cam.lat, -86, 86);
  if (Number.isFinite(cam.zoom)) globe.zoom = clamp(cam.zoom, 0.55, 4.2);
  rotate(cam.rotating === true);
  setProjection(saved.projection);
  if (
    saved.pin &&
    Number.isFinite(saved.pin.lat) &&
    Number.isFinite(saved.pin.lon) &&
    Math.abs(saved.pin.lat) <= 90 &&
    Math.abs(saved.pin.lon) <= 180
  ) {
    pin = saved.pin;
    effects.pin = pin;
  }
}
async function exportMap() {
  globe.render();
  effects.render(performance.now());
  const canvas = document.createElement("canvas"),
    scale = Math.min(devicePixelRatio || 1, 2);
  canvas.width = globe.width * scale;
  canvas.height = globe.height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = settings.ocean;
  ctx.fillRect(0, 0, globe.width, globe.height);
  ctx.drawImage(
    globe.projection === "flat" ? $("flatMap") : $("globe"),
    0,
    0,
    globe.width,
    globe.height,
  );
  ctx.drawImage($("effects"), 0, 0, globe.width, globe.height);
  ctx.font = settings.labels + "px Segoe UI";
  ctx.fillStyle = "#d8e2f1";
  ctx.textAlign = "center";
  for (const l of globe.labels)
    if (!l.el.hidden)
      ctx.fillText(
        l.el.textContent,
        parseFloat(l.el.style.left),
        parseFloat(l.el.style.top),
      );
  ctx.textAlign = "left";
  ctx.font = "bold 19px Segoe UI";
  ctx.fillStyle = "#f1ebff";
  ctx.fillText($("mapTitle").textContent, 18, 30);
  ctx.font = "11px Segoe UI";
  ctx.fillText(
    $("playDate").textContent + " · NOAA IBTrACS " + data.modified,
    18,
    48,
  );
  ctx.font = "10px Segoe UI";
  ctx.fillStyle = "#dce6f5";
  const labels =
    mode === "density"
      ? [
          "Density · logarithmic scale · " +
            (globe.densityMax || 1) +
            " max tracks / 2° cell",
        ]
      : mode === "landfalls"
        ? [
            "Landfall indicators · reported or offshore fix before indicated crossing",
          ]
        : [
            "Unknown",
            "TD <39",
            "TS 39–73",
            "C1 74–95",
            "C2 96–110",
            "C3 111–129",
            "C4 130–156",
            "C5 157+ mph",
          ];
  const step = Math.min(95, (globe.width - 36) / labels.length);
  labels.forEach((label, i) => {
    const x = 18 + i * step;
    if (mode === "tracks") {
      ctx.fillStyle = colors[i];
      ctx.fillRect(x, globe.height - 24, 9, 3);
    }
    ctx.fillStyle = "#dce6f5";
    ctx.fillText(label, x + (mode === "tracks" ? 13 : 0), globe.height - 16);
  });
  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) throw Error("Could not prepare map image.");
  await download("CycloneAtlas-map.png", blob, "image/png");
}
function showDiscovery(year, basin, type) {
  $("from").value = year;
  $("to").value = year;
  $("basin").value = basin;
  $("trackType").value = type;
  $("az").checked = false;
  $("intensity").value = "";
  $("query").value = "";
  mode = "tracks";
  apply();
  showTab("filters");
  rotate(false);
  const [lon, lat] = basin ? basCam[basin] : [-90, 20];
  globe.flyTo(lon, lat, basin ? 1.2 : 1);
}
function setup() {
  yearMin = Math.min(...data.tracks.map((t) => t.year));
  yearMax = Math.max(...data.tracks.map((t) => t.year));
  for (const [k, v] of Object.entries(basins)) opt($("basin"), k, v);
  for (let y = yearMin; y <= yearMax; y++) {
    opt($("from"), y, y);
    opt($("to"), y, y);
  }
  $("from").value = yearMin;
  $("to").value = yearMax;
  opt($("intensity"), "", "All wind bands");
  bands.forEach((b, i) =>
    opt(
      $("intensity"),
      i,
      b + (i ? " · " + thresholds[i] + " mph" : " estimate"),
    ),
  );
  $("from").onchange = () => {
    if (+$("from").value > +$("to").value) $("to").value = $("from").value;
    apply();
  };
  $("to").onchange = () => {
    if (+$("to").value < +$("from").value) $("from").value = $("to").value;
    apply();
  };
  $("basin").onchange = () => {
    if ($("basin").value) {
      rotate(false);
      const [lon, lat] = basCam[$("basin").value];
      globe.flyTo(lon, lat, 1.2);
      $("cameraPreset").value = $("basin").value;
    }
    apply();
  };
  $("az").onchange = () => {
    if ($("az").checked) {
      rotate(false);
      globe.flyTo(-111, 33, 2.6);
      $("cameraPreset").value = "AZ";
    }
    apply();
  };
  for (const k of ["trackType", "intensity"]) $(k).onchange = apply;
  for (const k of ["allYears", "modern", "latest"])
    $(k).onclick = () => {
      $("from").value =
        k === "modern" ? 1980 : k === "latest" ? yearMax : yearMin;
      $("to").value = yearMax;
      apply();
    };
  $("clear").onclick = () => {
    $("az").checked = false;
    $("basin").value = "";
    $("from").value = yearMin;
    $("to").value = yearMax;
    $("intensity").value = "";
    $("trackType").value = "all";
    $("query").value = "";
    mode = "tracks";
    apply();
  };
  $("layers").onclick = (e) => {
    if (e.target.dataset.mode) {
      mode = e.target.dataset.mode;
      apply();
    }
  };
  $("filterTab").onclick = () => {
    if (selection) {
      clearFocus();
      timeline();
    }
    showTab("filters");
  };
  $("listTab").onclick = () => {
    if (selection) {
      clearFocus();
      timeline();
    }
    showTab("index");
    $("query").focus();
  };
  $("more").onclick = () => {
    limit += 100;
    results();
  };
  $("query").oninput = () => {
    limit = 60;
    results();
  };
  $("results").onclick = (e) => {
    const b = e.target.closest("[data-id]");
    if (b) select(visible.find((t) => t.id === b.dataset.id));
  };
  $("play").onclick = () => {
    if (!playing && position >= 1) setPosition(0);
    setPlay(!playing);
  };
  $("scrub").oninput = (e) => {
    setPlay(false);
    setPosition(+e.target.value / 1000);
  };
  $("cinemaPlay").onclick = () => $("play").click();
  $("cinemaScrub").oninput = (e) => {
    setPlay(false);
    setPosition(+e.target.value / 1000);
  };
  $("cinemaRotate").onclick = () => rotate(!globe.rotating);
  $("cinemaAppearance").onclick = () => $("appearanceModal").showModal();
  $("closeLandfall").onclick = closeLandfall;
  $("stage").addEventListener("pointermove", wakeCinema);
  $("stage").addEventListener("pointerdown", wakeCinema);
  $("stage").addEventListener("focusin", wakeCinema);
  $("cameraPreset").onchange = () => {
    rotate(false);
    const key = $("cameraPreset").value;
    const [lon, lat] =
      key === "global" ? [-90, 20] : key === "AZ" ? [-111, 33] : basCam[key];
    globe.flyTo(lon, lat, key === "AZ" ? 2.6 : key === "global" ? 1 : 1.2);
  };
  $("projection").onchange = (e) => setProjection(e.target.value);
  const c = $("stage");
  let drag = null;
  c.onpointerdown = (e) => {
    if (e.button !== 0 || !["globe", "flatMap"].includes(e.target.id)) return;
    globe.camera = null;
    drag = {
      x: e.clientX,
      y: e.clientY,
      lon: globe.lon,
      lat: globe.lat,
      moved: false,
    };
    c.setPointerCapture(e.pointerId);
  };
  c.onpointermove = (e) => {
    if (!drag) {
      if (!["globe", "flatMap"].includes(e.target.id)) {
        $("hoverPreview").hidden = true;
        clearTimeout(hoverTimer);
        return;
      }
      clearTimeout(hoverTimer);
      const r = c.getBoundingClientRect(),
        x = e.clientX - r.left,
        y = e.clientY - r.top;
      hoverTimer = setTimeout(() => {
        const hit = globe.pick(x, y),
          box = $("hoverPreview");
        if (!hit) {
          box.hidden = true;
          return;
        }
        const fix = data.fix(hit.i);
        box.textContent =
          hit.t.label +
          " · " +
          hit.t.year +
          " | " +
          utc(fix.time) +
          " | " +
          (fix.usa ? mph(fix.usa) + " mph" : "Wind unavailable");
        box.style.left =
          clamp(x + 15, 5, Math.max(5, globe.width - 220)) + "px";
        box.style.top = clamp(y + 15, 5, Math.max(5, globe.height - 85)) + "px";
        box.hidden = false;
      }, 180);
      return;
    }
    $("hoverPreview").hidden = true;
    clearTimeout(hoverTimer);
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 3) drag.moved = true;
    if (drag.moved) {
      rotate(false);
      const ratio =
        globe.projection === "flat"
          ? 360 / globe.worldWidth
          : 58 / (globe.rad || 200);
      globe.lon = ((drag.lon - dx * ratio + 540) % 360) - 180;
      globe.lat = clamp(drag.lat + dy * ratio, -86, 86);
      globe.dirty = true;
    }
  };
  c.onpointerup = (e) => {
    if (!drag) return;
    const click = !drag.moved;
    drag = null;
    if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
    saveWorkspace();
    if (click && pickingLocation) {
      const r = c.getBoundingClientRect();
      toolbox.pick(globe.inverse(e.clientX - r.left, e.clientY - r.top));
      return;
    }
    if (click && mode !== "density") {
      const r = c.getBoundingClientRect(),
        x = e.clientX - r.left,
        y = e.clientY - r.top;
      const ring = effects.pick(x, y);
      if (ring) {
        select(ring.t, ring.i, false);
        showLandfall(ring.t, ring.i);
      } else {
        closeLandfall();
        const hit = globe.pick(x, y);
        if (hit) select(hit.t, hit.i, false);
      }
    }
  };
  c.onpointercancel = () => (drag = null);
  c.onpointerleave = () => {
    clearTimeout(hoverTimer);
    $("hoverPreview").hidden = true;
  };
  function zoom(f) {
    globe.camera = null;
    globe.zoom = clamp(globe.zoom * f, 0.55, 4.2);
    globe.dirty = true;
    saveWorkspace();
  }
  c.onwheel = (e) => {
    if (!["globe", "flatMap"].includes(e.target.id)) return;
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * 0.0014));
  };
  $("minus").onclick = () => zoom(1 / 1.18);
  $("plus").onclick = () => zoom(1.18);
  $("resetView").onclick = () => {
    rotate(false);
    globe.flyTo(-90, 20, 1);
    $("cameraPreset").value = "global";
  };
  $("rotate").onclick = () => rotate(!globe.rotating);
  rotate(globe.rotating);
  $("cinema").onclick = () => cinema(true);
  $("exitCinema").onclick = () => cinema(false);
  c.onkeydown = (e) => {
    if (!["globe", "flatMap"].includes(e.target.id)) return;
    if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      rotate(false);
      globe.lon += e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : 0;
      globe.lat = clamp(
        globe.lat + (e.key === "ArrowUp" ? 5 : e.key === "ArrowDown" ? -5 : 0),
        -86,
        86,
      );
      globe.dirty = true;
    }
    if (e.key === "+") zoom(1.18);
    if (e.key === "-") zoom(1 / 1.18);
  };
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "Escape" &&
      !$("aboutModal").open &&
      !$("appearanceModal").open &&
      !$("discoverModal").open &&
      !$("toolModal").open
    ) {
      cinema(false);
      closeLandfall();
      pickingLocation = false;
      $("mapNotice").hidden = true;
    }
    if (
      e.key.toLowerCase() === "f" &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.metaKey &&
      !$("aboutModal").open &&
      !$("appearanceModal").open &&
      !$("discoverModal").open &&
      !$("toolModal").open &&
      !["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)
    )
      cinema(!document.body.classList.contains("cinema"));
  });
  new ResizeObserver(() => {
    globe.dirty = true;
    drawChart();
  }).observe($("stage"));
  $("archiveInfo").textContent =
    fmt(data.tracks.length) +
    " track IDs and " +
    fmt(data.points) +
    " positions. NOAA snapshot dated " +
    data.modified +
    ". Southern Hemisphere season labels can extend into the next calendar year.";
  $("about").onclick = () => $("aboutModal").showModal();
  $("closeAbout").onclick = () => $("aboutModal").close();
  $("update").onclick = async () => {
    $("update").disabled = true;
    try {
      let r = await fetch("api/update", {
        method: "POST",
        headers: { "X-Atlas": "refresh" },
      });
      while (true) {
        if (!r.ok) throw Error("Update service is unavailable.");
        const s = await r.json();
        $("updateStatus").textContent = s.message;
        if (!s.busy) break;
        await new Promise((done) => setTimeout(done, 1300));
        r = await fetch("api/update");
      }
    } catch (e) {
      $("updateStatus").textContent = e.message;
    } finally {
      $("update").disabled = false;
    }
  };
}
function frame(now) {
  requestAnimationFrame(frame);
  if (now - lastTick < (quality[settings.graphics] || quality.balanced).frame)
    return;
  const dt = Math.min(0.2, (now - (lastTick || now)) / 1000);
  lastTick = now;
  if (
    document.hidden ||
    $("aboutModal").open ||
    $("discoverModal").open ||
    $("toolModal").open
  )
    return;
  globe.tick(dt);
  if (workspaceReady && now - lastMotionSave > 1500) {
    lastMotionSave = now;
    saveWorkspace();
  }
  if (playing) {
    const duration = selection
      ? 18
      : Math.max(12, Math.min(80, ((maxTime - minTime) / (1440 * 365)) * 0.48));
    setPosition(position + dt / duration, false);
    if (position >= 1) {
      setPlay(false);
      updateTime();
    }
  }
  const redrawn = globe.dirty;
  if (redrawn) {
    globe.render();
    $("coords").textContent =
      Math.abs(globe.lat).toFixed(1) +
      "°" +
      (globe.lat >= 0 ? "N" : "S") +
      "  /  " +
      Math.abs(globe.lon).toFixed(1) +
      "°" +
      (globe.lon >= 0 ? "E" : "W");
    if (playing && now - lastHud > 180) {
      lastHud = now;
      updateTime();
    }
  }
  if (redrawn || (settings.motion && selection)) {
    effects.render(now);
    positionLandfall();
  }
}
async function start() {
  try {
    [data, settings] = await Promise.all([readArchive(), loadAppearance()]);
    globe = new Globe($("globe"), data);
    await globe.loadEarth(
      (quality[settings.graphics] || quality.balanced).texture,
    );
    globe.textureQuality = settings.graphics;
    effects = new MapEffects($("effects"), globe);
    setup();
    toolbox = await setupToolbox(data, {
      pause: () => {
        setPlay(false);
        rotate(false);
      },
      selected: () => selection,
      visible: () => visible,
      openStorm: (t, i) => {
        showDiscovery(t.year, "", "all");
        select(t, i ?? null);
      },
      setPin: (point) => {
        pin = point;
        effects.pin = point;
        globe.dirty = true;
        saveWorkspace();
      },
      pickMode: (on) => {
        pickingLocation = on;
        $("mapNotice").hidden = !on;
      },
      exportImage: exportMap,
    });
    setupAppearance(settings, applyAppearance);
    setupDiscoveries(data, {
      onOpen: () => {
        setPlay(false);
        rotate(false);
      },
      onSeason: (year, basin, type) => showDiscovery(year, basin, type),
      onStorm: (t, basin, type) => {
        showDiscovery(t.year, basin, type);
        select(t);
      },
    });
    apply();
    workspaceSave = stateWriter(
      "workspace",
      (ok) =>
        ($("workspaceStatus").textContent = ok
          ? "Workspace saved"
          : "Workspace save failed"),
    );
    restoreWorkspace(await readState("workspace"));
    workspaceReady = true;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && workspaceReady) workspaceSave(snapshot());
    });
    window.addEventListener("pagehide", () => {
      if (workspaceReady) workspaceSave(snapshot());
    });
    $("busy").hidden = true;
    requestAnimationFrame(frame);
    $("globe").addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      status("Graphics context interrupted. Reopen the atlas to resume.");
    });
  } catch (e) {
    status(e.message);
    console.error(e);
  }
}
start();
