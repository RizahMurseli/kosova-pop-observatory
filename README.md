# Kosova Pop Observatory · Popullsia e Kosovës 2015–2100

🇦🇱 **Shqip** · [English below](#english)

Uebsajt i hapur që mbledh të gjitha të dhënat e popullsisë së **WorldPop** dhe **FuturePop** për Kosovën dhe **përditësohet vetë** sapo WorldPop publikon versione të reja.

**Faqja:** https://rizahmurseli.github.io/kosova-pop-observatory/ (publikohet me çdo përditësim; për ta bërë private: variabla `PUBLISH_SITE` = `false`). Çdo Release përmban edhe `site.zip` me uebsajtin e plotë.

## Çka përmban

| Të dhënat | Periudha | Rezolucioni | Burimi |
|---|---|---|---|
| Popullsia (Global2) | 2015–2030, çdo vit | 100 m dhe 1 km | WorldPop Global2 (R2025A ose më i ri) |
| Mosha dhe gjinia | 2015–2030 | 20 grupmosha × M/F | WorldPop Global2 Age/Sex |
| Projeksionet SSP1–SSP5 | 2030–2100, çdo 5 vjet | 1 km | WorldPop FuturePop (R2026A v1.0 ose më i ri) |
| Sipërfaqja e banuar | 2015–2030 | 100 m | nga qelizat e banuara të Global2 |
| Kufijtë | – | 38 komuna, 7 rajone | geoBoundaries (gbOpen XKX) |

## Funksionet e uebsajtit

- **Paneli analitik** (`/panel/`) – tregues demografikë, krahasim i komunave, klasifikim urban/rural, skenarë SSP dhe krahasim me Censusin 2024.

- **Harta** – komunat, rajonet, rrjetë 1 km ose raster 100 m; popullsia, dendësia, ndryshimi %, mosha 65+, 0–14, raporti i varësisë, raporti gjinor. Eksport në PNG (deri në 3600 px, për printim), GeoJSON dhe CSV.
- **Animacion** – 2015→2030 dhe 2030→2100 për çdo skenar. Regjistrimi bëhet si video (WebM), dhe ka edhe GIF të gatshme.
- **Grafikë** – trendet, renditja, piramida e moshës, plakja e popullsisë, sipërfaqja e banuar. Çdo grafik shkarkohet në PNG dhe CSV.
- **Tabela** – të renditshme, me kërkim, CSV dhe kopjim në Excel.
- **Analiza** – krahasimi i skenarëve, zonat e rritjes dhe rënies 1 km, përqendrimi urban.
- **Shkarko** – GeoTIFF të prera për Kosovën (100 m dhe 1 km), rrjeta 100×100 m në CSV, tabelat e plota.

## Si përditësohet

`.github/workflows/update.yml` niset çdo të hënë dhe bën këto hapa:

1. Pyet API-në e WorldPop (`hub.worldpop.org/rest/data`) dhe dosjen e FuturePop për versionin më të ri (p.sh. `G2_CN_POP_R26A_100m`, `SSPs_1km_v1_0`).
2. Nëse ka ndryshuar diçka nga `data/manifest.json`, lexon **vetëm dritaren e Kosovës drejtpërdrejt nga serveri i WorldPop** (si një "view" në SQL, me HTTP range requests). Skedarin e plotë e shkarkon vetëm kur leximi në distancë nuk është i mundur. Pastaj i pret për Kosovën, i përmbledh sipas komunave dhe rajoneve, i vizaton hartat dhe animacionet.
3. Publikon një **GitHub Release** `data-YYYYMMDD-HHMM` me të gjitha skedarët dhe ripublikon faqen.

Për ta nisur me dorë, shkoni te **Actions → Update data & publish site → Run workflow**. Për ta rindërtuar gjithçka, zgjidhni `force`.

## Lokalisht

```bash
pip install -r requirements.txt
python pipeline/build.py --force      # të dhëna reale (rreth 15 GB shkarkim për FuturePop)
python pipeline/build.py --mock       # të dhëna sintetike, për testim
cp -r site_data docs/data && python -m http.server -d docs
```

## Licenca dhe citimi

Të dhënat: WorldPop, **CC BY 4.0**. Citoni:
- Bondarenko M. et al. (2025). *Global 1km-grid population projections for 2030–2100 consistent with the SSP 3.2, v0.2.* doi:10.5258/SOTON/WP00849
- Bondarenko M. et al. (2025). *The spatial distribution of population 2015–2030, R2025A v1.* doi:10.5258/SOTON/WP00839

Kufijtë: geoBoundaries (CC BY 4.0). Kodi: MIT.

---

## English

The [analytic panel](https://rizahmurseli.github.io/kosova-pop-observatory/panel/) presents demographic indicators, municipality comparisons, urban/rural classification, SSP scenarios, and comparisons with the 2024 census. The panel interface is in Albanian.

An open website that gathers all **WorldPop** and **FuturePop** population data for Kosovo and **updates itself** whenever WorldPop publishes a new release. A GitHub Action runs every Monday. It checks the WorldPop API for newer Global2, age/sex and FuturePop releases. When it finds one, it clips the data to Kosovo and computes statistics for the 38 municipalities and 7 regions. Then it renders maps and animations, publishes a data release and redeploys GitHub Pages. The site is bilingual (Albanian/English) and offers maps, animations, charts, tables, scenario analysis, and PNG/CSV/GeoJSON/GeoTIFF/WebM exports.

Method notes: 100 m rasters are summed per municipality by cell centre. 1 km cells are split between municipalities by area using 10×10 supersampling. Regions and the national total are sums of municipalities. All figures are modelled estimates, not census counts.
