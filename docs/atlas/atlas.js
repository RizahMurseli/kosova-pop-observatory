(function () {
"use strict";

const $ = (id) => document.getElementById(id);
const widget = $("atlas-widget");
const translation = {
  sq: {
    title: "Atlasi i popullsisë", dashboard: "Paneli i të dhënave", search: "Gjej komunë ose rajon", placeholder: "P.sh. Prishtinë",
    dataset: "Burimi", year: "Viti", metric: "Treguesi", population: "Popullsia", density: "Dendësia", young: "Mosha 0–14",
    old: "Mosha 65+", work: "Mosha 15–64", ageDetails: "Grupmoshat e detajuara", agePrefix: "Mosha", area: "Sipërfaqja", reset: "Krejt Kosova", trend: "Trendi i treguesit", municipalities: "Komunat",
    regions: "Rajonet", hex: "Hex 1 km²", municipality: "Komunë", region: "Rajon", country: "Kosovë", kosovo: "Kosova",
    method: "Burimet dhe metoda", download: "Shkarko të dhënat", loading: "Po ngarkohet harta…", empty: "Nuk u gjet asnjë territor.",
    noGrid: "Rrjeta nuk është e disponueshme për këtë vit.", error: "Të dhënat nuk u ngarkuan. Rifresko faqen për të riprovuar.",
    hexNote: "Vlerësim i popullsisë nga rrjeta burimore, në qeliza me sipërfaqe 1 km².",
    methodText: "WorldPop Global2 dhe FuturePop japin vlerësime të modeluara. Qelizat burimore 1 km ndahen në 16 pjesë dhe shpërndahen në gjashtëkëndësha të barabartë prej 1 km². Në kufi mund të shfaqen qeliza të pjesshme. Statistikat territoriale përdorin përmbledhjet origjinale. Mosha ofrohet vetëm për vitet e publikuara nga Global2.",
    people: "banorë", perKm: "banorë/km²", squareKm: "km²", estimate: "Vlerësim i modeluar",
  },
  en: {
    title: "Population atlas", dashboard: "Data dashboard", search: "Find a municipality or region", placeholder: "e.g. Prishtina",
    dataset: "Dataset", year: "Year", metric: "Indicator", population: "Population", density: "Population density", young: "Age 0–14",
    old: "Age 65+", work: "Age 15–64", ageDetails: "Detailed age groups", agePrefix: "Age", area: "Area", reset: "All Kosovo", trend: "Indicator trend", municipalities: "Municipalities",
    regions: "Regions", hex: "Hex 1 km²", municipality: "Municipality", region: "Region", country: "Country", kosovo: "Kosovo",
    method: "Sources and method", download: "Download the data", loading: "Loading the map…", empty: "No matching places.",
    noGrid: "A grid is unavailable for this year.", error: "The data could not be loaded. Refresh the page to retry.",
    hexNote: "Population estimated from the source raster in equal-area 1 km² cells.",
    methodText: "WorldPop Global2 and FuturePop are modelled estimates. Each source 1 km cell is sampled in 16 parts and distributed into equal-area 1 km² hexagons. Boundary cells may extend beyond Kosovo. Territorial statistics use the original aggregates. Age indicators use the years available from Global2.",
    people: "people", perKm: "people/km²", squareKm: "km²", estimate: "Modelled estimate",
  },
};
const colors = ["#deedfb", "#a9d1f1", "#6fade0", "#3d84c7", "#1e5ca0", "#0b3973"];
const state = {
  lang: localStorage.getItem("kpo_lang") === "en" ? "en" : "sq",
  dataset: "g2", metric: "density", layer: "municipalities", id: "XK", year: null, revision: 0,
  features: new Map(), hexCache: new Map(),
};
const t = (key) => translation[state.lang][key];
const fmt = (value, digits = 0) => Number.isFinite(value)
  ? new Intl.NumberFormat(state.lang === "sq" ? "sq-AL" : "en-GB", { maximumFractionDigits: digits }).format(value)
  : "—";
const getJSON = async (path) => {
  const response = await fetch("data/" + path);
  if (!response.ok) throw new Error(path + ": " + response.status);
  return response.json();
};
const series = () => state.stats.series[state.dataset];
const name = (id) => id === "XK" ? t("kosovo") : state.features.get(id).properties["name_" + state.lang];
const area = (id) => id === "XK" ? state.countryArea : state.features.get(id).properties.area_km2;
const group = (id) => id === "XK" ? "national" : id.startsWith("R") ? "regions" : "municipalities";
function metricName() {
  if (!state.metric.startsWith("age:")) return t(state.metric);
  const code = state.metric.slice(4), groups = state.stats.age.groups;
  return t("agePrefix") + " " + Demography.label(code, groups.indexOf(code), groups);
}
const units = () => state.metric === "population" ? t("people") : state.metric === "density" ? t("perKm") : "%";
const population = (id, y) => {
  const data = series();
  const values = id === "XK" ? data.national : data[group(id)][id];
  return values?.[data.years.indexOf(y)] ?? null;
};
function metricAt(id, y) {
  if (state.metric === "population") return population(id, y);
  if (state.metric === "density") {
    const count = population(id, y);
    return count !== null && area(id) > 0 ? count / area(id) : null;
  }
  const data = state.stats.age?.[group(id)];
  const profile = id === "XK" ? data?.[y] : data?.[id]?.[y];
  if (!profile) return null;
  return Demography.share(profile, state.stats.age.groups, state.metric);
}
const normalize = (value) => value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

function searchMatches() {
  const term = normalize($("search").value.trim());
  const matches = $("matches");
  matches.replaceChildren();
  matches.hidden = !term;
  if (!term || !state.stats) return;
  const candidates = [...state.features.values()].filter(({ properties }) =>
    normalize(properties.name_sq + " " + properties.name_en).includes(term))
    .sort((a, b) => name(a.properties.id).localeCompare(name(b.properties.id), state.lang));
  if (!candidates.length) {
    const text = document.createElement("p");
    text.textContent = t("empty");
    matches.append(text);
  }
  for (const { properties: { id } } of candidates.slice(0, 12)) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name(id) + " · " + t(id.startsWith("R") ? "region" : "municipality");
    button.onclick = () => {
      $("search").value = "";
      matches.hidden = true;
      if (state.layer !== "hex") {
        state.layer = group(id);
        refresh();
      }
      selectArea(id, true);
    };
    matches.append(button);
  }
}

function selectArea(id, zoom = false) {
  state.id = id;
  if (state.outline) state.outline.remove();
  if (id !== "XK") {
    state.outline = L.geoJSON(state.features.get(id), {
      interactive: false, style: { color: "#153f70", weight: 3, fill: false },
    }).addTo(state.map);
    if (zoom) state.map.fitBounds(state.outline.getBounds(), { padding: [42, 70], maxZoom: 12 });
  } else if (zoom) {
    state.map.fitBounds(state.countryBounds, { padding: [30, 42] });
  }
  drawSelection();
}

function drawSelection() {
  const { id, year, metric } = state;
  $("selection-level").textContent = t(id === "XK" ? "country" : id.startsWith("R") ? "region" : "municipality");
  $("place").textContent = name(id);
  $("reset").disabled = id === "XK";
  $("value").textContent = fmt(metricAt(id, year), metric === "population" ? 0 : 1);
  $("value-label").textContent = metricName() + " · " + units() + " · " + year;
  $("pop").textContent = fmt(population(id, year));
  $("area").textContent = fmt(area(id), 1) + " " + t("squareKm");
  drawTrend();
}

function drawTrend() {
  const canvas = $("trend"), ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const data = series().years.map((year) => [year, metricAt(state.id, year)]).filter((pair) => Number.isFinite(pair[1]));
  const labels = $("trend-years");
  labels.replaceChildren();
  if (!width || !height || data.length < 2) return;
  canvas.width = width * ratio; canvas.height = height * ratio;
  canvas.setAttribute("aria-label", t("trend") + ": " + data.map(([year, v]) => year + " " + fmt(v, 1)).join(", "));
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  const first = data[0][0], last = data.at(-1)[0];
  const min = Math.min(...data.map((d) => d[1])), max = Math.max(...data.map((d) => d[1]));
  const points = data.map(([year, v]) => [4 + (width - 8) * (year - first) / (last - first), height - 4 - (height - 8) * (v - min) / (max - min || 1)]);
  ctx.beginPath();
  points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.lineTo(width - 4, height); ctx.lineTo(4, height); ctx.closePath();
  ctx.fillStyle = "#c7ddf5"; ctx.fill();
  ctx.beginPath();
  points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.strokeStyle = "#205ca1"; ctx.lineWidth = 2; ctx.stroke();
  for (const year of [first, last]) {
    const span = document.createElement("span");
    span.textContent = year;
    labels.append(span);
  }
}

function displayText() {
  widget.querySelectorAll("[data-t]").forEach((element) => { element.textContent = t(element.dataset.t); });
  $("search").placeholder = t("placeholder");
}

function fillControls() {
  const hasAge = (state.dataset === "g2" && state.stats.age?.years.length);
  if (!hasAge && Demography.isAge(state.metric)) state.metric = "density";
  const metrics = ["density", "population", ...(hasAge ? ["young", "work", "old"] : [])];
  $("metric").replaceChildren(...metrics.map((key) => new Option(t(key), key)));
  if (hasAge) $("metric").append(Demography.options(state.stats.age.groups, t("ageDetails"), t("agePrefix")));
  $("metric").value = state.metric;
  const dataset = Object.keys(state.stats.series);
  $("dataset").replaceChildren(...dataset.map((key) =>
    new Option(key === "g2" ? "Global2" : "FuturePop · " + key.toUpperCase(), key, false, key === state.dataset)));
  const years = series().years.filter((year) => !Demography.isAge(state.metric) || state.stats.age.years.includes(year));
  if (!years.includes(state.year)) state.year = years.at(-1);
  $("year").replaceChildren(...years.map((y) => new Option(y, y, false, y === state.year)));
  document.querySelectorAll("[data-layer]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.layer === state.layer)));
}

function breaks(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return [0, .22, .42, .62, .80, .94].map((q) => sorted[Math.floor(q * (sorted.length - 1))] ?? 0);
}
function color(value, stops) {
  if (!Number.isFinite(value)) return "#d5ded7";
  return colors[stops.reduce((bin, min, idx) => value >= min ? idx : bin, 0)];
}
function renderLegend(stops) {
  $("legend-title").textContent = metricName() + " · " + units();
  $("legend-note").textContent = state.layer === "hex" ? t("hexNote") : t("estimate") + " · " + state.year;
  const cells = stops.map((min, i) => {
    const div = document.createElement("div"), strip = document.createElement("i");
    strip.style.background = colors[i];
    div.append(strip, fmt(min, min > 10 ? 0 : 1) + (i === stops.length - 1 ? "+" : ""));
    return div;
  });
  $("legend-bins").replaceChildren(...cells);
}

function drawTerritories() {
  const features = state.geo[state.layer].features;
  const stops = breaks(features.map((f) => metricAt(f.properties.id, state.year)));
  state.layerObject = L.geoJSON(features, {
    renderer: state.renderer,
    style: (feature) => ({ weight: 1, color: "#f4fbf2", fillColor: color(metricAt(feature.properties.id, state.year), stops), fillOpacity: .85 }),
    onEachFeature: (feature, layer) => {
      const id = feature.properties.id;
      const tooltip = document.createElement("span");
      tooltip.textContent = name(id) + " · " + fmt(metricAt(id, state.year), 1) + " " + units();
      layer.bindTooltip(tooltip, { sticky: true });
      layer.on("click", () => selectArea(id, true));
    },
  }).addTo(state.map);
  drawPlaceLabels();
  renderLegend(stops);
}

function drawPlaceLabels() {
  state.labels?.remove();
  const source = state.layer === "hex" ? "municipalities" : state.layer;
  const regionalCenters = new Set(["Prishtinë", "Pejë", "Prizren", "Gjakovë", "Ferizaj", "Gjilan", "Mitrovicë e Jugut"]);
  const features = state.geo[source].features.filter((f) =>
    source === "regions" || state.map.getZoom() >= 10 || regionalCenters.has(f.properties.name_sq)
  ).sort((a, b) => b.properties.area_km2 - a.properties.area_km2);
  const placed = [];
  state.labels = L.layerGroup().addTo(state.map);
  for (const feature of features) {
    const [lon, lat] = labelPoint(feature.geometry);
    const text = name(feature.properties.id);
    const p = state.map.latLngToContainerPoint([lat, lon]);
    const half = text.length * 3.4 + 5;
    if (placed.some((q) => Math.abs(q.y - p.y) < 17 && Math.abs(q.x - p.x) < q.half + half)) continue;
    placed.push({ x: p.x, y: p.y, half });
    const label = document.createElement("span");
    label.textContent = text;
    L.marker([lat, lon], {
      icon: L.divIcon({ className: "atlas-place-label", html: label, iconSize: [0, 0] }),
      interactive: false, keyboard: false
    }).addTo(state.labels);
  }
}

// Spherical Lambert cylindrical equal-area projection in kilometres near Kosovo.
const radius = 6371.0088, radians = Math.PI / 180;
const standard = Math.cos(42.6 * radians), sine0 = Math.sin(42.6 * radians);
const side = Math.sqrt(2 / (3 * Math.sqrt(3))); // regular hexagon of area 1 km²
function project(lon, lat) {
  return [radius * standard * (lon - 20.9) * radians, radius * (Math.sin(lat * radians) - sine0) / standard];
}
function unproject(x, y) {
  return [Math.asin(sine0 + y * standard / radius) / radians, 20.9 + x / (radius * standard * radians)];
}
function hexIndex(x, y) {
  const q = (Math.sqrt(3) / 3 * x - y / 3) / side, r = (2 * y / 3) / side, s = -q - r;
  let iq = Math.round(q), ir = Math.round(r);
  const is = Math.round(s);
  const dq = Math.abs(iq - q), dr = Math.abs(ir - r), ds = Math.abs(is - s);
  if (dq > dr && dq > ds) iq = -ir - is;
  else if (dr > ds) ir = -iq - is;
  return [iq, ir];
}
function aggregateGrid(grid) {
  const bins = new Map();
  for (let row = 0; row < grid.h; row++) {
    for (let col = 0; col < grid.w; col++) {
      const value = grid.values[row * grid.w + col];
      if (!Number.isFinite(value) || value < 0) continue;
      for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
        const point = project(grid.west + (col + (sx + .5) / 4) * grid.dx, grid.north - (row + (sy + .5) / 4) * grid.dy);
        const [q, r] = hexIndex(...point), key = q + "," + r;
        if (!bins.has(key)) bins.set(key, { q, r, people: 0 });
        bins.get(key).people += value / 16;
      }
    }
  }
  return [...bins.values()];
}
function hexPolygon(q, r) {
  const x = side * Math.sqrt(3) * (q + r / 2), y = side * 1.5 * r;
  return Array.from({ length: 6 }, (_, index) => {
    const angle = (30 + 60 * index) * radians;
    return unproject(x + side * Math.cos(angle), y + side * Math.sin(angle));
  });
}
async function drawHex(revision) {
  if (!state.stats.grids?.[state.dataset]?.includes(state.year)) {
    $("notice").textContent = t("noGrid");
    return;
  }
  $("notice").textContent = t("loading");
  const key = state.dataset + "_" + state.year;
  if (!state.hexCache.has(key)) {
    const grid = await getJSON("grid/" + key + ".json");
    if (state.hexCache.size >= 6) state.hexCache.delete(state.hexCache.keys().next().value);
    state.hexCache.set(key, aggregateGrid(grid));
  }
  if (revision !== state.revision) return;
  const bins = state.hexCache.get(key), stops = breaks(bins.filter((bin) => bin.people > 0).map((bin) => bin.people));
  const polygons = bins.map(({ q, r, people }) => {
    const polygon = L.polygon(hexPolygon(q, r), {
      renderer: state.renderer, color: "#ffffff", weight: .2, opacity: .55, fillOpacity: .85, fillColor: color(people, stops),
    });
    const popup = document.createElement("span");
    popup.textContent = fmt(people, 1) + " " + units() + " · 1 km²";
    return polygon.bindPopup(popup);
  });
  const boundaries = L.geoJSON(state.geo.regions, { interactive: false, renderer: state.renderer, style: { fill: false, color: "#365474", weight: 1, opacity: .65 } });
  state.layerObject = L.layerGroup([...polygons, boundaries]).addTo(state.map);
  renderLegend(stops);
  $("notice").textContent = "";
}

async function refresh() {
  const revision = ++state.revision;
  try {
    if (state.layer === "hex" && Demography.isAge(state.metric)) state.metric = "density";
    fillControls();
    drawSelection();
    state.layerObject?.remove();
    $("notice").textContent = "";
    if (state.layer === "hex") await drawHex(revision);
    else drawTerritories();
    if (revision === state.revision) {
      if (state.layer === "hex") drawPlaceLabels();
      state.outline?.bringToFront();
    }
  } catch (error) {
    if (revision === state.revision) $("notice").textContent = t("error");
    console.error(error);
  }
}

async function start() {
  displayText();
  document.addEventListener("kpo:language", (event) => {
    state.lang = event.detail;
    displayText();
  });
  $("notice").textContent = t("loading");
  try {
    const [stats, municipalities, regions] = await Promise.all([
      getJSON("stats.json"), getJSON("municipalities.geojson"), getJSON("regions.geojson"),
    ]);
    state.stats = stats;
    state.geo = { municipalities, regions };
    state.countryArea = regions.features.reduce((a, f) => a + f.properties.area_km2, 0);
    for (const feature of [...municipalities.features, ...regions.features]) state.features.set(feature.properties.id, feature);

    state.map = L.map("atlasMap", { zoomControl: false, scrollWheelZoom: false, minZoom: 6, maxZoom: 14 });
    state.renderer = L.canvas({ padding: .5 });
    L.control.zoom({ position: "topright" }).addTo(state.map);
    L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
      maxZoom: 19,
    }).addTo(state.map);
    L.control.scale({ imperial: false }).addTo(state.map);
    state.map.on("zoomend", drawPlaceLabels);
    state.countryBounds = L.geoJSON(municipalities).getBounds();
    selectArea("XK", true);
    document.querySelectorAll("[data-layer]").forEach((button) => button.onclick = () => {
      state.layer = button.dataset.layer;
      refresh();
    });
    document.addEventListener("kpo:language", (event) => {
      searchMatches();
      refresh();
    });
    for (const key of ["dataset", "year", "metric"]) $(key).onchange = () => {
      state[key] = key === "year" ? Number($(key).value) : $(key).value;
      if (key === "metric" && Demography.isAge(state.metric) && state.layer === "hex") state.layer = "municipalities";
      refresh();
    };
    $("reset").onclick = () => selectArea("XK", true);
    $("search").oninput = searchMatches;
    $("search").onkeydown = (event) => {
      if (event.key === "Escape") $("matches").hidden = true;
      if (event.key === "Enter") $("matches").querySelector("button")?.click();
      if (event.key === "ArrowDown") {
        event.preventDefault();
        $("matches").querySelector("button")?.focus();
      }
    };
    document.addEventListener("click", (event) => {
      if (!event.target.closest(".search")) $("matches").hidden = true;
    });
    new ResizeObserver(drawTrend).observe($("trend"));
    await refresh();
  } catch (error) {
    $("notice").textContent = t("error");
    console.error(error);
  }
}
start();
})();
