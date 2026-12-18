import { colors } from "./archive.js";
import { sunDirection } from "./solar.js";
const DEG = 180 / Math.PI;
export const wrap = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
export function mapPoint(lon, lat, camera) {
  return {
    x: camera.width / 2 + (wrap(lon - camera.lon) / 360) * camera.worldWidth,
    y: camera.height / 2 + ((camera.lat - lat) / 360) * camera.worldWidth,
    z: 1,
  };
}
export class FlatMap {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.cache = null;
  }
  render(g) {
    const c = this.canvas,
      ctx = this.ctx,
      w = c.clientWidth,
      h = c.clientHeight,
      dp = Math.min(devicePixelRatio || 1, g.pixelRatio || 1.75);
    c.width = Math.round(w * dp);
    c.height = Math.round(h * dp);
    ctx.scale(dp, dp);
    g.width = w;
    g.height = h;
    g.worldWidth = w * g.zoom;
    g.rad = g.worldWidth / 2;
    ctx.fillStyle = g.settings.ocean;
    ctx.fillRect(0, 0, w, h);
    const world = g.worldWidth,
      x = w / 2 - ((g.lon + 180) / 360) * world,
      y = h / 2 - ((90 - g.lat) / 360) * world;
    for (let tile = -2; tile <= 2; tile++)
      if (g.earthImage)
        ctx.drawImage(g.earthImage, x + tile * world, y, world, world / 2);
    if (g.mode === "density" && g.heatImage)
      for (let tile = -2; tile <= 2; tile++)
        ctx.drawImage(g.heatImage, x + tile * world, y, world, world / 2);
    if (g.settings.dayNight) {
      const sun = sunDirection(g.lightDate),
        shade = document.createElement("canvas");
      shade.width = 180;
      shade.height = 90;
      const sc = shade.getContext("2d"),
        im = sc.createImageData(180, 90);
      for (let j = 0; j < 90; j++)
        for (let i = 0; i < 180; i++) {
          const lo = (i * 2 - 179) / DEG,
            la = (89 - j * 2) / DEG;
          const light =
            Math.cos(la) * Math.cos(lo) * sun[0] +
            Math.sin(la) * sun[1] +
            Math.cos(la) * Math.sin(lo) * sun[2];
          const p = (j * 180 + i) * 4;
          im.data[p + 3] = Math.round(
            195 * (1 - Math.max(0, Math.min(1, (light + 0.14) / 0.36))),
          );
        }
      sc.putImageData(im, 0, 0);
      for (let tile = -2; tile <= 2; tile++)
        ctx.drawImage(shade, x + tile * world, y, world, world / 2);
    }
    const tracks = g.selected ? [g.selected] : g.tracks,
      cut = g.cut,
      d = g.d;
    if (
      (this.cache?.tracks !== tracks &&
        (!g.selected || this.cache?.selected !== g.selected)) ||
      this.cache?.cut !== cut ||
      this.cache?.mode !== g.mode ||
      this.cache?.fade !== g.settings.fade
    ) {
      const paths = Array.from({ length: 32 }, () => new Path2D()),
        dots = [];
      for (const t of tracks)
        for (let i = t.o; i < t.o + t.n; i++) {
          if (d.minute[i] > cut) break;
          const px = d.lon[i] + 180,
            py = 90 - d.lat[i];
          if (t.n === 1 || (g.mode === "landfalls" && d.flags[i] & 3))
            dots.push({ i, x: px, y: py });
          if (i === t.o || d.minute[i] - d.minute[i - 1] > 2880) continue;
          const a = d.lon[i - 1] + 180,
            ay = 90 - d.lat[i - 1],
            path =
              paths[
                d.band[i] +
                  8 *
                    (g.settings.fade && cut < 2147483640
                      ? Math.min(
                          3,
                          Math.floor(
                            Math.max(0, cut - d.minute[i]) /
                              (g.selected ? 2880 : 8 * 365.25 * 1440),
                          ),
                        )
                      : 0)
              ];
          path.moveTo(a, ay);
          if (Math.abs(px - a) > 180) {
            const adjusted = px + (px > a ? -360 : 360),
              edge = px > a ? 0 : 360,
              den = adjusted - a;
            const yy =
              Math.abs(den) < 1e-8 ? py : ay + ((py - ay) * (edge - a)) / den;
            path.lineTo(edge, yy);
            path.moveTo(px > a ? 360 : 0, yy);
          }
          path.lineTo(px, py);
        }
      this.cache = {
        tracks,
        selected: g.selected,
        cut,
        mode: g.mode,
        fade: g.settings.fade,
        paths,
        dots,
      };
    }
    if (g.mode !== "density" || g.selected) {
      ctx.lineWidth =
        ((g.selected ? g.settings.thickness + 1 : g.settings.thickness) * 360) /
        world;
      ctx.globalAlpha = g.mode === "landfalls" && !g.selected ? 0.18 : 0.85;
      for (let tile = -2; tile <= 2; tile++) {
        ctx.save();
        ctx.translate(x + tile * world, y);
        ctx.scale(world / 360, world / 360);
        this.cache.paths.forEach((path, i) => {
          ctx.strokeStyle = colors[i % 8];
          ctx.globalAlpha =
            (g.mode === "landfalls" && !g.selected ? 0.18 : 0.85) *
            [1, 0.4, 0.18, 0.07][Math.floor(i / 8)];
          ctx.shadowColor = colors[i % 8];
          ctx.shadowBlur =
            g.settings.graphics === "low" ? 0 : g.settings.glow * 3;
          ctx.stroke(path);
        });
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      for (const dot of this.cache.dots) {
        const p = g.project(...d.xyz.subarray(dot.i * 3, dot.i * 3 + 3));
        ctx.fillStyle =
          g.mode === "landfalls" ? "#ffbe87" : colors[d.band[dot.i]];
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (const l of g.labels) {
      const p = g.project(...l.v);
      l.el.hidden = p.x < 30 || p.y < 20 || p.x > w - 30 || p.y > h - 20;
      l.el.style.left = p.x + "px";
      l.el.style.top = p.y + "px";
    }
    g.dirty = false;
  }
}
