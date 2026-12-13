/* Kosova Pop Observatory – client app (no build step). */
"use strict";

const S = { lang: localStorage.getItem("kpo_lang") || "sq", stats: null, catalog: null, grids: new Map(), charts: {}, geo: {} };
const $ = (id) => document.getElementById(id);
const SERIES_ORDER = ["g2", "ssp1", "ssp2", "ssp3", "ssp4", "ssp5"];
const SERIES_COLORS = { g2: "#111827", ssp1: "#1a9850", ssp2: "#4575b4", ssp3: "#d73027", ssp4: "#984ea3", ssp5: "#f28e2b" };
const ageGroups = () => S.stats.age?.groups || Demography.defaultGroups;
const ageLabels = () => ageGroups().map(Demography.label);

/* ------------------------------------------------------------------ i18n & formatting */
function t(k) { return (I18N[S.lang] && I18N[S.lang][k]) ?? (I18N.en[k] ?? k); }
function applyI18n() {
  document.documentElement.lang = S.lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll(".lang button").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.lang === S.lang));
  });
  document.title = t("edition_title") + " · Kosova Pop Observatory";
  $("aboutBody").innerHTML = t("about");
}
const locale = () => (S.lang === "sq" ? "sq-AL" : "en-GB");
function fmt(v, d = 0) {
  if (v == null || !isFinite(v)) return "–";
  return Number(v).toLocaleString(locale(), { maximumFractionDigits: d, minimumFractionDigits: d });
}
function fmtPct(v, d = 1) { return v == null || !isFinite(v) ? "–" : (v > 0 ? "+" : "") + fmt(v, d) + "%"; }
function seriesLabel(k) { return S.stats.series[k]?.label || k.toUpperCase(); }
function seriesKeys() { return SERIES_ORDER.filter((k) => S.stats.series[k]); }

/* ------------------------------------------------------------------ units & values */
function units(level) {
  return level === "regions" ? S.stats.units.regions : S.stats.units.municipalities;
}
function unitById(id) {
  if (id === "XK") return { id: "XK", name_sq: "Kosova", name_en: "Kosovo", area_km2: S.stats.units.regions.reduce((a, r) => a + r.area_km2, 0) };
  return S.stats.units.municipalities.find((u) => u.id === id) || S.stats.units.regions.find((u) => u.id === id);
}
function uname(u) { return S.lang === "sq" ? u.name_sq : u.name_en; }
function levelOf(id) { return id === "XK" ? "national" : id.startsWith("R") ? "regions" : "municipalities"; }
function seriesValues(k, id) {
  const s = S.stats.series[k];
  if (!s) return null;
  const lvl = levelOf(id);
  return lvl === "national" ? s.national : s[lvl][id];
}
function valueAt(k, id, year) {
  const s = S.stats.series[k];
  const i = s ? s.years.indexOf(+year) : -1;
  const v = seriesValues(k, id);
  return i >= 0 && v ? v[i] : null;
}
function allUnitOptions(sel, includeNational = true, selected) {
  sel.innerHTML = "";
  const add = (id, label, grp) => { const o = new Option(label, id); grp.appendChild(o); };
  if (includeNational) add("XK", t("kosovo"), sel);
  const g1 = document.createElement("optgroup"); g1.label = t("l_region");
  S.stats.units.regions.forEach((u) => add(u.id, uname(u), g1));
  const g2 = document.createElement("optgroup"); g2.label = t("l_muni");
  [...S.stats.units.municipalities].sort((a, b) => uname(a).localeCompare(uname(b), locale())).forEach((u) => add(u.id, uname(u), g2));
  sel.append(g1, g2);
  if (selected) [...sel.options].forEach((o) => (o.selected = [].concat(selected).includes(o.value)));
}
function fillSeries(sel, keys = seriesKeys(), keep) {
  const prev = keep ?? sel.value;
  sel.innerHTML = "";
  keys.forEach((k) => sel.appendChild(new Option(seriesLabel(k), k)));
  if (keys.includes(prev)) sel.value = prev;
}
function fillYears(sel, years, keep) {
  const prev = keep ?? sel.value;
  sel.innerHTML = "";
  years.forEach((y) => sel.appendChild(new Option(y, y)));
  if (years.map(String).includes(String(prev))) sel.value = prev;
}

/* age */
function ageAt(id, year) {
  const a = S.stats.age;
  if (!a) return null;
  const lvl = levelOf(id);
  const src = lvl === "national" ? a.national : (a[lvl] || {})[id];
  return src ? src[year] || src[String(year)] || null : null;
}
function nearestAgeYear(y) {
  const ys = S.stats.age?.years || [];
  if (!ys.length) return null;
  return ys.reduce((b, v) => (Math.abs(v - y) < Math.abs(b - y) ? v : b), ys[0]);
}
function ageIndicators(a) {
  if (!a) return null;
  const tot = (arr, i0, i1) => arr.slice(i0, i1 + 1).reduce((x, y) => x + y, 0);
  const both = a.m.map((v, i) => v + a.f[i]);
  const all = tot(both, 0, 19), young = tot(both, 0, 3), work = tot(both, 4, 13), old = tot(both, 14, 19);
  const m = tot(a.m, 0, 19), f = tot(a.f, 0, 19);
  if (!all) return null;
  return { young: (100 * young) / all, work: (100 * work) / all, old: (100 * old) / all, dep: (100 * (young + old)) / work, sexr: (100 * m) / f, total: all };
}

/* ------------------------------------------------------------------ colour */
const BLUES = [[222, 237, 251], [169, 209, 241], [111, 173, 224], [61, 132, 199], [30, 92, 160], [11, 57, 115]];
function blueRamp(x) {
  x = Math.min(1, Math.max(0, x)) * (BLUES.length - 1);
  const i = Math.min(BLUES.length - 2, Math.floor(x)), f = x - i;
  return BLUES[i].map((c, j) => Math.round(c + (BLUES[i + 1][j] - c) * f));
}
const DIV = [[103, 0, 31], [178, 24, 43], [214, 96, 77], [244, 165, 130], [253, 219, 199], [247, 247, 247], [209, 229, 240], [146, 197, 222], [67, 147, 195], [33, 102, 172], [5, 48, 97]];
function diverging(x) { // x in [-1,1]; negative = red (decline), positive = blue (growth)
  x = (Math.min(1, Math.max(-1, x)) + 1) / 2 * (DIV.length - 1);
  const i = Math.min(DIV.length - 2, Math.floor(x)), f = x - i;
  return DIV[i].map((c, j) => Math.round(c + (DIV[i + 1][j] - c) * f));
}
const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
function quantileBreaks(vals, n = 7) {
  const v = vals.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return [0];
  const br = [];
  for (let i = 1; i < n; i++) br.push(v[Math.floor((i / n) * (v.length - 1))]);
  return [...new Set(br)];
}
function makeScale(metric, vals) {
  const diverge = metric === "chg" || metric === "chgabs";
  if (diverge) {
    const m = Math.max(...vals.filter(Number.isFinite).map(Math.abs), 1e-9);
    return { diverge, max: m, color: (v) => rgb(diverging(v / m)) };
  }
  const br = quantileBreaks(vals);
  const cls = (v) => { let i = 0; while (i < br.length && v > br[i]) i++; return i; };
  return { diverge, breaks: br, color: (v) => rgb(blueRamp(cls(v) / Math.max(1, br.length))), min: Math.min(...vals.filter(Number.isFinite)), max: Math.max(...vals.filter(Number.isFinite)) };
}

/* ------------------------------------------------------------------ data loading */
async function getJSON(url) { const r = await fetch(url, { cache: "no-cache" }); if (!r.ok) throw new Error(url + " " + r.status); return r.json(); }
async function loadGrid(key, year) {
  const k = `${key}_${year}`;
  if (!S.grids.has(k)) S.grids.set(k, getJSON(`data/grid/${k}.json`));
  return S.grids.get(k);
}
// Color table used by WorldPop raster PNGs in the published data package.
const RASTER_PALETTE = [
  "44015444025544035745055845065a45085b46095c460b5e460c5f460e61470f62471163471265471466471567471669",
  "47186a48196b481a6c481c6e481d6f481e70482071482172482273482374472575472676472777472878472a79472b7a",
  "472c7b462d7c462f7c46307d46317e45327f45347f453580453681443781443982433a83433b83433c84423d84423e85",
  "4240854141864142864043874044873f45873f47883e48883e49893d4a893d4b893d4c893c4d8a3c4e8a3b508a3b518a",
  "3a528b3a538b39548b39558b38568b38578c37588c37598c365a8c365b8c355c8c355d8c345e8d345f8d33608d33618d",
  "32628d32638d31648d31658d31668d30678d30688d2f698d2f6a8d2e6b8e2e6c8e2e6d8e2d6e8e2d6f8e2c708e2c718e",
  "2c728e2b738e2b748e2a758e2a768e2a778e29788e29798e287a8e287a8e287b8e277c8e277d8e277e8e267f8e26808e",
  "26818e25828e25838d24848d24858d24868d23878d23888d23898d22898d228a8d228b8d218c8d218d8c218e8c208f8c",
  "20908c20918c1f928c1f938b1f948b1f958b1f968b1e978a1e988a1e998a1e998a1e9a891e9b891e9c891e9d881e9e88",
  "1e9f881ea0871fa1871fa2861fa38620a48520a58521a68521a78422a78423a88323a98224aa8225ab8126ac8127ad80",
  "28ae7f29af7f2ab07e2bb17d2cb17d2eb27c2fb37b30b47a32b57a33b67935b77836b87738b97639b9763bba753dbb74",
  "3ebc7340bd7242be7144be7045bf6f47c06e49c16d4bc26c4dc26b4fc36951c46853c56755c66657c66559c7645bc862",
  "5ec96160c96062ca5f64cb5d67cc5c69cc5b6bcd596dce5870ce5672cf5574d05477d05279d1517cd24f7ed24e81d34c",
  "83d34b86d44988d5478bd5468dd64490d64392d74195d73f97d83e9ad83c9dd93a9fd938a2da37a5da35a7db33aadb32",
  "addc30afdc2eb2dd2cb5dd2bb7dd29bade27bdde26bfdf24c2df22c5df21c7e01fcae01ecde01dcfe11cd2e11bd4e11a",
  "d7e219dae218dce218dfe318e1e318e4e318e7e419e9e419ece41aeee51bf1e51cf3e51ef6e61ff8e621fae622fde724",
].join("");
const rasterCache = new Map();
async function loadBlueRaster(path) {
  if (rasterCache.has(path)) return rasterCache.get(path);
  const pending = (async () => {
    const image = new Image();
    image.src = "data/" + path;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const source = RASTER_PALETTE.match(/.{6}/g).map((key) =>
      [0, 2, 4].map((offset) => parseInt(key.slice(offset, offset + 2), 16)));
    const rgbCache = new Map();
    for (let i = 0; i < rgba.data.length; i += 4) {
      if (rgba.data[i + 3] === 0) continue;
      const r = rgba.data[i], g = rgba.data[i + 1], b = rgba.data[i + 2];
      const key = (r << 16) | (g << 8) | b;
      if (!rgbCache.has(key)) {
        let best = Infinity, match = 0;
        source.forEach(([pr, pg, pb], j) => {
          const distance = (pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2;
          if (distance < best) { best = distance; match = j; }
        });
        rgbCache.set(key, blueRamp(match / (source.length - 1)));
      }
      rgba.data.set(rgbCache.get(key), i);
    }
    ctx.putImageData(rgba, 0, 0);
    return canvas;
  })();
  if (rasterCache.size >= 2) rasterCache.delete(rasterCache.keys().next().value);
  rasterCache.set(path, pending);
  try { return await pending; } catch (error) { rasterCache.delete(path); throw error; }
}
function gridBounds(g) { return [[g.north - g.h * g.dy, g.west], [g.north, g.west + g.w * g.dx]]; }
function cellAreaKm2(g, row) {
  const lat = g.north - (row + 0.5) * g.dy;
  return g.dx * 111.32 * Math.cos((lat * Math.PI) / 180) * g.dy * 110.57;
}

/* ------------------------------------------------------------------ export helpers */
function download(name, blobOrUrl) {
  const a = document.createElement("a");
  a.download = name;
  a.href = typeof blobOrUrl === "string" ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  document.body.appendChild(a); a.click(); a.remove();
}
function toCSV(rows) {
  return "﻿" + rows.map((r) => r.map((c) => { const s = c == null ? "" : String(c); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n");
}
function downloadCSV(name, rows) { download(name, new Blob([toCSV(rows)], { type: "text/csv;charset=utf-8" })); }
const CSV = {}; // registry: name -> () => rows

const whiteBg = { id: "whiteBg", beforeDraw(c) { const x = c.ctx; x.save(); x.globalCompositeOperation = "destination-over"; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.restore(); } };
function chart(id, cfg) {
  if (S.charts[id]) S.charts[id].destroy();
  cfg.plugins = [...(cfg.plugins || []), whiteBg];
  cfg.options = Object.assign({ responsive: true, maintainAspectRatio: false, animation: false }, cfg.options || {});
  S.charts[id] = new Chart($(id), cfg);
  return S.charts[id];
}
const source = () => `WorldPop / FuturePop (CC BY 4.0) · ${S.stats.updated || ""}`;

/* ================================================================== OVERVIEW */
function renderOverview() {
  const st = S.stats.series;
  const k = [];
  if (st.g2) {
    const ys = st.g2.years, now = new Date().getFullYear();
    const yNow = ys.includes(now) ? now : ys[ys.length - 1];
    k.push([`${t("k_now")} ${yNow}`, fmt(valueAt("g2", "XK", yNow)), "WorldPop Global2"]);
    if (ys.includes(2030)) k.push([t("k_2030"), fmt(valueAt("g2", "XK", 2030)), fmtPct(100 * (valueAt("g2", "XK", 2030) / valueAt("g2", "XK", yNow) - 1)) + ` vs ${yNow}`]);
  }
  if (st.ssp2 && st.ssp2.years.includes(2050)) k.push([t("k_2050"), fmt(valueAt("ssp2", "XK", 2050)), "FuturePop"]);
  const v2100 = seriesKeys().filter((s) => s.startsWith("ssp")).map((s) => valueAt(s, "XK", 2100)).filter((v) => v != null);
  if (v2100.length) k.push([t("k_2100"), `${fmt(Math.min(...v2100) / 1e6, 2)}–${fmt(Math.max(...v2100) / 1e6, 2)} M`, "FuturePop"]);
  $("kpis").innerHTML = k.map(([a, b, c]) => `<div class="kpi"><div class="kl">${a}</div><div class="kv">${b}</div><div class="ks">${c}</div></div>`).join("");

  const ds = seriesKeys().map((s) => ({
    label: seriesLabel(s), data: st[s].years.map((y, i) => ({ x: y, y: st[s].national[i] })),
    borderColor: SERIES_COLORS[s], backgroundColor: SERIES_COLORS[s], borderWidth: s === "g2" ? 3 : 2, pointRadius: s === "g2" ? 2 : 1.5, tension: 0.25,
  }));
  chart("chNat", { type: "line", data: { datasets: ds }, options: {
    scales: { x: { type: "linear", ticks: { stepSize: 10, callback: (v) => v } }, y: { ticks: { callback: (v) => fmt(v / 1e6, 2) + " M" } } },
    plugins: { tooltip: { mode: "index", intersect: false, callbacks: { label: (c) => `${c.dataset.label}: ${fmt(c.parsed.y)}` } }, legend: { position: "bottom" } },
    interaction: { mode: "nearest", intersect: false } } });
  CSV.nat = () => {
    const years = [...new Set(seriesKeys().flatMap((s) => st[s].years))].sort((a, b) => a - b);
    return [["year", ...seriesKeys()], ...years.map((y) => [y, ...seriesKeys().map((s) => valueAt(s, "XK", y) ?? "")])];
  };
  const ssp = I18N[S.lang].ssp;
  $("sspExplain").innerHTML = Object.entries(ssp).map(([k2, [a, b]]) =>
    `<div class="ssp" style="border-color:${SERIES_COLORS[k2.toLowerCase()]}"><b>${k2} · ${a}</b><span>${b}</span></div>`).join("");
}

/* ================================================================== MAP */
const M = { map: null, layer: null, overlay: null, outline: null, grid: null, scale: null, vals: null };
function initMap() {
  M.map = L.map("leaf", { zoomSnap: 0.25, preferCanvas: true }).setView([42.58, 20.9], 8.5);
  L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
    attribution: '&copy; OpenStreetMap &copy; CARTO · Data: <a href="https://www.worldpop.org">WorldPop</a>', maxZoom: 16, crossOrigin: true }).addTo(M.map);
  M.map.fitBounds(L.geoJSON(S.geo.muni).getBounds(), { padding: [10, 10] });
  M.map.on("mousemove", onMapHover);
  M.map.on("mouseout", () => ($("mHover").style.display = "none"));
  M.map.on("click", (e) => { if ($("mLayer").value === "grid") onMapHover(e, true); });
  ["mLayer", "mSeries", "mMetric", "mBase"].forEach((id) => $(id).onchange = (() => mapControls(id)));
  $("mYear").oninput = (() => renderMap());
  $("mExportPng").onclick = exportMapPNG;
  $("mExportGeo").onclick = exportGeoJSON;
  $("mExportCsv").onclick = () => downloadCSV(`kosova_${mapState().series}_${mapState().metric}_${mapState().year}.csv`, mapCSV());
  mapControls();
}
function mapState() {
  const yrs = mapYears();
  return { layer: $("mLayer").value, series: $("mSeries").value, metric: $("mMetric").value, year: yrs[+$("mYear").value] ?? yrs[yrs.length - 1], base: +$("mBase").value, years: yrs };
}
const isAgeMetric = (m) => Demography.isAge(m) || ["dep", "sexr"].includes(m);
function metricLabel(metric) {
  if (!metric.startsWith("age:")) return t("m_" + metric);
  const group = metric.slice(4), groups = ageGroups();
  return t("age_prefix") + " " + Demography.label(group, groups.indexOf(group), groups) + " (%)";
}
function mapYears() {
  const layer = $("mLayer").value, metric = $("mMetric").value, s = $("mSeries").value;
  if (layer === "r100") return Object.keys(S.stats.img100?.files || {}).map(Number).sort((a, b) => a - b);
  if (isAgeMetric(metric) && layer !== "grid") return S.stats.age?.years || [];
  if (layer === "grid") return S.stats.grids?.[s] || [];
  return S.stats.series[s]?.years || [];
}
function mapControls(changed) {
  const mm = $("mMetric"), previousMetric = mm.value, layerSelect = $("mLayer");
  mm.querySelector("optgroup")?.remove();
  if (S.stats.age) mm.append(Demography.options(ageGroups(), t("age_details"), t("age_prefix")));
  mm.value = previousMetric;
  if (changed === "mMetric" && isAgeMetric(mm.value) && ["grid", "r100"].includes(layerSelect.value)) layerSelect.value = "muni";
  const layer = layerSelect.value;
  if ((isAgeMetric(mm.value) && (!S.stats.age || ["grid", "r100"].includes(layer))) ||
      (layer === "r100" && mm.value !== "pop")) mm.value = "pop";
  const age = isAgeMetric(mm.value);
  const keys = layer === "grid" ? seriesKeys().filter((k) => S.stats.grids?.[k]?.length) : layer === "r100" || age ? ["g2"] : seriesKeys();
  fillSeries($("mSeries"), keys);
  $("mSeries").disabled = age;
  $("mAgeNotice").hidden = !age;
  $("mAgeNotice").textContent = age ? t("age_map_source") : "";
  [...mm.options].forEach((option) => {
    option.disabled = (isAgeMetric(option.value) && !S.stats.age) ||
      (layer === "r100" && option.value !== "pop" && !isAgeMetric(option.value));
  });
  const yrs = mapYears();
  const slider = $("mYear"); const prevYear = M.year;
  slider.min = 0; slider.max = Math.max(0, yrs.length - 1); slider.step = 1;
  const idx = yrs.indexOf(prevYear); slider.value = idx >= 0 ? idx : yrs.length - 1;
  fillYears($("mBase"), yrs, $("mBase").value || yrs[0]);
  $("mBaseWrap").style.display = ["chg", "chgabs"].includes(mm.value) ? "" : "none";
  renderMap();
}
function choroValues(level, st) {
  const out = {};
  units(level).forEach((u) => {
    let v = null;
    if (isAgeMetric(st.metric)) {
      const profile = ageAt(u.id, st.year);
      v = Demography.isAge(st.metric) ? Demography.share(profile, ageGroups(), st.metric)
        : ageIndicators(profile)?.[st.metric] ?? null;
    } else {
      const p = valueAt(st.series, u.id, st.year);
      if (st.metric === "pop") v = p;
      else if (st.metric === "dens") v = p / u.area_km2;
      else { const b = valueAt(st.series, u.id, st.base); v = st.metric === "chg" ? 100 * (p / b - 1) : p - b; }
    }
    out[u.id] = v;
  });
  return out;
}
function metricFmt(metric, v) {
  if (!Number.isFinite(v)) return "–";
  if (metric === "chg") return fmtPct(v);
  if (metric === "chgabs") return (v > 0 ? "+" : "") + fmt(v);
  if (Demography.isAge(metric)) return fmt(v, 1) + "%";
  if (["dep", "sexr", "dens"].includes(metric)) return fmt(v, 1);
  return fmt(v);
}
async function renderMap() {
  const st = mapState();
  const revision = M.revision = (M.revision || 0) + 1;
  M.year = st.year;
  $("mYearLbl").textContent = st.year ?? "–";
  if (M.layer) { M.map.removeLayer(M.layer); M.layer = null; }
  if (M.overlay) { M.map.removeLayer(M.overlay); M.overlay = null; }
  if (M.outline) { M.map.removeLayer(M.outline); M.outline = null; }
  M.grid = null;
  if (st.year == null) { $("mLegend").innerHTML = ""; return; }
  if (st.layer === "muni" || st.layer === "region") {
    const level = st.layer === "muni" ? "municipalities" : "regions";
    const vals = choroValues(level, st);
    M.vals = vals;
    M.scale = makeScale(st.metric, Object.values(vals));
    M.layer = L.geoJSON(st.layer === "muni" ? S.geo.muni : S.geo.region, {
      style: (f) => ({ color: "#fff", weight: 1, fillOpacity: 0.85, fillColor: vals[f.properties.id] == null ? "#ccc" : M.scale.color(vals[f.properties.id]) }),
      onEachFeature: (f, lyr) => {
        const u = unitById(f.properties.id);
        lyr.bindTooltip(`<b>${uname(u)}</b><br>${metricFmt(st.metric, vals[u.id])}`, { sticky: true });
        lyr.on("click", () => lyr.bindPopup(unitPopup(u.id, st)).openPopup());
        lyr.on("mouseover", () => lyr.setStyle({ weight: 3, color: "#111" }));
        lyr.on("mouseout", () => lyr.setStyle({ weight: 1, color: "#fff" }));
      },
    }).addTo(M.map);
    legendChoro(st);
  } else if (st.layer === "grid") {
    const g = await loadGrid(st.series, st.year);
    let base = null;
    if (["chg", "chgabs"].includes(st.metric)) base = await loadGrid(st.series, st.base);
    if (revision !== M.revision) return;
    const disp = gridDisplay(g, st.metric, base);
    M.grid = { g, disp, metric: st.metric };
    const cv = gridCanvas(g, disp.values, disp.color);
    M.overlay = L.imageOverlay(cv.toDataURL(), gridBounds(g), { opacity: 0.9, className: "pixelated" }).addTo(M.map);
    addOutline();
    legendGrid(disp, st);
  } else if (st.layer === "r100") {
    const im = S.stats.img100;
    const canvas = await loadBlueRaster(im.files[st.year]);
    if (revision !== M.revision) return;
    M.overlay = L.imageOverlay(canvas.toDataURL(), im.bounds, { opacity: 0.95, className: "pixelated" }).addTo(M.map);
    addOutline();
    legendLog(im.vmax, t("people") + " / ~0.01 km²");
  }
}
function addOutline() {
  M.outline = L.geoJSON(S.geo.muni, { style: { color: "#222", weight: 0.6, fill: false, opacity: 0.7 }, interactive: false }).addTo(M.map);
}
function gridDisplay(g, metric, base) {
  const n = g.values.length, out = new Float32Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const v = g.values[i];
    if (v < 0) continue;
    if (metric === "dens") out[i] = v / cellAreaKm2(g, Math.floor(i / g.w));
    else if (metric === "chgabs" && base) out[i] = v - Math.max(0, base.values[i]);
    else if (metric === "chg" && base) { const b = base.values[i]; out[i] = b >= 5 ? 100 * (v / b - 1) : NaN; }
    else out[i] = v;
  }
  const finite = Array.from(out).filter(isFinite);
  if (metric === "chg" || metric === "chgabs") {
    const sorted = finite.map(Math.abs).sort((a, b) => a - b);
    const m = sorted[Math.floor(sorted.length * 0.98)] || 1;
    return { values: out, diverge: true, max: m, color: (v) => (isFinite(v) ? diverging(v / m) : null) };
  }
  const pos = finite.filter((v) => v > 0).sort((a, b) => a - b);
  const vmax = pos[Math.floor(pos.length * 0.995)] || 1;
  return { values: out, vmax, color: (v) => (isFinite(v) && v > 0.5 ? blueRamp(Math.log1p(v) / Math.log1p(vmax)) : null) };
}
function gridCanvas(g, values, color) {
  const cv = document.createElement("canvas"); cv.width = g.w; cv.height = g.h;
  const ctx = cv.getContext("2d"), img = ctx.createImageData(g.w, g.h);
  for (let i = 0; i < values.length; i++) {
    const c = color(values[i]);
    if (!c) continue;
    img.data[i * 4] = c[0]; img.data[i * 4 + 1] = c[1]; img.data[i * 4 + 2] = c[2]; img.data[i * 4 + 3] = 235;
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}
function onMapHover(e, force) {
  const h = $("mHover");
  if (!M.grid) { h.style.display = "none"; return; }
  const g = M.grid.g, c = Math.floor((e.latlng.lng - g.west) / g.dx), r = Math.floor((g.north - e.latlng.lat) / g.dy);
  if (c < 0 || r < 0 || c >= g.w || r >= g.h || g.values[r * g.w + c] < 0) { h.style.display = "none"; return; }
  const v = M.grid.disp.values[r * g.w + c];
  h.innerHTML = `${t("cell")} 1 km · ${e.latlng.lat.toFixed(3)}, ${e.latlng.lng.toFixed(3)}<br><b>${metricFmt(M.grid.metric, v)}</b> ${M.grid.metric === "pop" ? t("people") : ""}`;
  h.style.display = "block";
}
function legendChoro(st) {
  const sc = M.scale; let html = `<div class="lt">${metricLabel(st.metric)} · ${st.year}</div>`;
  if (sc.diverge) html += divLegend(sc.max, st.metric);
  else {
    const b = [sc.min, ...sc.breaks, sc.max];
    for (let i = 0; i < b.length - 1; i++) html += `<div class="li"><i style="background:${sc.color((b[i] + b[i + 1]) / 2 + 1e-9)}"></i>${metricFmt(st.metric, b[i])} – ${metricFmt(st.metric, b[i + 1])}</div>`;
  }
  $("mLegend").innerHTML = html;
}
function divLegend(max, metric) {
  const stops = [-1, -0.5, 0, 0.5, 1];
  return `<div class="bar" style="background:linear-gradient(90deg,${stops.map((s) => rgb(diverging(s))).join(",")})"></div><div class="bl"><span>${metricFmt(metric, -max)}</span><span>0</span><span>${metricFmt(metric, max)}</span></div>`;
}
function legendGrid(d, st) {
  if (d.diverge) $("mLegend").innerHTML = `<div class="lt">${metricLabel(st.metric)} ${st.base}→${st.year}</div>` + divLegend(d.max, st.metric);
  else legendLog(d.vmax, st.metric === "dens" ? t("people_km2") : t("people") + " / " + t("cell").toLowerCase());
}
function legendLog(vmax, unit) {
  const stops = [0, 0.25, 0.5, 0.75, 1];
  const lab = (x) => fmt(Math.expm1(x * Math.log1p(vmax)));
  $("mLegend").innerHTML = `<div class="lt">${unit}</div><div class="bar" style="background:linear-gradient(90deg,${stops.map((s) => rgb(blueRamp(s))).join(",")})"></div><div class="bl"><span>1</span><span>${lab(0.5)}</span><span>${lab(1)}+</span></div>`;
}
function sparkSVG(vals, years, color = "#4575b4") {
  const w = 220, h = 50, mn = Math.min(...vals), mx = Math.max(...vals), rg = mx - mn || 1;
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * w},${h - ((v - mn) / rg) * (h - 6) - 3}`).join(" ");
  return `<svg width="${w}" height="${h + 14}" class="spark"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2"/><text x="0" y="${h + 12}">${years[0]}</text><text x="${w}" y="${h + 12}" text-anchor="end">${years[years.length - 1]}</text></svg>`;
}
function unitPopup(id, st) {
  const u = unitById(id);
  const s = S.stats.series[st.series] ? st.series : "g2";
  const vals = seriesValues(s, id), years = S.stats.series[s].years;
  const p = valueAt(s, id, st.year) ?? vals[vals.length - 1];
  const ageYear = S.stats.age?.years.includes(st.year) ? st.year : null;
  const ind = ageYear === null ? null : ageIndicators(ageAt(id, ageYear));
  let html = `<div class="pop"><h3>${uname(u)}</h3><table>
   <tr><td>${t("population")} ${st.year}</td><td><b>${fmt(p)}</b></td></tr>
   <tr><td>${t("area")}</td><td>${fmt(u.area_km2, 1)}</td></tr>
   <tr><td>${t("density")}</td><td>${fmt(p / u.area_km2, 1)} ${t("people_km2")}</td></tr>
   <tr><td>${t("change_pct")} ${years[0]}→${years[years.length - 1]}</td><td>${fmtPct(100 * (vals[vals.length - 1] / vals[0] - 1))}</td></tr>`;
  if (isAgeMetric(st.metric)) html += `<tr><td>${metricLabel(st.metric)} · ${st.year}</td><td><b>${metricFmt(st.metric, choroValues(levelOf(id), st)[id])}</b></td></tr>`;
  if (ind) html += `<tr><td>${t("y0_14")} / ${t("y65")} · ${ageYear}</td><td>${fmt(ind.young, 1)}% / ${fmt(ind.old, 1)}%</td></tr>`;
  html += `</table><div class="ps">${seriesLabel(s)}</div>${sparkSVG(vals, years, SERIES_COLORS[s])}</div>`;
  return html;
}
function mapCSV() {
  const st = mapState();
  if (st.layer === "grid" && M.grid) {
    const g = M.grid.g, rows = [["lon", "lat", st.metric]];
    for (let i = 0; i < g.values.length; i++) {
      if (g.values[i] < 0) continue;
      const r = Math.floor(i / g.w), c = i % g.w;
      rows.push([(g.west + (c + 0.5) * g.dx).toFixed(5), (g.north - (r + 0.5) * g.dy).toFixed(5), isFinite(M.grid.disp.values[i]) ? +M.grid.disp.values[i].toFixed(2) : ""]);
    }
    return rows;
  }
  const level = st.layer === "region" ? "regions" : "municipalities";
  const vals = choroValues(level, st);
  return [["id", "name_sq", "name_en", "year", st.metric], ...units(level).map((u) => [u.id, u.name_sq, u.name_en, st.year, vals[u.id] == null ? "" : +vals[u.id].toFixed(3)])];
}
function exportGeoJSON() {
  const st = mapState();
  const level = st.layer === "region" ? "regions" : "municipalities";
  const src = level === "regions" ? S.geo.region : S.geo.muni;
  const fc = JSON.parse(JSON.stringify(src));
  fc.features.forEach((f) => {
    const id = f.properties.id;
    seriesKeys().forEach((s) => S.stats.series[s].years.forEach((y, i) => { f.properties[`${s}_${y}`] = S.stats.series[s][level][id][i]; }));
    const ind = ageIndicators(ageAt(id, nearestAgeYear(st.year)));
    if (ind) Object.assign(f.properties, { age_year: nearestAgeYear(st.year), pct_0_14: +ind.young.toFixed(2), pct_65plus: +ind.old.toFixed(2), dependency_ratio: +ind.dep.toFixed(2) });
  });
  download(`kosova_${level}.geojson`, new Blob([JSON.stringify(fc)], { type: "application/geo+json" }));
}

/* static cartographic export (no basemap tiles, so it is clean and print-ready) */
async function exportMapPNG() {
  const st = mapState(), W = +$("mExportSize").value, s = W / 1600;
  const [[south, west], [north, east]] = [[41.83, 19.97], [43.29, 21.82]];
  const k = Math.cos((42.55 * Math.PI) / 180);
  const mapW = W * 0.72, scale = mapW / ((east - west) * k), mapH = (north - south) * scale;
  const top = 110 * s, H = Math.round(top + mapH + 70 * s);
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const x = cv.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, W, H);
  const P = (lon, lat) => [30 * s + (lon - west) * k * scale, top + (north - lat) * scale];
  const drawGeo = (fc, fill, stroke, lw) => fc.features.forEach((f) => {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    x.beginPath();
    polys.forEach((poly) => poly.forEach((ring) => ring.forEach(([lo, la], i) => { const [px, py] = P(lo, la); i ? x.lineTo(px, py) : x.moveTo(px, py); })));
    if (fill) { x.fillStyle = fill(f); x.fill("evenodd"); }
    if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw * s; x.stroke(); }
  });
  if (st.layer === "muni" || st.layer === "region") {
    drawGeo(st.layer === "muni" ? S.geo.muni : S.geo.region, (f) => (M.vals[f.properties.id] == null ? "#ddd" : M.scale.color(M.vals[f.properties.id])), "#fff", 1);
  } else {
    drawGeo(S.geo.muni, () => "#f2f2f2", null, 0);
    let img, b;
    if (st.layer === "grid" && M.grid) { img = gridCanvas(M.grid.g, M.grid.disp.values, M.grid.disp.color); b = gridBounds(M.grid.g); }
    else { img = await loadBlueRaster(S.stats.img100.files[st.year]); b = S.stats.img100.bounds; }
    const [x0, y0] = P(b[0][1], b[1][0]), [x1, y1] = P(b[1][1], b[0][0]);
    x.imageSmoothingEnabled = false; x.drawImage(img, x0, y0, x1 - x0, y1 - y0);
  }
  drawGeo(S.geo.muni, null, "rgba(40,40,40,.65)", 0.7);
  drawGeo(S.geo.region, null, "#111", 1.6);
  if (st.layer !== "grid" && st.layer !== "r100") { // labels
    x.font = `${11 * s}px system-ui, sans-serif`; x.textAlign = "center"; x.fillStyle = "#111";
    S.geo.muni.features.forEach((f) => {
      const lp = labelPoint(f.geometry); const [px, py] = P(lp[0], lp[1]);
      x.lineWidth = 3 * s; x.strokeStyle = "rgba(255,255,255,.85)"; const nm = uname(unitById(f.properties.id));
      x.strokeText(nm, px, py); x.fillText(nm, px, py);
    });
  }
  x.textAlign = "left"; x.fillStyle = "#111";
  x.font = `600 ${30 * s}px system-ui, sans-serif`;
  const titleMetric = st.layer === "r100" ? t("m_pop") + " 100 m" : metricLabel(st.metric);
  x.fillText(`${t("kosovo")} · ${titleMetric}`, 30 * s, 50 * s);
  x.font = `${18 * s}px system-ui, sans-serif`; x.fillStyle = "#444";
  const sub = st.layer === "r100" ? "WorldPop Global2" : seriesLabel(st.series);
  x.fillText(`${sub} · ${["chg", "chgabs"].includes(st.metric) ? st.base + "→" : ""}${st.year}`, 30 * s, 82 * s);
  // legend
  const lx = 30 * s + mapW + 30 * s; let ly = top + 20 * s;
  x.font = `600 ${15 * s}px system-ui, sans-serif`; x.fillStyle = "#111";
  x.fillText($("mLegend").querySelector(".lt")?.textContent || "", lx, ly, W - lx - 20 * s); ly += 16 * s;
  x.font = `${13 * s}px system-ui, sans-serif`;
  const items = $("mLegend").querySelectorAll(".li");
  if (items.length) items.forEach((it) => { x.fillStyle = it.querySelector("i").style.background; x.fillRect(lx, ly, 22 * s, 16 * s); x.fillStyle = "#222"; x.fillText(it.textContent, lx + 30 * s, ly + 13 * s, W - lx - 50 * s); ly += 24 * s; });
  else {
    const gw = W - lx - 30 * s, gr = x.createLinearGradient(lx, 0, lx + gw, 0);
    const bar = $("mLegend").querySelector(".bar"), cols = (bar?.style.background.match(/rgb\([^)]+\)/g) || []);
    cols.forEach((c, i) => gr.addColorStop(i / Math.max(1, cols.length - 1), c));
    x.fillStyle = gr; x.fillRect(lx, ly, gw, 18 * s); ly += 36 * s; x.fillStyle = "#222";
    const lbl = [...($("mLegend").querySelectorAll(".bl span"))].map((e) => e.textContent);
    if (lbl.length) { x.fillText(lbl[0], lx, ly); x.textAlign = "center"; x.fillText(lbl[1], lx + gw / 2, ly); x.textAlign = "right"; x.fillText(lbl[2], lx + gw, ly); x.textAlign = "left"; }
  }
  // north arrow + scale bar
  const nx = W - 50 * s, ny = H - 160 * s;
  x.beginPath(); x.moveTo(nx, ny - 30 * s); x.lineTo(nx - 10 * s, ny); x.lineTo(nx + 10 * s, ny); x.closePath(); x.fillStyle = "#111"; x.fill();
  x.font = `600 ${14 * s}px system-ui`; x.textAlign = "center"; x.fillText("N", nx, ny + 18 * s); x.textAlign = "left";
  const km20 = (20 / (111.32 * k)) * k * scale; const sx = 30 * s, sy = top + mapH + 25 * s;
  x.fillRect(sx, sy, km20, 5 * s); x.font = `${12 * s}px system-ui`; x.fillText("20 km", sx + km20 + 8 * s, sy + 6 * s);
  x.fillStyle = "#666"; x.font = `${12 * s}px system-ui`;
  x.fillText(`${source()} · ${location.host || "kosova-pop-observatory"} · geoBoundaries`, 30 * s, H - 18 * s);
  cv.toBlob((b) => download(`kosova_harta_${st.layer}_${st.series}_${st.metric}_${st.year}.png`, b));
}
function labelPoint(geom) {
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
  let best = null, bestA = -1;
  polys.forEach((p) => { const r = p[0]; let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = r; } });
  let cx = 0, cy = 0, A = 0;
  for (let i = 0; i < best.length - 1; i++) { const f = best[i][0] * best[i + 1][1] - best[i + 1][0] * best[i][1]; cx += (best[i][0] + best[i + 1][0]) * f; cy += (best[i][1] + best[i + 1][1]) * f; A += f; }
  return A ? [cx / (3 * A), cy / (3 * A)] : best[0];
}

/* ================================================================== ANIMATION */
const A = { timer: null, i: 0, frames: null, rec: null };
function initAnim() {
  fillSeries($("aSeries"), seriesKeys().filter((k) => S.stats.grids?.[k]?.length), "ssp2");
  ["aSeries", "aMode"].forEach((id) => $(id).onchange = (prepAnim));
  $("aYear").oninput = (() => { A.i = +$("aYear").value; drawFrame(); });
  $("aPlay").onclick = () => (A.timer ? stopAnim() : playAnim());
  $("aSpeed").onchange = () => { if (A.timer) { stopAnim(); playAnim(); } };
  $("aFrame").onclick = () => $("aCanvas").toBlob((b) => download(`kosova_${$("aSeries").value}_${A.frames.years[A.i]}.png`, b));
  $("aRec").onclick = recordAnim;
  const an = S.stats.animations || {};
  $("aGifs").innerHTML = Object.keys(an).length ? `<h3>${t("gifs")}</h3><div class="gifrow">${Object.entries(an).map(([k, p]) =>
    `<a href="data/${p}" download><img src="data/${p}" loading="lazy" alt="${k}"><span>${seriesLabel(k)}</span></a>`).join("")}</div>` : "";
  prepAnim();
}
async function prepAnim() {
  stopAnim();
  const s = $("aSeries").value, years = S.stats.grids?.[s] || [];
  if (!years.length) return;
  const grids = await Promise.all(years.map((y) => loadGrid(s, y)));
  let vmax = 0;
  grids.forEach((g) => { const p = g.values.filter((v) => v > 0).sort((a, b) => a - b); vmax = Math.max(vmax, p[Math.floor(p.length * 0.995)] || 0); });
  const sv = S.stats.series[s];
  let cmax = 1;
  if (sv) sv.years.forEach((y, i) => S.stats.units.municipalities.forEach((u) => { cmax = Math.max(cmax, Math.abs(100 * (sv.municipalities[u.id][i] / sv.municipalities[u.id][0] - 1))); }));
  A.frames = { s, years, grids, vmax, cmax };
  $("aYear").min = 0; $("aYear").max = years.length - 1; A.i = Math.min(A.i, years.length - 1); $("aYear").value = A.i;
  drawFrame();
}
function drawFrame() {
  const F = A.frames; if (!F) return;
  const cv = $("aCanvas"), x = cv.getContext("2d"), W = cv.width, H = cv.height;
  const y = F.years[A.i], g = F.grids[A.i];
  x.fillStyle = "#fff"; x.fillRect(0, 0, W, H);
  const [west, south, east, north] = [19.97, 41.83, 21.82, 43.29], k = Math.cos((42.55 * Math.PI) / 180);
  const sc = Math.min((W - 60) / ((east - west) * k), (H - 190) / (north - south));
  const ox = (W - (east - west) * k * sc) / 2, oy = 110;
  const P = (lo, la) => [ox + (lo - west) * k * sc, oy + (north - la) * sc];
  const path = (f) => { const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates; x.beginPath(); polys.forEach((p) => p.forEach((r) => r.forEach(([lo, la], i) => { const [a, b] = P(lo, la); i ? x.lineTo(a, b) : x.moveTo(a, b); }))); };
  if ($("aMode").value === "grid") {
    const img = gridCanvas(g, g.values.map((v) => (v < 0 ? NaN : v)), (v) => (isFinite(v) && v > 0.5 ? blueRamp(Math.log1p(v) / Math.log1p(F.vmax)) : null));
    S.geo.muni.features.forEach((f) => { path(f); x.fillStyle = "#f1f1f1"; x.fill("evenodd"); });
    const b = gridBounds(g), [x0, y0] = P(b[0][1], b[1][0]), [x1, y1] = P(b[1][1], b[0][0]);
    x.imageSmoothingEnabled = false; x.drawImage(img, x0, y0, x1 - x0, y1 - y0);
    S.geo.muni.features.forEach((f) => { path(f); x.strokeStyle = "rgba(30,30,30,.55)"; x.lineWidth = 0.7; x.stroke(); });
    const gr = x.createLinearGradient(40, 0, W - 40, 0); [0, .25, .5, .75, 1].forEach((s) => gr.addColorStop(s, rgb(blueRamp(s))));
    x.fillStyle = gr; x.fillRect(40, H - 62, W - 80, 14); x.fillStyle = "#333"; x.font = "15px system-ui";
    x.fillText(`1  →  ${fmt(F.vmax)}+ ${t("people")} / km² (log)`, 40, H - 28);
  } else {
    const sv = S.stats.series[F.s], i = sv.years.indexOf(y);
    S.geo.muni.features.forEach((f) => { const id = f.properties.id; const c = 100 * (sv.municipalities[id][i] / sv.municipalities[id][0] - 1); path(f); x.fillStyle = rgb(diverging(c / F.cmax)); x.fill("evenodd"); x.strokeStyle = "#fff"; x.lineWidth = 1; x.stroke(); });
    const gr = x.createLinearGradient(40, 0, W - 40, 0); [-1, -.5, 0, .5, 1].forEach((s, j) => gr.addColorStop(j / 4, rgb(diverging(s))));
    x.fillStyle = gr; x.fillRect(40, H - 62, W - 80, 14); x.fillStyle = "#333"; x.font = "15px system-ui";
    x.fillText(`${fmtPct(-F.cmax, 0)}   ←  ${t("change_pct")} vs ${sv.years[0]}  →   ${fmtPct(F.cmax, 0)}`, 40, H - 28);
  }
  S.geo.region.features.forEach((f) => { path(f); x.strokeStyle = "#111"; x.lineWidth = 1.6; x.stroke(); });
  x.fillStyle = "#111"; x.font = "600 30px system-ui"; x.fillText(`${t("kosovo")} · ${seriesLabel(F.s)}`, 30, 48);
  x.font = "700 56px system-ui"; x.textAlign = "right"; x.fillText(y, W - 30, 70); x.textAlign = "left";
  const nat = valueAt(F.s, "XK", y); x.font = "20px system-ui"; x.fillStyle = "#444";
  if (nat != null) x.fillText(`${t("population")}: ${fmt(nat)}`, 30, 84);
  x.font = "12px system-ui"; x.fillStyle = "#777"; x.fillText(source(), 30, H - 8);
  $("aYear").value = A.i;
}
function playAnim(once = false) {
  $("aPlay").textContent = t("pause");
  A.timer = setInterval(() => {
    A.i++;
    if (A.i >= A.frames.years.length) { if (once) { stopAnim(); A.rec?.stop(); return; } A.i = 0; }
    drawFrame();
  }, +$("aSpeed").value);
}
function stopAnim() { clearInterval(A.timer); A.timer = null; $("aPlay").textContent = t("play"); }
function recordAnim() {
  if (!window.MediaRecorder || !$("aCanvas").captureStream) { alert("MediaRecorder not supported in this browser"); return; }
  if (A.rec) { A.rec.stop(); return; }
  stopAnim(); A.i = 0; drawFrame();
  const stream = $("aCanvas").captureStream(30), chunks = [];
  const mime = ["video/webm;codecs=vp9", "video/webm", "video/mp4"].find((m) => MediaRecorder.isTypeSupported(m));
  A.rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6e6 });
  A.rec.ondataavailable = (e) => chunks.push(e.data);
  A.rec.onstop = () => { download(`kosova_${A.frames.s}_${$("aMode").value}.${mime.includes("mp4") ? "mp4" : "webm"}`, new Blob(chunks, { type: mime })); A.rec = null; $("aRec").textContent = t("record"); };
  A.rec.start(); $("aRec").textContent = t("recording");
  // keep the canvas "changing" so the encoder writes frames even while one year is shown
  const keep = setInterval(() => { if (!A.rec) return clearInterval(keep); drawFrame(); }, 100);
  playAnim(true);
}

/* ================================================================== CHARTS */
function initCharts() {
  fillSeries($("cSeries"), seriesKeys(), "g2");
  allUnitOptions($("cUnits"), true, ["XK"]);
  ["cSeries", "cUnits", "cIndex"].forEach((id) => $(id).onchange = (chartUnits));
  fillSeries($("rSeries"), seriesKeys(), "g2");
  ["rYear", "rMetric"].forEach((id) => $(id).onchange = (chartRank));
  $("rSeries").onchange = (() => { fillYears($("rYear"), S.stats.series[$("rSeries").value].years); chartRank(); });
  fillYears($("rYear"), S.stats.series[$("rSeries").value].years, S.stats.series[$("rSeries").value].years.slice(-1)[0]);
  const ay = S.stats.age?.years || [];
  allUnitOptions($("pUnit"), true, "XK"); allUnitOptions($("gUnit"), true, "XK");
  fillYears($("pYear"), ay, ay.slice(-1)[0]);
  $("pYear2").innerHTML = ""; $("pYear2").appendChild(new Option(t("none"), "")); ay.forEach((y) => $("pYear2").appendChild(new Option(y, y)));
  if (ay.length > 1) $("pYear2").value = ay[0];
  ["pUnit", "pYear", "pYear2"].forEach((id) => $(id).onchange = (chartPyr));
  $("gUnit").onchange = (chartAging);
  const sy = S.stats.settlement?.years || [];
  fillYears($("sYear"), sy, sy.slice(-1)[0]); $("sYear").onchange = (chartSettle);
  chartUnits(); chartRank(); chartPyr(); chartAging(); chartSettle();
}
function chartUnits() {
  const s = $("cSeries").value, ids = [...$("cUnits").selectedOptions].map((o) => o.value).slice(0, 12);
  const idx = $("cIndex").value === "idx", ys = S.stats.series[s].years;
  const pal = ["#111827", "#e41a1c", "#377eb8", "#4daf4a", "#984ea3", "#ff7f00", "#a65628", "#f781bf", "#17becf", "#bcbd22", "#7f7f7f", "#1b9e77"];
  const ds = ids.map((id, j) => { const v = seriesValues(s, id); return { label: uname(unitById(id)), data: v.map((x, i) => ({ x: ys[i], y: idx ? (100 * x) / v[0] : x })), borderColor: pal[j % pal.length], backgroundColor: pal[j % pal.length], pointRadius: 2, tension: 0.2 }; });
  chart("chUnits", { type: "line", data: { datasets: ds }, options: { scales: { x: { type: "linear", ticks: { callback: (v) => v } }, y: { ticks: { callback: (v) => fmt(v) } } }, plugins: { legend: { position: "bottom" }, title: { display: true, text: seriesLabel(s) } }, interaction: { mode: "nearest", intersect: false } } });
  CSV.units = () => [["year", ...ids.map((id) => uname(unitById(id)))], ...ys.map((y, i) => [y, ...ids.map((id) => seriesValues(s, id)[i])])];
}
function chartRank() {
  const s = $("rSeries").value, y = +$("rYear").value, m = $("rMetric").value, sv = S.stats.series[s];
  const rows = S.stats.units.municipalities.map((u) => {
    const p = valueAt(s, u.id, y), b = sv.municipalities[u.id][0];
    return [u, m === "pop" ? p : m === "dens" ? p / u.area_km2 : 100 * (p / b - 1)];
  }).sort((a, b) => b[1] - a[1]);
  chart("chRank", { type: "bar", data: { labels: rows.map((r) => uname(r[0])), datasets: [{ label: `${t("m_" + m)} · ${y}`, data: rows.map((r) => r[1]), backgroundColor: rows.map((r) => (m === "chg" ? rgb(diverging(r[1] / Math.max(...rows.map((q) => Math.abs(q[1]))))) : SERIES_COLORS[s])) }] },
    options: { indexAxis: "y", plugins: { legend: { display: false }, title: { display: true, text: `${seriesLabel(s)} · ${t("m_" + m)}${m === "chg" ? ` ${sv.years[0]}→${y}` : ""} · ${y}` }, tooltip: { callbacks: { label: (c) => metricFmt(m, c.parsed.x) } } }, scales: { y: { ticks: { autoSkip: false, font: { size: 11 } } }, x: { ticks: { callback: (v) => fmt(v) } } } } });
  CSV.rank = () => [["rank", "id", "name", m, "year"], ...rows.map((r, i) => [i + 1, r[0].id, uname(r[0]), +r[1].toFixed(3), y])];
}
function chartPyr() {
  const has = !!S.stats.age; $("pNone").hidden = has; if (!has) return;
  const id = $("pUnit").value, y = $("pYear").value, y2 = $("pYear2").value;
  const a = ageAt(id, y), b = y2 ? ageAt(id, y2) : null;
  if (!a) return;
  const tot = (q) => q.m.reduce((s, v) => s + v, 0) + q.f.reduce((s, v) => s + v, 0);
  const pct = (q, s) => q[s].map((v) => (100 * v) / tot(q));
  const lab = ageLabels().reverse(), rv = (arr) => [...arr].reverse();
  const ds = [
    { label: `${t("male")} ${y}`, data: rv(pct(a, "m")).map((v) => -v), backgroundColor: "#4575b4" },
    { label: `${t("female")} ${y}`, data: rv(pct(a, "f")), backgroundColor: "#d6604d" },
  ];
  if (b) ds.push({ label: `${t("male")} ${y2}`, data: rv(pct(b, "m")).map((v) => -v), backgroundColor: "rgba(0,0,0,0)", borderColor: "#08306b", borderWidth: 1.5 },
    { label: `${t("female")} ${y2}`, data: rv(pct(b, "f")), backgroundColor: "rgba(0,0,0,0)", borderColor: "#67000d", borderWidth: 1.5 });
  chart("chPyr", { type: "bar", data: { labels: lab, datasets: ds }, options: { indexAxis: "y", datasets: { bar: { grouped: false, barPercentage: 0.95, categoryPercentage: 1 } },
    scales: { x: { ticks: { callback: (v) => fmt(Math.abs(v), 1) + "%" } }, y: { ticks: { autoSkip: false } } },
    plugins: { title: { display: true, text: `${uname(unitById(id))} · ${y}${b ? " vs " + y2 : ""}` }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmt(Math.abs(c.parsed.x), 2)}%` } }, legend: { position: "bottom" } } } });
  CSV.pyr = () => [["age", `male_${y}`, `female_${y}`, ...(b ? [`male_${y2}`, `female_${y2}`] : [])], ...ageLabels().map((l, i) => [l, a.m[i], a.f[i], ...(b ? [b.m[i], b.f[i]] : [])])];
}
function chartAging() {
  if (!S.stats.age) return;
  const id = $("gUnit").value, ys = S.stats.age.years, ind = ys.map((y) => ageIndicators(ageAt(id, y)));
  const L1 = (k, c, lbl, ax = "y") => ({ label: lbl, data: ys.map((y, i) => ({ x: y, y: ind[i]?.[k] })), borderColor: c, backgroundColor: c, yAxisID: ax, tension: 0.2 });
  chart("chAging", { type: "line", data: { datasets: [L1("young", "#1a9850", t("y0_14")), L1("old", "#d73027", t("y65")), L1("dep", "#555", t("dep"), "y2")] },
    options: { scales: { x: { type: "linear", ticks: { stepSize: 1, callback: (v) => v } }, y: { title: { display: true, text: "%" } }, y2: { position: "right", grid: { display: false }, title: { display: true, text: t("dep") } } }, plugins: { title: { display: true, text: uname(unitById(id)) }, legend: { position: "bottom" } } } });
}
function chartSettle() {
  const st = S.stats.settlement; if (!st) return;
  const y = +$("sYear").value, i = st.years.indexOf(y);
  const pts = S.stats.units.municipalities.map((u) => { const area = st.municipalities[u.id][i], p = valueAt("g2", u.id, y); return { x: area, y: area ? p / area : 0, u, p }; });
  chart("chSettle", { type: "scatter", data: { datasets: [{ label: `${y}`, data: pts, pointRadius: pts.map((q) => 3 + Math.sqrt(q.p) / 40), backgroundColor: "rgba(69,117,180,.6)", borderColor: "#244a8f" }] },
    options: { scales: { x: { type: "logarithmic", title: { display: true, text: t("built") } }, y: { title: { display: true, text: t("pop_per_built") } } },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${uname(c.raw.u)}: ${fmt(c.raw.x, 1)} km², ${fmt(c.raw.y)} /km², ${fmt(c.raw.p)}` } } } },
    plugins: [{ id: "lbl", afterDatasetsDraw(c) { const x = c.ctx; x.save(); x.font = "10px system-ui"; x.fillStyle = "#333"; c.getDatasetMeta(0).data.forEach((e, j) => { if (pts[j].p > 60000 || pts[j].x > 25) x.fillText(uname(pts[j].u), e.x + 6, e.y - 4); }); x.restore(); } }] });
  CSV.settle = () => [["id", "name", "year", "inhabited_km2", "population", "people_per_inhabited_km2"], ...pts.map((q) => [q.u.id, uname(q.u), y, q.x, q.p, Math.round(q.y)])];
}

/* ================================================================== TABLES */
const T = { sort: { col: 0, dir: 1 } };
function initTables() {
  fillSeries($("tSeries"), seriesKeys(), "g2");
  const syncYears = () => { const ys = S.stats.series[$("tSeries").value].years; fillYears($("tFrom"), ys, ys[0]); fillYears($("tTo"), ys, ys[ys.length - 1]); };
  syncYears();
  $("tSeries").onchange = (() => { syncYears(); renderTable(); });
  ["tLevel", "tFrom", "tTo", "tAll"].forEach((id) => $(id).onchange = (renderTable));
  $("tSearch").oninput = (renderTable);
  $("tCsv").onclick = () => downloadCSV(`kosova_tabela_${$("tSeries").value}_${$("tLevel").value}.csv`, tableRows());
  $("tCopy").onclick = async () => { await navigator.clipboard.writeText(tableRows().map((r) => r.join("\t")).join("\n")); $("tCopy").textContent = t("copied"); setTimeout(() => ($("tCopy").textContent = t("copy")), 1500); };
  renderTable();
}
function tableRows() {
  const s = $("tSeries").value, sv = S.stats.series[s], lvl = $("tLevel").value;
  const y0 = +$("tFrom").value, y1 = +$("tTo").value;
  const cols = $("tAll").checked ? sv.years.filter((y) => y >= y0 && y <= y1) : [y0, y1].filter((v, i, a) => a.indexOf(v) === i);
  const regName = (rid) => (rid ? uname(unitById(rid)) : "");
  const head = [t("name"), ...(lvl === "municipalities" ? [t("region")] : []), t("area"), ...cols.map(String), t("change"), t("change_pct"), `${t("density")} ${y1}`];
  const q = $("tSearch").value.trim().toLowerCase();
  const row = (u) => {
    const a = valueAt(s, u.id, y0), b = valueAt(s, u.id, y1);
    return [uname(u), ...(lvl === "municipalities" ? [regName(u.region)] : []), u.area_km2, ...cols.map((y) => valueAt(s, u.id, y)), b - a, +(100 * (b / a - 1)).toFixed(2), +(b / u.area_km2).toFixed(1)];
  };
  let body = units(lvl).filter((u) => !q || u.name_sq.toLowerCase().includes(q) || u.name_en.toLowerCase().includes(q)).map(row);
  const c = T.sort.col; body.sort((a, b) => (typeof a[c] === "string" ? a[c].localeCompare(b[c], locale()) : a[c] - b[c]) * T.sort.dir);
  return [head, ...body, row(unitById("XK"))];
}
function renderTable() {
  const rows = tableRows(), [head, ...body] = rows, last = body.length - 1;
  $("tbl").innerHTML = `<thead><tr>${head.map((h, i) => `<th data-c="${i}" class="${T.sort.col === i ? (T.sort.dir > 0 ? "asc" : "desc") : ""}">${h}</th>`).join("")}</tr></thead><tbody>${body.map((r, j) =>
    `<tr class="${j === last ? "total" : ""}">${r.map((v, i) => `<td class="${typeof v === "number" ? "num" : ""}${i === r.length - 2 && typeof v === "number" ? (v < 0 ? " neg" : " pos") : ""}">${typeof v === "number" ? (i === r.length - 2 ? fmtPct(v, 1) : fmt(v, i === r.length - 1 || head[i] === t("area") ? 1 : 0)) : v}</td>`).join("")}</tr>`).join("")}</tbody>`;
  $("tbl").querySelectorAll("th").forEach((th) => (th.onclick = () => { const c = +th.dataset.c; T.sort = { col: c, dir: T.sort.col === c ? -T.sort.dir : c === 0 ? 1 : -1 }; renderTable(); }));
}

/* ================================================================== ANALYSIS */
function initAnalysis() {
  allUnitOptions($("anUnit"), true, "XK"); $("anUnit").onchange = (sspCompare);
  const gk = seriesKeys().filter((k) => S.stats.grids?.[k]?.length);
  fillSeries($("hSeries"), gk, "ssp2"); fillSeries($("kSeries"), gk, "ssp2");
  const sync = () => { const ys = S.stats.grids[$("hSeries").value]; fillYears($("hFrom"), ys, ys[0]); fillYears($("hTo"), ys, ys[ys.length - 1]); };
  if (gk.length) sync();
  $("hSeries").onchange = (() => { sync(); hotspots(); });
  ["hFrom", "hTo"].forEach((id) => $(id).onchange = (hotspots));
  $("kSeries").onchange = (concentration);
  $("hotPng").onclick = () => $("hCanvas").toBlob((b) => download(`kosova_hotspots_${$("hSeries").value}_${$("hFrom").value}_${$("hTo").value}.png`, b));
  sspCompare(); if (gk.length) { hotspots(); concentration(); }
}
function sspCompare() {
  const id = $("anUnit").value, ks = seriesKeys().filter((k) => k.startsWith("ssp"));
  const common = ks.length ? S.stats.series[ks[0]].years.filter((year) =>
    ks.every((k) => S.stats.series[k].years.includes(year))) : [];
  const base = common[0];
  const cols = [...new Set([base, 2030, 2050, 2075, 2100])].filter((year) => common.includes(year));
  const endYears = [2050, 2100].filter((year) => common.includes(year) && year > base);
  const head = ["", ...cols, ...endYears.map((year) => `${base}→${year}`)];
  const rows = ks.map((k) => {
    const start = valueAt(k, id, base);
    return [seriesLabel(k), ...cols.map((year) => valueAt(k, id, year)),
      ...endYears.map((year) => start > 0 ? 100 * (valueAt(k, id, year) / start - 1) : NaN)];
  });
  $("anSsp").innerHTML = `<thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v, i) => `<td class="${i ? "num" : ""}${i > cols.length ? (v < 0 ? " neg" : " pos") : ""}">${i === 0 ? `<i class="dot" style="background:${SERIES_COLORS[ks[rows.indexOf(r)]]}"></i>${v}` : i > cols.length ? fmtPct(v) : fmt(v)}</td>`).join("")}</tr>`).join("")}</tbody>`;
  CSV.sspcmp = () => [[t("unit"), ...head.slice(1)], ...rows.map((r) => [uname(unitById(id)) + " " + r[0], ...r.slice(1).map((v) => +(+v).toFixed(2))])];
  const ds = ["g2", ...ks].filter((k) => S.stats.series[k]).map((k) => ({ label: seriesLabel(k), data: S.stats.series[k].years.map((y, i) => ({ x: y, y: seriesValues(k, id)[i] })), borderColor: SERIES_COLORS[k], backgroundColor: SERIES_COLORS[k], pointRadius: 1.5, borderWidth: k === "g2" ? 3 : 2, tension: 0.25 }));
  chart("chFan", { type: "line", data: { datasets: ds }, options: { scales: { x: { type: "linear", ticks: { callback: (v) => v } }, y: { ticks: { callback: (v) => fmt(v) } } }, plugins: { title: { display: true, text: uname(unitById(id)) }, legend: { position: "bottom" } } } });
}
function pointInMuni(lon, lat) {
  const inRing = (r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c; } return c; };
  for (const f of S.geo.muni.features) {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    if (polys.some((p) => inRing(p[0]) && !p.slice(1).some(inRing))) return unitById(f.properties.id);
  }
  return null;
}
async function hotspots() {
  const s = $("hSeries").value, y0 = +$("hFrom").value, y1 = +$("hTo").value;
  const [a, b] = await Promise.all([loadGrid(s, y0), loadGrid(s, y1)]);
  const d = b.values.map((v, i) => (v < 0 ? NaN : v - Math.max(0, a.values[i])));
  const fin = d.filter(isFinite).map(Math.abs).sort((p, q) => p - q), m = fin[Math.floor(fin.length * 0.98)] || 1;
  const img = gridCanvas(b, d, (v) => (isFinite(v) && Math.abs(v) >= 1 ? diverging(v / m) : isFinite(v) ? [235, 235, 235] : null));
  const cv = $("hCanvas"), x = cv.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, cv.width, cv.height);
  const [west, south, east, north] = [19.97, 41.83, 21.82, 43.29], k = Math.cos((42.55 * Math.PI) / 180);
  const sc = Math.min((cv.width - 20) / ((east - west) * k), (cv.height - 90) / (north - south)), ox = (cv.width - (east - west) * k * sc) / 2, oy = 50;
  const P = (lo, la) => [ox + (lo - west) * k * sc, oy + (north - la) * sc];
  const bb = gridBounds(b), [x0, yy0] = P(bb[0][1], bb[1][0]), [x1, yy1] = P(bb[1][1], bb[0][0]);
  x.imageSmoothingEnabled = false; x.drawImage(img, x0, yy0, x1 - x0, yy1 - yy0);
  S.geo.muni.features.forEach((f) => { const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates; x.beginPath(); polys.forEach((p) => p.forEach((r) => r.forEach(([lo, la], i) => { const [q, w] = P(lo, la); i ? x.lineTo(q, w) : x.moveTo(q, w); }))); x.strokeStyle = "rgba(0,0,0,.5)"; x.lineWidth = 0.6; x.stroke(); });
  x.fillStyle = "#111"; x.font = "600 20px system-ui"; x.fillText(`${seriesLabel(s)} · ${y0}→${y1}`, 12, 30);
  const gr = x.createLinearGradient(20, 0, cv.width - 20, 0); [-1, -.5, 0, .5, 1].forEach((q, j) => gr.addColorStop(j / 4, rgb(diverging(q))));
  x.fillStyle = gr; x.fillRect(20, cv.height - 34, cv.width - 40, 10); x.fillStyle = "#333"; x.font = "12px system-ui";
  x.fillText(`-${fmt(m)}`, 20, cv.height - 10); x.textAlign = "right"; x.fillText(`+${fmt(m)} ${t("people")} / ${t("cell").toLowerCase()}`, cv.width - 20, cv.height - 10); x.textAlign = "left";
  const cells = []; d.forEach((v, i) => { if (isFinite(v)) cells.push([v, i]); }); cells.sort((p, q) => q[0] - p[0]);
  const info = ([v, i]) => { const r = Math.floor(i / b.w), c = i % b.w, lon = b.west + (c + 0.5) * b.dx, lat = b.north - (r + 0.5) * b.dy, u = pointInMuni(lon, lat); return [u ? uname(u) : "–", lat.toFixed(3), lon.toFixed(3), Math.max(0, a.values[i]), b.values[i], v]; };
  const top = cells.slice(0, 10).map(info), bot = cells.slice(-10).reverse().map(info);
  const tr = (r) => `<tr><td>${r[0]}</td><td class="num">${r[1]}, ${r[2]}</td><td class="num">${fmt(r[3])}</td><td class="num">${fmt(r[4])}</td><td class="num ${r[5] < 0 ? "neg" : "pos"}">${r[5] > 0 ? "+" : ""}${fmt(r[5])}</td></tr>`;
  const hd = `<tr><th>${t("unit")}</th><th>${t("lat")}, ${t("lon")}</th><th>${y0}</th><th>${y1}</th><th>${t("change")}</th></tr>`;
  $("hTable").innerHTML = `<tbody><tr class="sec"><td colspan="5">${t("top_growth")}</td></tr>${hd}${top.map(tr).join("")}<tr class="sec"><td colspan="5">${t("top_decline")}</td></tr>${hd}${bot.map(tr).join("")}</tbody>`;
  CSV.hot = () => [["rank_type", "municipality", "lat", "lon", `pop_${y0}`, `pop_${y1}`, "change"], ...top.map((r) => ["growth", ...r]), ...bot.map((r) => ["decline", ...r])];
}
async function concentration() {
  const s = $("kSeries").value, ys = S.stats.grids[s];
  const pick = [...new Set([ys[0], ys[Math.floor(ys.length / 2)], ys[ys.length - 1]])];
  const grids = await Promise.all(pick.map((y) => loadGrid(s, y)));
  const pal = ["#fdae61", "#4575b4", "#d73027"];
  const ds = grids.map((g, j) => {
    const v = g.values.filter((q) => q >= 0).sort((p, q) => q - p), tot = v.reduce((p, q) => p + q, 0); let c = 0; const pts = [{ x: 0, y: 0 }];
    v.forEach((q, i) => { c += q; if (i % 20 === 0 || i === v.length - 1) pts.push({ x: (100 * (i + 1)) / v.length, y: (100 * c) / tot }); });
    const at = (p) => pts.find((q) => q.x >= p)?.y;
    return { label: `${pick[j]} · 1% → ${fmt(at(1), 0)}%, 10% → ${fmt(at(10), 0)}%`, data: pts, borderColor: pal[j], backgroundColor: pal[j], pointRadius: 0, borderWidth: 2 };
  });
  chart("chConc", { type: "line", data: { datasets: ds }, options: { scales: { x: { type: "logarithmic", min: 0.1, max: 100, title: { display: true, text: t("share_area") }, ticks: { callback: (v) => ([0.1, 1, 10, 100].includes(v) ? v + "%" : "") } }, y: { min: 0, max: 100, title: { display: true, text: t("share") } } }, plugins: { title: { display: true, text: seriesLabel(s) }, legend: { position: "bottom" } } } });
}

/* ================================================================== DOWNLOADS */
function renderDownloads() {
  const c = S.catalog;
  if (!c) return;
  $("dlList").innerHTML = `<p>${t("version")}: <b>${c.release_tag}</b> · ${t("updated")}: ${c.updated} · <a href="${c.release_url}">${t("dl_all")} ↗</a></p>
  <ul class="links">${(c.downloads || []).map((d) => `<li><a href="${d.url}">${d.file}</a> <span class="muted">(${d.size_mb} MB)</span><br><small>${d.desc}</small></li>`).join("")}</ul>`;
}

/* ================================================================== bootstrap */
function expandLinkedTools() {
  const target = $(location.hash.slice(1));
  for (let node = target; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
  }
  if (target) requestAnimationFrame(() => target.scrollIntoView());
}
function renderAll() {
  applyI18n();
  renderOverview();
  if (M.map) mapControls();
  else if ($("map").open) initMap();
  initAnim(); initCharts(); initTables(); initAnalysis(); renderDownloads();
  const m = S.catalog?.manifest || {};
  const status = $("status");
  const initial = m.mode === "population-only";
  status.textContent = initial ? t("initial_coverage") : "";
  status.style.display = initial ? "" : "none";
  const fpv = m.futurepop?.version || "", g2 = m.population?.["100m"]?.alias || "";
  $("foot").innerHTML = `${t("updated")}: ${S.stats.updated} · ${g2} · ${fpv} · <a href="https://www.worldpop.org">WorldPop</a> (CC BY 4.0) · <a href="https://www.geoboundaries.org">geoBoundaries</a>`;
}
async function main() {
  window.addEventListener("hashchange", expandLinkedTools);
  expandLinkedTools();
  $("map").addEventListener("toggle", () => {
    if (!$("map").open || !S.stats) return;
    if (!M.map) initMap();
    else M.map.invalidateSize();
  });
  document.querySelectorAll(".lang button").forEach((button) => button.onclick = () => {
    if (S.lang === button.dataset.lang) return;
    S.lang = button.dataset.lang;
    localStorage.setItem("kpo_lang", S.lang);
    if (S.stats) renderAll();
    else applyI18n();
    document.dispatchEvent(new CustomEvent("kpo:language", { detail: S.lang }));
  });
  document.addEventListener("click", (e) => {
    const c = e.target.closest("[data-export-chart]"); if (c) { const ch = S.charts[c.dataset.exportChart]; if (ch) download(`kosova_${c.dataset.exportChart}.png`, ch.toBase64Image("image/png", 1)); }
    const v = e.target.closest("[data-export-csv]"); if (v && CSV[v.dataset.exportCsv]) downloadCSV(`kosova_${v.dataset.exportCsv}.csv`, CSV[v.dataset.exportCsv]());
  });
  applyI18n();
  $("status").textContent = t("loading");
  try {
    [S.stats, S.geo.muni, S.geo.region] = await Promise.all([getJSON("data/stats.json"), getJSON("data/municipalities.geojson"), getJSON("data/regions.geojson")]);
    S.catalog = await getJSON("data/catalog.json").catch(() => null);
  } catch (e) {
    $("status").innerHTML = t("nodata"); $("status").classList.add("warn"); return;
  }
  $("status").textContent = ""; $("status").style.display = "none";
  Chart.defaults.font.family = "system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  renderAll();
}
main();
