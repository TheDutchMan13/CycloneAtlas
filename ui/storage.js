export async function readState(kind, fallback = {}) {
  try {
    const r = await fetch("api/" + kind);
    if (r.ok) {
      const value = await r.json();
      if (value && typeof value === "object" && !Array.isArray(value))
        return value;
    }
  } catch {}
  return fallback;
}
export function stateWriter(kind, onStatus = () => {}) {
  let queue = Promise.resolve();
  return (value) => {
    const body = JSON.stringify(value);
    queue = queue
      .catch(() => {})
      .then(async () => {
        const r = await fetch("api/" + kind, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Atlas": "refresh" },
          body,
          keepalive: body.length < 60000,
        });
        if (!r.ok) throw Error("Save failed");
        onStatus(true);
      })
      .catch(() => onStatus(false));
    return queue;
  };
}
export function csvText(rows) {
  const cell = (value) => {
    let text = String(value ?? "");
    if (
      /^[=+@\-]/.test(text) &&
      !/^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(text)
    )
      text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return "\ufeff" + rows.map((row) => row.map(cell).join(",")).join("\r\n");
}
export async function download(name, content, type) {
  const blob =
    content instanceof Blob ? content : new Blob([content], { type });
  if (window.atlasSaveFile) {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const saved = await window.atlasSaveFile(name, base64);
    if (!saved) throw Error("Export canceled.");
    return;
  }
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
