import { download, csvText } from "./storage.js";
import { basins, bands, colors, windBand, mph, stamp, utc } from "./archive.js";
const $ = (id) => document.getElementById(id);
const count = (n) => n.toLocaleString("en-US");
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const RAD = Math.PI / 180;
export function trackStatistics(data, t) {
  const start = t.o,
    end = t.o + t.n - 1;
  let distance = 0,
    north = -90,
    south = 90,
    connected = 0;
  for (let i = start; i <= end; i++) {
    north = Math.max(north, data.lat[i]);
    south = Math.min(south, data.lat[i]);
    if (i === start || data.minute[i] - data.minute[i - 1] > 2880) continue;
    const a = data.lat[i - 1] * RAD,
      b = data.lat[i] * RAD,
      dl = (data.lon[i] - data.lon[i - 1]) * RAD;
    const h =
      Math.sin((b - a) / 2) ** 2 +
      Math.cos(a) * Math.cos(b) * Math.sin(dl / 2) ** 2;
    distance +=
      2 * 3958.7613 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
    connected++;
  }
  return {
    duration: (data.minute[end] - data.minute[start]) / 1440,
    distance: connected ? distance : null,
    north,
    south,
  };
}
export const recordMetrics = {
  wind: {
    label: "Highest U.S. sustained wind",
    unit: "mph",
    value: (t, s) => t.peak || null,
    format: (v) => count(mph(v)) + " mph",
    ascending: false,
  },
  pressure: {
    label: "Lowest recorded pressure",
    unit: "mb",
    value: (t, s) => t.low || null,
    format: (v) => count(v) + " mb",
    ascending: true,
  },
  duration: {
    label: "Longest observed lifespan",
    unit: "days",
    value: (t, s) => (t.n > 1 ? s.duration : null),
    format: (v) => v.toFixed(2) + " days",
    ascending: false,
  },
  distance: {
    label: "Greatest tracked distance",
    unit: "miles",
    value: (t, s) => s.distance,
    format: (v) => count(Math.round(v)) + " mi",
    ascending: false,
  },
  north: {
    label: "Farthest north",
    unit: "latitude",
    value: (t, s) => s.north,
    format: (v) => Math.abs(v).toFixed(2) + "°" + (v < 0 ? "S" : "N"),
    ascending: false,
  },
  south: {
    label: "Farthest south",
    unit: "latitude",
    value: (t, s) => s.south,
    format: (v) => Math.abs(v).toFixed(2) + "°" + (v < 0 ? "S" : "N"),
    ascending: true,
  },
};
export function rankTracks(tracks, metric, statistics) {
  const entries = tracks
    .map((t) => ({ t, value: metric.value(t, statistics.get(t.id)) }))
    .filter((r) => r.value !== null && Number.isFinite(r.value));
  entries.sort(
    (a, b) =>
      (metric.ascending ? a.value - b.value : b.value - a.value) ||
      a.t.id.localeCompare(b.t.id),
  );
  let rank = 0,
    last;
  entries.forEach((r, i) => {
    if (i === 0 || r.value !== last) rank = i + 1;
    r.rank = rank;
    last = r.value;
  });
  return entries;
}
export function setupDiscoveries(data, { onSeason, onStorm, onOpen }) {
  let tab = "season",
    limit = 50,
    chosen = [],
    ranked = [];
  const statistics = new Map();
  const image = new Image();
  image.src = "earth.jpg";
  image.onload = () => {
    if ($("discoverModal").open && tab === "season") drawMap();
  };
  const years = [...new Set(data.tracks.map((t) => t.year))].sort(
    (a, b) => a - b,
  );
  const add = (id, value, label) => $(id).add(new Option(label, value));
  add("discoverBasin", "", "Worldwide");
  for (const [key, label] of Object.entries(basins))
    add("discoverBasin", key, label);
  for (const year of years)
    for (const id of ["fingerprintYear", "recordFrom", "recordTo"])
      add(id, year, year);
  $("discoverBasin").value = "NA";
  $("recordFrom").value = years[0];
  $("recordTo").value = years.at(-1);
  for (const [key, m] of Object.entries(recordMetrics))
    add("recordMetric", key, m.label);
  function scope() {
    const basin = $("discoverBasin").value,
      type = $("discoverType").value;
    return data.tracks.filter(
      (t) =>
        (!basin || t.basins.includes(basin)) &&
        (type === "all" ||
          (type === "main" && t.type === "main") ||
          (type === "primary" && !t.type.toLowerCase().startsWith("spur"))),
    );
  }
  function seasonYears(preferLatest = false) {
    const available = new Set(scope().map((t) => t.year));
    for (const option of $("fingerprintYear").options)
      option.disabled = !available.has(+option.value);
    if (preferLatest || !available.has(+$("fingerprintYear").value))
      $("fingerprintYear").value = available.size
        ? Math.max(...available)
        : years.at(-1);
  }
  function stats(t) {
    if (!statistics.has(t.id)) statistics.set(t.id, trackStatistics(data, t));
    return statistics.get(t.id);
  }
  function open(next) {
    tab = next;
    onOpen();
    seasonYears();
    $("discoverModal").showModal();
    render();
  }
  function render() {
    $("discoverModal").scrollTop = 0;
    $("fingerprintPanel").hidden = tab !== "season";
    $("recordPanel").hidden = tab !== "records";
    $("seasonControls").hidden = tab !== "season";
    $("recordControls").hidden = tab !== "records";
    $("fingerprintTab").setAttribute("aria-pressed", tab === "season");
    $("recordTab").setAttribute("aria-pressed", tab === "records");
    const basin = $("discoverBasin").value;
    $("discoverScope").textContent =
      (basin ? basins[basin] : "Worldwide") +
      " · " +
      $("discoverType").selectedOptions[0].textContent +
      " · NOAA snapshot " +
      data.modified;
    if (tab === "season") renderSeason();
    else renderRecords();
  }
  function coverage(tracks) {
    return (
      count(tracks.filter((t) => t.peak).length) +
      " / " +
      count(tracks.length) +
      " tracks have U.S. wind estimates · " +
      count(tracks.filter((t) => t.low).length) +
      " / " +
      count(tracks.length) +
      " have pressure estimates."
    );
  }
  function renderSeason() {
    const y = +$("fingerprintYear").value;
    chosen = scope().filter((t) => t.year === y);
    $("fingerprintTitle").textContent = y + " season fingerprint";
    $("seasonCoverage").textContent = coverage(chosen);
    $("seasonGlobe").disabled = !chosen.length;
    const winds = chosen.filter((t) => t.peak).sort((a, b) => b.peak - a.peak);
    const pressures = chosen.filter((t) => t.low).sort((a, b) => a.low - b.low);
    $("seasonStats").innerHTML = [
      ["Archived tracks", count(chosen.length)],
      [
        "Peak U.S. wind",
        winds.length ? mph(winds[0].peak) + " mph" : "Unavailable",
      ],
      [
        "Lowest pressure",
        pressures.length ? pressures[0].low + " mb" : "Unavailable",
      ],
      [
        "Median observed lifespan",
        chosen.length
          ? median(chosen.map((t) => stats(t).duration)).toFixed(1) + " days"
          : "Unavailable",
      ],
    ]
      .map(
        ([label, value]) =>
          "<div><small>" +
          label +
          "</small><strong>" +
          value +
          "</strong></div>",
      )
      .join("");
    const bins = Array(8).fill(0),
      months = Array(12).fill(0);
    for (const t of chosen) {
      bins[windBand(t.peak)]++;
      months[stamp(data.minute[t.o]).getUTCMonth()]++;
    }
    $("seasonBands").innerHTML = bins
      .map(
        (n, i) =>
          '<div class="bandRow"><span><i style="background:' +
          colors[i] +
          '"></i>' +
          bands[i] +
          '</span><div><b style="width:' +
          (n / Math.max(1, ...bins)) * 100 +
          "%;background:" +
          colors[i] +
          '"></b></div><strong>' +
          n +
          "</strong></div>",
      )
      .join("");
    const monthNames = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    $("seasonMonths").innerHTML = months
      .map(
        (n, i) =>
          '<div title="' +
          monthNames[i] +
          " · " +
          n +
          ' first recorded positions"><strong>' +
          n +
          '</strong><div><i style="height:' +
          (n / Math.max(1, ...months)) * 100 +
          '%"></i></div><span>' +
          monthNames[i] +
          "</span></div>",
      )
      .join("");
    $("seasonRows").innerHTML = chosen
      .slice()
      .sort(
        (a, b) =>
          data.minute[a.o] - data.minute[b.o] || a.id.localeCompare(b.id),
      )
      .map(
        (t) =>
          '<tr><td><button class="stormLink" data-storm="' +
          t.id +
          '">' +
          escape(t.label) +
          "</button><small>" +
          t.id +
          "</small></td><td>" +
          utc(data.minute[t.o]).slice(0, 10) +
          "</td><td>" +
          (t.peak ? mph(t.peak) + " mph" : "—") +
          "</td><td>" +
          (t.low ? t.low + " mb" : "—") +
          "</td></tr>",
      )
      .join("");
    $("seasonEmpty").hidden = chosen.length > 0;
    drawMap();
  }
  function drawMap() {
    const canvas = $("fingerprintMap"),
      box = canvas.getBoundingClientRect();
    if (!box.width) return;
    const dp = Math.min(devicePixelRatio || 1, 2),
      w = box.width,
      h = box.height;
    canvas.width = Math.round(w * dp);
    canvas.height = Math.round(h * dp);
    const ctx = canvas.getContext("2d");
    ctx.scale(dp, dp);
    ctx.fillStyle = "#0b1729";
    ctx.fillRect(0, 0, w, h);
    if (image.complete && image.naturalWidth) {
      ctx.globalAlpha = 0.6;
      ctx.drawImage(image, 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    const point = (i) => ({
      x: ((data.lon[i] + 180) / 360) * w,
      y: ((90 - data.lat[i]) / 180) * h,
    });
    for (const t of chosen) {
      for (let i = t.o + 1; i < t.o + t.n; i++) {
        if (data.minute[i] - data.minute[i - 1] > 2880) continue;
        const a = point(i - 1),
          b = point(i);
        ctx.strokeStyle = colors[data.band[i]];
        ctx.lineWidth = 1.4;
        ctx.globalAlpha = 0.85;
        // Split segments at the map seam so dateline crossings keep their short path.
        const dx = b.x - a.x;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        if (Math.abs(dx) > w / 2) {
          const adjusted = b.x + (dx > 0 ? -w : w),
            edge = dx > 0 ? 0 : w;
          const denominator = adjusted - a.x;
          const y =
            Math.abs(denominator) < 1e-9
              ? b.y
              : a.y + ((b.y - a.y) * (edge - a.x)) / denominator;
          ctx.lineTo(edge, y);
          ctx.moveTo(dx > 0 ? w : 0, y);
        }
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      const p = point(t.o);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#f2fbff";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  function renderRecords() {
    const from = +$("recordFrom").value,
      to = +$("recordTo").value;
    const tracks = scope().filter((t) => t.year >= from && t.year <= to);
    for (const t of tracks) stats(t);
    const metric = recordMetrics[$("recordMetric").value];
    ranked = rankTracks(tracks, metric, statistics);
    $("recordHeading").textContent = metric.label;
    $("recordCoverage").textContent =
      count(ranked.length) +
      " eligible tracks from " +
      count(tracks.length) +
      " selected track IDs. " +
      coverage(tracks);
    $("recordUnit").textContent = metric.unit;
    $("recordRows").innerHTML = ranked
      .slice(0, limit)
      .map(
        ({ t, value, rank }) =>
          "<tr><td>" +
          rank +
          '</td><td><button class="stormLink" data-storm="' +
          t.id +
          '">' +
          escape(t.label) +
          "</button><small>" +
          t.id +
          "</small></td><td>" +
          t.year +
          "</td><td>" +
          escape(t.basins.map((b) => basins[b] || b).join(" / ")) +
          '</td><td class="recordValue">' +
          metric.format(value) +
          "</td></tr>",
      )
      .join("");
    $("recordMore").hidden = ranked.length <= limit;
    $("recordEmpty").hidden = ranked.length > 0;
  }
  function activate(event) {
    const button = event.target.closest("[data-storm]");
    if (!button) return;
    const t = data.tracks.find((t) => t.id === button.dataset.storm);
    $("discoverModal").close();
    onStorm(t, $("discoverBasin").value, $("discoverType").value);
  }
  $("exportRecords").onclick = async () => {
    const m = recordMetrics[$("recordMetric").value];
    const rows = [
      [
        "Rank",
        "NOAA_ID",
        "Storm",
        "Season",
        "Basins",
        "Metric",
        "Display_value",
        "Raw_value",
        "Raw_unit",
      ],
    ];
    for (const r of ranked)
      rows.push([
        r.rank,
        r.t.id,
        r.t.label,
        r.t.year,
        r.t.basins.join(" / "),
        m.label,
        m.format(r.value),
        r.value,
        $("recordMetric").value === "wind" ? "knots" : m.unit,
      ]);
    try {
      await download(
        "CycloneAtlas-records.csv",
        csvText(rows),
        "text/csv;charset=utf-8",
      );
      $("recordExportStatus").textContent = "Records exported.";
    } catch (e) {
      $("recordExportStatus").textContent = e.message;
    }
  };
  $("seasonRows").onclick = activate;
  $("recordRows").onclick = activate;
  $("seasonGlobe").onclick = () => {
    $("discoverModal").close();
    onSeason(
      +$("fingerprintYear").value,
      $("discoverBasin").value,
      $("discoverType").value,
    );
  };
  $("fingerprintOpen").onclick = () => open("season");
  $("recordsOpen").onclick = () => open("records");
  $("closeDiscover").onclick = () => $("discoverModal").close();
  $("fingerprintTab").onclick = () => {
    tab = "season";
    render();
  };
  $("recordTab").onclick = () => {
    tab = "records";
    render();
  };
  for (const id of ["discoverBasin", "discoverType"])
    $(id).onchange = () => {
      seasonYears();
      limit = 50;
      render();
    };
  for (const id of ["fingerprintYear", "recordMetric"])
    $(id).onchange = () => {
      limit = 50;
      render();
    };
  $("recordFrom").onchange = () => {
    if (+$("recordFrom").value > +$("recordTo").value)
      $("recordTo").value = $("recordFrom").value;
    limit = 50;
    render();
  };
  $("recordTo").onchange = () => {
    if (+$("recordTo").value < +$("recordFrom").value)
      $("recordFrom").value = $("recordTo").value;
    limit = 50;
    render();
  };
  $("recordMore").onclick = () => {
    limit += 50;
    renderRecords();
  };
  new ResizeObserver(() => {
    if ($("discoverModal").open && tab === "season") drawMap();
  }).observe($("fingerprintMap"));
  seasonYears(true);
}
function median(values) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2
    ? values[middle]
    : (values[middle - 1] + values[middle]) / 2;
}
