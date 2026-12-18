// Approximate subsolar point from NOAA's fractional-year solar equations.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
export function sunDirection(date) {
  const y = date.getUTCFullYear();
  const days = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 86400000;
  const day = (date - Date.UTC(y, 0, 1)) / 86400000;
  const gamma = ((2 * Math.PI) / days) * (day - 0.5);
  const c = Math.cos,
    s = Math.sin;
  const eq =
    229.18 *
    (0.000075 +
      0.001868 * c(gamma) -
      0.032077 * s(gamma) -
      0.014615 * c(2 * gamma) -
      0.040849 * s(2 * gamma));
  const decl =
    0.006918 -
    0.399912 * c(gamma) +
    0.070257 * s(gamma) -
    0.006758 * c(2 * gamma) +
    0.000907 * s(2 * gamma) -
    0.002697 * c(3 * gamma) +
    0.00148 * s(3 * gamma);
  const minutes =
    date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const lon = ((180 - (minutes + eq) / 4) * Math.PI) / 180;
  return [c(decl) * c(lon), s(decl), c(decl) * s(lon)];
}
