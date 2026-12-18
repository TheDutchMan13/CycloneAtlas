import { utc, mph } from "./archive.js";
import { wrap } from "./flat-map.js";
import { readState, stateWriter, download, csvText } from "./storage.js";
const $ = (id) => document.getElementById(id),
  escape = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
export function distanceMiles(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180,
    a = lat1 * r,
    b = lat2 * r,
    h =
      Math.sin((b - a) / 2) ** 2 +
      Math.cos(a) * Math.cos(b) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 7917.5226 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}
export function anchorFor(data, t, kind) {
  if (kind === "start") return t.o;
  if (kind === "wind") {
    if (!t.peak) return null;
    for (let i = t.o; i < t.o + t.n; i++)
      if (data.fix(i).usa === t.peak) return i;
  }
  if (kind === "land") {
    for (const mask of [1, 2])
      for (let i = t.o; i < t.o + t.n; i++) if (data.flags[i] & mask) return i;
  }
  return null;
}
export async function setupToolbox(data, api) {
  let tab = "compare",
    collectionState = await readState("collections", { entries: {} }),
    picking = false,
    nearResults = [],
    compare = null,
    comparePlaying = false,
    last = 0,
    elapsed = 1;
  if (
    !collectionState.entries ||
    Array.isArray(collectionState.entries) ||
    typeof collectionState.entries !== "object"
  )
    collectionState.entries = {};
  const entries = collectionState.entries;
  const persist = stateWriter(
    "collections",
    (ok) =>
      ($("collectionStatus").textContent = ok
        ? "Collection saved on this PC."
        : "Saving failed. Your edits remain in this session."),
  );
  const image = new Image();
  image.src = "earth.jpg";
  image.onload = () => {
    if (compare) drawCompare();
  };
  let compareScale = { min: 0, max: 1 };
  const open = (next) => {
    api.pause();
    tab = next;
    for (const id of ["compare", "collections", "near", "export"])
      $(id + "Panel").hidden = id !== tab;
    for (const button of $("toolTabs").children)
      button.setAttribute("aria-pressed", button.dataset.tool === tab);
    $("toolModal").showModal();
    $("toolModal").scrollTop = 0;
    if (tab === "collections") renderCollections();
    if (tab === "compare") buildCompare();
    if (tab === "export")
      $("exportScope").textContent = api.selected()
        ? api.selected().label + " · selected track"
        : api.visible().length.toLocaleString() + " filtered tracks";
  };
  $("toolsOpen").onclick = () => open("compare");
  $("closeTools").onclick = () => $("toolModal").close();
  $("toolTabs").onclick = (e) => {
    if (e.target.dataset.tool) {
      $("toolModal").close();
      open(e.target.dataset.tool);
    }
  };
  for (const side of ["A", "B"]) {
    const populate = () => {
      const words = $("compareSearch" + side)
          .value.toLowerCase()
          .trim()
          .split(/\s+/)
          .filter(Boolean),
        sel = $("compare" + side),
        current = sel.value;
      sel.replaceChildren();
      const matches = data.tracks
        .filter((t) => words.every((word) => t.search.includes(word)))
        .slice(0, 150);
      for (const t of matches)
        sel.add(new Option(t.label + " · " + t.year + " · " + t.id, t.id));
      if (matches.some((t) => t.id === current)) sel.value = current;
      buildCompare();
    };
    $("compareSearch" + side).value =
      side === "A" ? "Katrina 2005" : "Rita 2005";
    $("compareSearch" + side).oninput = populate;
    $("compare" + side).onchange = buildCompare;
    populate();
  }
  function buildCompare() {
    const a = data.tracks.find((t) => t.id === $("compareA").value),
      b = data.tracks.find((t) => t.id === $("compareB").value);
    comparePlaying = false;
    $("comparePlay").textContent = "▷ Play comparison";
    if (!a || !b) {
      compare = null;
      $("compareStatus").textContent = "Choose two tracks to compare.";
      $("comparePlay").disabled = true;
      clearCompare();
      return;
    }
    const aa = anchorFor(data, a, $("compareAlign").value),
      bb = anchorFor(data, b, $("compareAlign").value);
    if (aa === null || bb === null) {
      compare = null;
      $("compareStatus").textContent =
        "The selected alignment needs a recorded wind peak or landfall for both tracks.";
      $("comparePlay").disabled = true;
      clearCompare();
      return;
    }
    compare = [
      { t: a, anchor: data.minute[aa], color: "#86e5df" },
      { t: b, anchor: data.minute[bb], color: "#ffb784" },
    ];
    compareScale = {
      min: Math.min(...compare.map((c) => data.minute[c.t.o] - c.anchor)),
      max: Math.max(
        ...compare.map((c) => data.minute[c.t.o + c.t.n - 1] - c.anchor),
      ),
    };
    elapsed = 1;
    $("comparePlay").disabled = compareScale.max <= compareScale.min;
    $("compareScrub").disabled = $("comparePlay").disabled;
    $("compareStatus").textContent =
      "Shared clock aligned to " +
      $("compareAlign").selectedOptions[0].textContent.toLowerCase() +
      ". Cyan and orange identify each track. Recorded phases and UTC dates appear below." +
      ($("compareAlign").value === "land"
        ? " Landfall alignment uses the first explicit U.S. record, or the offshore fix before an indicated crossing when that record is unavailable."
        : "");
    drawCompare();
  }
  function clearCompare() {
    $("compareScrub").disabled = true;
    const c = $("compareMap");
    c.getContext("2d").clearRect(0, 0, c.width, c.height);
    $("compareReadings").replaceChildren();
  }
  function drawCompare() {
    if (!compare) return;
    const canvas = $("compareMap"),
      w = canvas.clientWidth || 800,
      h = canvas.clientHeight || 280,
      dp = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = w * dp;
    canvas.height = h * dp;
    const ctx = canvas.getContext("2d");
    ctx.scale(dp, dp);
    ctx.fillStyle = "#0b1729";
    ctx.fillRect(0, 0, w, h);
    const base = data.lon[compare[0].t.o];
    let west = 180,
      east = -180,
      south = 90,
      north = -90;
    for (const c of compare)
      for (let i = c.t.o; i < c.t.o + c.t.n; i++) {
        const lo = wrap(data.lon[i] - base);
        west = Math.min(west, lo);
        east = Math.max(east, lo);
        south = Math.min(south, data.lat[i]);
        north = Math.max(north, data.lat[i]);
      }
    const centerLon = wrap(base + (west + east) / 2),
      centerLat = (north + south) / 2;
    const world = Math.min(
      w * 6,
      (w * 360) / Math.max(30, east - west + 14),
      (h * 360) / Math.max(20, north - south + 10),
    );
    const originX = w / 2 - ((centerLon + 180) / 360) * world,
      originY = h / 2 - ((90 - centerLat) / 360) * world;
    if (image.complete && image.naturalWidth) {
      ctx.globalAlpha = 0.65;
      for (let tile = -2; tile <= 2; tile++)
        ctx.drawImage(image, originX + tile * world, originY, world, world / 2);
      ctx.globalAlpha = 1;
    }
    const point = (i) => ({
      x: w / 2 + (wrap(data.lon[i] - centerLon) / 360) * world,
      y: h / 2 + ((centerLat - data.lat[i]) / 360) * world,
    });
    const rel =
        compareScale.min + (compareScale.max - compareScale.min) * elapsed,
      readings = [];
    for (const c of compare) {
      const time = c.anchor + rel,
        t = c.t,
        active = time >= data.minute[t.o];
      let at = t.o;
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = t.o; i < t.o + t.n; i++) {
        if (data.minute[i] > time) break;
        at = i;
        const { x, y } = point(i);
        if (
          i === t.o ||
          data.minute[i] - data.minute[i - 1] > 2880 ||
          Math.abs(data.lon[i] - data.lon[i - 1]) > 180
        )
          ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      if (active) {
        ctx.fillStyle = c.color;
        ctx.beginPath();
        ctx.arc(point(at).x, point(at).y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      const fix = data.fix(at),
        ended = time > data.minute[t.o + t.n - 1];
      readings.push(
        '<div style="border-left:3px solid ' +
          c.color +
          '"><strong>' +
          escape(t.label) +
          " · " +
          t.year +
          "</strong><p>" +
          (active ? utc(fix.time) : "Before first recorded fix") +
          "</p><p>" +
          (active
            ? (fix.usa ? mph(fix.usa) + " mph" : "Wind unavailable") +
              " · " +
              (fix.p ? fix.p + " mb" : "Pressure unavailable") +
              " · " +
              fix.phase +
              (ended ? " · Track ended" : "")
            : "") +
          "</p></div>",
      );
    }
    $("compareReadings").innerHTML = readings.join("");
    $("compareScrub").value = Math.round(elapsed * 1000);
    $("compareClock").textContent =
      (rel / 1440).toFixed(2) + " days from alignment";
  }
  $("compareAlign").onchange = buildCompare;
  $("compareScrub").oninput = (e) => {
    comparePlaying = false;
    $("comparePlay").textContent = "▷ Play comparison";
    elapsed = +e.target.value / 1000;
    drawCompare();
  };
  $("comparePlay").onclick = () => {
    if (elapsed >= 1) elapsed = 0;
    comparePlaying = !comparePlaying;
    $("comparePlay").textContent = comparePlaying
      ? "Ⅱ Pause"
      : "▷ Play comparison";
    drawCompare();
  };
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.2, (now - (last || now)) / 1000);
    last = now;
    if (
      comparePlaying &&
      $("toolModal").open &&
      tab === "compare" &&
      !document.hidden
    ) {
      elapsed = Math.min(1, elapsed + dt / 24);
      drawCompare();
      if (elapsed === 1) {
        comparePlaying = false;
        $("comparePlay").textContent = "▷ Play comparison";
      }
    }
  }
  requestAnimationFrame(frame);
  function renderCollections() {
    const text = $("collectionSearch").value.toLowerCase();
    const saved = data.tracks.filter(
      (t) =>
        entries[t.id] &&
        (
          t.search +
          " " +
          (entries[t.id].group || "") +
          " " +
          (entries[t.id].note || "")
        )
          .toLowerCase()
          .includes(text),
    );
    $("collectionList").innerHTML =
      saved
        .map(
          (t) =>
            '<div class="savedStorm"><button class="stormLink" data-open="' +
            t.id +
            '">' +
            escape(t.label) +
            " · " +
            t.year +
            "</button><small>" +
            escape(entries[t.id].group || "Favorites") +
            "</small><p>" +
            escape(entries[t.id].note || "") +
            '</p><button data-edit="' +
            t.id +
            '">Edit</button><button data-remove="' +
            t.id +
            '">Remove</button></div>',
        )
        .join("") ||
      '<p class="muted">Save a storm from its observation panel to start a collection.</p>';
  }
  function edit(t) {
    $("toolModal").close();
    open("collections");
    $("savedID").value = t.id;
    $("savedTitle").textContent = t.label + " · " + t.year;
    $("savedGroup").value = entries[t.id]?.group || "Favorites";
    $("savedNote").value = entries[t.id]?.note || "";
    $("savedEditor").hidden = false;
  }
  $("collectionSearch").oninput = renderCollections;
  $("collectionList").onclick = (e) => {
    const openID = e.target.dataset.open,
      editID = e.target.dataset.edit,
      removeID = e.target.dataset.remove;
    if (openID) {
      $("toolModal").close();
      api.openStorm(data.tracks.find((t) => t.id === openID));
    }
    if (editID) edit(data.tracks.find((t) => t.id === editID));
    if (removeID) {
      delete entries[removeID];
      persist(collectionState);
      renderCollections();
    }
  };
  $("saveNote").onclick = () => {
    const id = $("savedID").value;
    if (!data.tracks.some((t) => t.id === id)) return;
    entries[id] = {
      group: $("savedGroup").value.trim().slice(0, 100) || "Favorites",
      note: $("savedNote").value.slice(0, 5000),
    };
    $("collectionStatus").textContent = "Saving…";
    persist(collectionState);
    $("savedEditor").hidden = true;
    renderCollections();
  };
  $("cancelNote").onclick = () => ($("savedEditor").hidden = true);
  $("nearForm").onsubmit = (e) => {
    e.preventDefault();
    searchNear();
  };
  function searchNear() {
    const lat = Number($("nearLat").value),
      lon = Number($("nearLon").value),
      radius = Number($("nearRadius").value);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      !Number.isFinite(radius) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180 ||
      radius <= 0
    ) {
      $("nearStatus").textContent =
        "Enter a latitude, longitude and a positive radius.";
      return;
    }
    api.setPin({ lat, lon });
    nearResults = [];
    for (const t of data.tracks) {
      let best = Infinity,
        at = t.o;
      for (let i = t.o; i < t.o + t.n; i++) {
        const dist = distanceMiles(lat, lon, data.lat[i], data.lon[i]);
        if (dist < best) {
          best = dist;
          at = i;
        }
      }
      if (best <= radius) nearResults.push({ t, at, distance: best });
    }
    nearResults.sort(
      (a, b) => a.distance - b.distance || a.t.id.localeCompare(b.t.id),
    );
    $("nearStatus").textContent =
      nearResults.length +
      " track IDs within " +
      radius +
      " miles. Closest approaches use recorded centers. Dates are UTC.";
    $("nearResults").innerHTML = nearResults
      .slice(0, 200)
      .map(
        (r, i) =>
          '<button class="result" data-near="' +
          i +
          '"><span><strong>' +
          escape(r.t.label) +
          " · " +
          r.t.year +
          "</strong><small>" +
          utc(data.minute[r.at]) +
          "</small></span><em>" +
          r.distance.toFixed(1) +
          " mi</em></button>",
      )
      .join("");
    if (nearResults.length > 200)
      $("nearStatus").textContent += " Showing the closest 200.";
  }
  $("nearResults").onclick = (e) => {
    const button = e.target.closest("[data-near]");
    if (button) {
      const hit = nearResults[+button.dataset.near];
      $("toolModal").close();
      api.openStorm(hit.t, hit.at);
    }
  };
  $("clearPin").onclick = () => api.setPin(null);
  $("pickNear").onclick = () => {
    picking = true;
    $("toolModal").close();
    api.pickMode(true);
  };
  $("exportObservations").onclick = async () => {
    const tracks = api.selected() ? [api.selected()] : api.visible(),
      rows = [
        [
          "NOAA_ID",
          "name",
          "season",
          "track_type",
          "UTC",
          "latitude",
          "longitude",
          "US_wind_mph",
          "WMO_wind_mph",
          "pressure_mb",
          "pressure_source",
          "US_agency",
          "WMO_agency",
          "phase",
          "IFLAG",
        ],
      ];
    for (const t of tracks)
      for (let i = t.o; i < t.o + t.n; i++) {
        const p = data.fix(i);
        rows.push([
          t.id,
          t.label,
          t.year,
          t.type,
          utc(p.time),
          p.lat.toFixed(2),
          p.lon.toFixed(2),
          mph(p.usa) ?? "",
          mph(p.wmo) ?? "",
          p.p || "",
          p.p ? (p.flags & 4 ? "USA" : "WMO") : "",
          p.provenance?.usa || "",
          p.provenance?.wmo || "",
          p.phase,
          p.provenance?.flags || "",
        ]);
      }
    await exportFile(
      "CycloneAtlas-observations.csv",
      csvText(rows),
      "text/csv;charset=utf-8",
    );
  };
  $("exportImage").onclick = async () => {
    try {
      await api.exportImage();
      $("exportStatus").textContent = "Map image exported.";
    } catch (e) {
      $("exportStatus").textContent = e.message;
    }
  };
  async function exportFile(name, value, type) {
    try {
      $("exportStatus").textContent = "Preparing export…";
      await download(name, value, type);
      $("exportStatus").textContent = "Export completed.";
    } catch (e) {
      $("exportStatus").textContent = e.message;
    }
  }
  new ResizeObserver(() => {
    if ($("toolModal").open && tab === "compare") drawCompare();
  }).observe($("compareMap"));
  return {
    edit,
    open,
    pick(point) {
      if (!picking || !point) return false;
      picking = false;
      api.pickMode(false);
      $("nearLat").value = point.lat.toFixed(4);
      $("nearLon").value = point.lon.toFixed(4);
      open("near");
      searchNear();
      return true;
    },
  };
}
