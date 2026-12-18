export const defaults = Object.freeze({
  graphics: "balanced",
  thickness: 1.15,
  glow: 0.85,
  labels: 11,
  ocean: "#101d32",
  background: 55,
  dayNight: false,
  oceanLabels: true,
  fade: true,
  motion: !matchMedia("(prefers-reduced-motion: reduce)").matches,
});
const ranges = {
  thickness: [0.5, 3],
  glow: [0, 2],
  labels: [8, 17],
  background: [0, 100],
};
export function cleanAppearance(value) {
  const result = { ...defaults };
  if (!value || typeof value !== "object") return result;
  for (const [key, [low, high]] of Object.entries(ranges)) {
    if (typeof value[key] === "number" && Number.isFinite(value[key]))
      result[key] = Math.max(low, Math.min(high, value[key]));
  }
  if (["low", "balanced", "high"].includes(value.graphics))
    result.graphics = value.graphics;
  if (/^#[0-9a-f]{6}$/i.test(value.ocean)) result.ocean = value.ocean;
  for (const key of ["dayNight", "oceanLabels", "fade", "motion"])
    if (typeof value[key] === "boolean") result[key] = value[key];
  return result;
}
export async function loadAppearance() {
  try {
    const response = await fetch("api/appearance");
    if (response.ok) return cleanAppearance(await response.json());
  } catch {
    /* Defaults keep the globe usable when settings cannot be read. */
  }
  return { ...defaults };
}
export function setupAppearance(settings, onChange) {
  const $ = (id) => document.getElementById(id);
  let timer = 0,
    saving = Promise.resolve();
  function values() {
    for (const key of Object.keys(defaults)) {
      const control = $("appearance-" + key);
      control[typeof defaults[key] === "boolean" ? "checked" : "value"] =
        settings[key];
      const output = $("value-" + key);
      if (output)
        output.textContent =
          key === "glow"
            ? Math.round(settings[key] * 100) + "%"
            : key === "background"
              ? settings[key] + "%"
              : settings[key].toFixed(1);
    }
  }
  function save() {
    clearTimeout(timer);
    const body = JSON.stringify(settings);
    // Serialize writes so a slower earlier response cannot overwrite the last change.
    saving = saving
      .catch(() => {})
      .then(async () => {
        const response = await fetch("api/appearance", {
          method: "POST",
          headers: { "X-Atlas": "refresh", "Content-Type": "application/json" },
          body,
        });
        if (!response.ok) throw Error("Could not save appearance.");
        $("appearanceStatus").textContent = "Appearance saved.";
      })
      .catch(() => {
        $("appearanceStatus").textContent =
          "Appearance applies for this session. Saving is unavailable.";
      });
  }
  function changed() {
    values();
    onChange(settings);
    $("appearanceStatus").textContent = "Saving appearance…";
    clearTimeout(timer);
    timer = setTimeout(save, 250);
  }
  for (const key of Object.keys(defaults)) {
    $("appearance-" + key).oninput = (event) => {
      const control = event.target;
      settings[key] =
        typeof defaults[key] === "boolean"
          ? control.checked
          : ["ocean", "graphics"].includes(key)
            ? control.value
            : +control.value;
      Object.assign(settings, cleanAppearance(settings));
      changed();
    };
  }
  $("appearanceReset").onclick = () => {
    Object.assign(settings, defaults);
    changed();
  };
  $("appearance").onclick = () => $("appearanceModal").showModal();
  $("closeAppearance").onclick = () => $("appearanceModal").close();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && timer) save();
  });
  values();
  onChange(settings);
}
