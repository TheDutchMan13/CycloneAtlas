import { colors } from "./archive.js";
const RAD = Math.PI / 180;
const oceans = [
  ["NORTH ATLANTIC", -40, 28, 28],
  ["SOUTH ATLANTIC", -20, -25, 33],
  ["NORTH PACIFIC", -155, 28, 36],
  ["SOUTH PACIFIC", -135, -28, 38],
  ["INDIAN OCEAN", 79, -25, 34],
  ["SOUTHERN OCEAN", 20, -57, 45],
];
function unit(lon, lat) {
  return [
    Math.cos(lat * RAD) * Math.cos(lon * RAD),
    Math.sin(lat * RAD),
    Math.cos(lat * RAD) * Math.sin(lon * RAD),
  ];
}
export class MapEffects {
  constructor(canvas, globe) {
    this.canvas = canvas;
    this.globe = globe;
    this.ctx = canvas.getContext("2d");
    this.rings = [];
    this.point = null;
  }
  render(now) {
    const { globe: g, canvas: c, ctx } = this,
      w = g.width,
      h = g.height;
    if (!w || !h) return;
    const dp = Math.min(devicePixelRatio || 1, g.pixelRatio || 1.75);
    if (c.width !== Math.round(w * dp) || c.height !== Math.round(h * dp)) {
      c.width = Math.round(w * dp);
      c.height = Math.round(h * dp);
    }
    ctx.setTransform(dp, 0, 0, dp, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (g.settings.oceanLabels) this.oceans(ctx);
    if (this.pin) {
      const pos = g.project(...unit(this.pin.lon, this.pin.lat));
      if (pos.z > 0.01) {
        ctx.strokeStyle = "#87e6ff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 7, 0, Math.PI * 2);
        ctx.moveTo(pos.x - 13, pos.y);
        ctx.lineTo(pos.x + 13, pos.y);
        ctx.moveTo(pos.x, pos.y - 13);
        ctx.lineTo(pos.x, pos.y + 13);
        ctx.stroke();
      }
    }
    this.rings = [];
    const candidates = g.selected
      ? [g.selected]
      : g.mode === "landfalls"
        ? g.tracks
        : [];
    const occupied = new Set();
    for (const t of candidates) {
      for (let i = t.o; i < t.o + t.n; i++) {
        if (!(g.d.flags[i] & 3) || g.d.minute[i] > g.cut) continue;
        const p = g.project(...g.d.xyz.subarray(i * 3, i * 3 + 3));
        if (p.z < 0.02 || p.x < 10 || p.x > w - 10 || p.y < 10 || p.y > h - 10)
          continue;
        const cell = Math.round(p.x / 12) + "," + Math.round(p.y / 12);
        if (!g.selected && occupied.has(cell)) continue;
        occupied.add(cell);
        this.rings.push({ ...p, t, i });
        const pulse = g.settings.motion ? (now / 2300 + i * 0.17) % 1 : 0;
        ctx.strokeStyle = "#ffbd83";
        ctx.lineWidth = 1.2;
        ctx.globalAlpha = g.selected ? 0.9 : 0.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, g.selected ? 6 : 4, 0, Math.PI * 2);
        ctx.stroke();
        if (g.settings.motion && g.selected) {
          ctx.globalAlpha = (1 - pulse) * 0.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 6 + pulse * 11, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
    this.point = null;
    if (!g.selected) return;
    const i = g.at,
      d = g.d;
    let vector = Array.from(d.xyz.subarray(i * 3, i * 3 + 3));
    // Interpolate only within contiguous observations. The detail card keeps the recorded fix.
    if (
      g.cut < 2147483640 &&
      i + 1 < g.selected.o + g.selected.n &&
      d.minute[i + 1] - d.minute[i] <= 2880
    ) {
      const span = d.minute[i + 1] - d.minute[i];
      const q =
        span > 0 ? Math.max(0, Math.min(1, (g.cut - d.minute[i]) / span)) : 0;
      vector = vector.map((x, k) => x + (d.xyz[(i + 1) * 3 + k] - x) * q);
      const len = Math.hypot(...vector);
      vector = vector.map((x) => x / len);
    }
    const p = g.project(...vector);
    if (p.z < 0.02 || p.x < 0 || p.y < 0 || p.x > w || p.y > h) return;
    this.point = p;
    this.cyclone(ctx, p, now, d.band[i], d.lat[i] < 0);
  }
  cyclone(ctx, p, now, band, south) {
    const g = this.globe,
      angle = g.settings.motion ? (now / 1700) * (south ? 1 : -1) : 0;
    ctx.save();
    ctx.translate(p.x, p.y);
    const pulse = g.settings.motion ? (Math.sin(now / 380) + 1) / 2 : 0;
    const halo = ctx.createRadialGradient(0, 0, 3, 0, 0, 27 + pulse * 4);
    halo.addColorStop(0, colors[band] + "aa");
    halo.addColorStop(1, colors[band] + "00");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, 31, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(angle);
    ctx.strokeStyle = colors[band];
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.shadowColor = colors[band];
    ctx.shadowBlur = g.settings.glow * 9;
    for (let arm = 0; arm < 3; arm++) {
      ctx.beginPath();
      for (let j = 0; j <= 35; j++) {
        const t = j / 35,
          a = (arm * Math.PI * 2) / 3 + t * 2.5,
          r = 4 + t * 10;
        const x = Math.cos(a) * r,
          y = Math.sin(a) * r;
        if (j === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#efffff";
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  oceans(ctx) {
    const g = this.globe;
    ctx.save();
    ctx.font = g.settings.labels + 1 + 'px "Segoe UI",Arial,sans-serif';
    ctx.fillStyle = "#bacce7";
    ctx.globalAlpha = 0.55;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "#07101f";
    ctx.shadowBlur = 4;
    for (const [text, lon, lat, span] of oceans) {
      const middle = g.project(...unit(lon, lat));
      if (middle.z < 0.38) continue;
      const projected = [];
      for (let i = 0; i < text.length; i++) {
        const a = lon + (i / (text.length - 1) - 0.5) * span;
        const p = g.project(...unit(a, lat)),
          next = g.project(...unit(a + 0.2, lat));
        projected.push({ ...p, angle: Math.atan2(next.y - p.y, next.x - p.x) });
      }
      if (
        projected.some(
          (p) =>
            p.z < 0.18 ||
            p.x < 20 ||
            p.y < 20 ||
            p.x > g.width - 20 ||
            p.y > g.height - 20,
        )
      )
        continue;
      // Hide compressed labels at low zoom so the letters remain readable.
      const a = projected[0],
        b = projected[projected.length - 1];
      if (
        Math.hypot(b.x - a.x, b.y - a.y) <
        text.length * g.settings.labels * 0.53
      )
        continue;
      projected.forEach((p, i) => {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.fillText(text[i], 0, 0);
        ctx.restore();
      });
    }
    ctx.restore();
  }
  pick(x, y) {
    let hit = null,
      best = 13 * 13;
    for (const ring of this.rings) {
      const dist = (ring.x - x) ** 2 + (ring.y - y) ** 2;
      if (dist < best) {
        hit = ring;
        best = dist;
      }
    }
    return hit;
  }
}
