export const basins = {
  NA: "North Atlantic",
  EP: "Eastern Pacific",
  WP: "Western Pacific",
  NI: "North Indian",
  SI: "South Indian",
  SP: "South Pacific",
  SA: "South Atlantic",
};
export const bands = [
  "No U.S. wind",
  "Depression",
  "Tropical storm",
  "Category 1",
  "Category 2",
  "Category 3",
  "Category 4",
  "Category 5",
];
export const colors = [
  "#8892aa",
  "#7379de",
  "#a386ff",
  "#b25ff2",
  "#e05bd9",
  "#ff70ac",
  "#ff9d66",
  "#ffdf6a",
];
export const thresholds = [
  "—",
  "<39",
  "39–73",
  "74–95",
  "96–110",
  "111–129",
  "130–156",
  "157+",
];
export const phases = [
  "Unreported",
  "Tropical",
  "Subtropical",
  "Extratropical",
  "Disturbance",
  "Mixed",
];
export const epoch = Date.UTC(1800, 0, 1);
export const stamp = (m) => new Date(epoch + m * 60000);
export const utc = (m) =>
  stamp(m).toISOString().slice(0, 16).replace("T", " ") + " UTC";
export const mph = (k) => (k ? Math.round(k * 1.15077945) : null);
export const windBand = (k) =>
  k === 0
    ? 0
    : k < 34
      ? 1
      : k < 64
        ? 2
        : k < 83
          ? 3
          : k < 96
            ? 4
            : k < 113
              ? 5
              : k < 137
                ? 6
                : 7;
export const formatName = (t) =>
  !t.name || t.name === "NOT_NAMED" || t.name === "UNNAMED"
    ? "Unnamed"
    : t.name.toLowerCase().replace(/(^|[- /])\S/g, (s) => s.toUpperCase());
export function inside(x, y, poly) {
  let isIn = false;
  for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
    const [x1, y1] = poly[a],
      [x2, y2] = poly[b];
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1)
      isIn = !isIn;
  }
  return isIn;
}
export async function readArchive() {
  const [r, g] = await Promise.all([fetch("archive"), fetch("arizona.json")]);
  if (!r.ok || !g.ok) throw Error("Could not open the bundled data.");
  const [buf, az] = await Promise.all([r.arrayBuffer(), g.json()]);
  const bytes = new Uint8Array(buf),
    v = new DataView(buf),
    text = new TextDecoder();
  if (text.decode(bytes.subarray(0, 8)) !== "CYAT0001")
    throw Error("This archive format is unsupported.");
  const start = 12 + v.getUint32(8, true),
    data = JSON.parse(text.decode(bytes.subarray(12, start))),
    n = data.points;
  if (start + n * 14 !== buf.byteLength)
    throw Error("Archive length mismatch.");
  const sourceAt = new Uint16Array(n);
  const minute = new Int32Array(n),
    xyz = new Float32Array(n * 3),
    lat = new Float32Array(n),
    lon = new Float32Array(n),
    band = new Uint8Array(n),
    flags = new Uint8Array(n),
    rad = Math.PI / 180;
  for (const t of data.tracks) {
    t.peak = 0;
    t.low = 0;
    t.az = false;
    t.land = 0;
    t.label = formatName(t);
    for (let i = t.o; i < t.o + t.n; i++) {
      sourceAt[i] = t.sources?.[i - t.o] ?? 65535;
      const k = start + i * 14;
      minute[i] = v.getInt32(k, true);
      lat[i] = v.getInt16(k + 4, true) / 100;
      lon[i] = v.getInt16(k + 6, true) / 100;
      const a = lat[i] * rad,
        b = lon[i] * rad,
        c = Math.cos(a);
      xyz[3 * i] = c * Math.cos(b);
      xyz[3 * i + 1] = Math.sin(a);
      xyz[3 * i + 2] = c * Math.sin(b);
      const w = bytes[k + 8],
        p = v.getUint16(k + 10, true);
      band[i] = windBand(w);
      flags[i] = bytes[k + 13];
      t.peak = Math.max(t.peak, w);
      if (p && (!t.low || p < t.low)) t.low = p;
      if (flags[i] & 3) t.land++;
      if (
        !t.az &&
        lat[i] >= 31.3 &&
        lat[i] <= 37.01 &&
        lon[i] >= -114.9 &&
        lon[i] <= -109.0
      )
        t.az = inside(lon[i], lat[i], az);
    }
    t.search = (
      t.label +
      " " +
      t.name +
      " " +
      t.year +
      " " +
      t.id
    ).toLowerCase();
  }
  function fix(i) {
    const k = start + i * 14;
    return {
      provenance: data.sources?.[sourceAt[i]] ?? null,
      usa: bytes[k + 8],
      wmo: bytes[k + 9],
      p: v.getUint16(k + 10, true),
      phase: phases[bytes[k + 12]],
      flags: flags[i],
      lat: lat[i],
      lon: lon[i],
      time: minute[i],
    };
  }
  return { ...data, minute, xyz, lat, lon, band, flags, fix };
}
