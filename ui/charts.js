import { mph, utc, colors } from "./archive.js";
export function drawLinkedCharts(data, t, index, onSeek) {
  const start = data.minute[t.o],
    span = Math.max(1, data.minute[t.o + t.n - 1] - start);
  for (const [id, key, title, color] of [
    ["windChart", "usa", "U.S. wind · mph", "#c5a5ff"],
    ["pressureChart", "p", "Pressure · mb", "#83dfd6"],
  ]) {
    const canvas = document.getElementById(id);
    if (!canvas) continue;
    const width = canvas.clientWidth || 250,
      height = 120,
      dp = Math.min(devicePixelRatio || 1, 2);
    canvas.width = width * dp;
    canvas.height = height * dp;
    const ctx = canvas.getContext("2d");
    ctx.scale(dp, dp);
    ctx.fillStyle = "#101827";
    ctx.fillRect(0, 0, width, height);
    const values = [];
    for (let i = t.o; i < t.o + t.n; i++) {
      const v = data.fix(i)[key];
      if (v) values.push(key === "usa" ? mph(v) : v);
    }
    const min = values.length ? Math.min(...values) : 0,
      max = values.length ? Math.max(...values) : 1;
    ctx.fillStyle = "#b4c1d8";
    ctx.font = "10px Segoe UI";
    ctx.fillText(title, 8, 14);
    ctx.fillText(values.length ? max.toFixed(0) : "No estimates", 8, 30);
    ctx.fillText(values.length ? min.toFixed(0) : "", 8, 105);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    let previous = false;
    for (let i = t.o; i < t.o + t.n; i++) {
      const v = data.fix(i)[key];
      if (!v) {
        previous = false;
        continue;
      }
      const x = 36 + ((data.minute[i] - start) / span) * (width - 45),
        y =
          99 -
          (((key === "usa" ? mph(v) : v) - min) / Math.max(1, max - min)) * 61;
      if (previous && data.minute[i] - data.minute[i - 1] <= 2880)
        ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      previous = true;
    }
    ctx.stroke();
    const x = 36 + ((data.minute[index] - start) / span) * (width - 45);
    ctx.strokeStyle = "#f2ebff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, 22);
    ctx.lineTo(x, 105);
    ctx.stroke();
    const fix = data.fix(index);
    canvas.title =
      utc(fix.time) +
      " · " +
      (fix[key]
        ? key === "usa"
          ? mph(fix[key]) + " mph"
          : fix[key] + " mb"
        : "Unavailable");
    canvas.onpointermove = (e) => {
      if (e.buttons && e.buttons !== 1) return;
      const at = Math.max(0, Math.min(1, (e.offsetX - 36) / (width - 45))),
        time = start + span * at;
      let best = t.o;
      for (let i = t.o + 1; i < t.o + t.n; i++)
        if (
          Math.abs(data.minute[i] - time) < Math.abs(data.minute[best] - time)
        )
          best = i;
      if (best !== index) onSeek(best);
    };
    canvas.onkeydown = (e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        onSeek(
          Math.max(
            t.o,
            Math.min(t.o + t.n - 1, index + (e.key === "ArrowRight" ? 1 : -1)),
          ),
        );
      }
    };
  }
}
