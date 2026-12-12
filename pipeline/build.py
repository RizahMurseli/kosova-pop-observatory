"""Build every dataset the website uses from the newest WorldPop releases.

    python pipeline/build.py            # discover, and rebuild only if WorldPop changed
    python pipeline/build.py --force    # rebuild anyway
    python pipeline/build.py --mock     # synthetic data, for testing without network

Outputs
    site_data/                 -> copied into the Pages site as /data
        stats.json             all tables (national, 7 regions, 38 municipalities)
        grid/*.json            1 km grids (Global2 2015-2030 + FuturePop SSP1-5 2025-2100)
        img100/*.png           100 m population rasters rendered for the map
        anim/*.gif             ready-made animations
        catalog.json           what was processed, versions, sources, downloads
    release/                   -> uploaded as a GitHub Release (GeoTIFFs, CSVs, zips)
    data/manifest.json         -> committed; what the last build processed
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import csv
import datetime as dt
import hashlib
import io
import json
import os
import re
import shutil
import sys
import tempfile
import time
import zipfile
from pathlib import Path

import geopandas as gpd
import numpy as np
import rasterio
from rasterio import features
from rasterio.transform import from_origin
from rasterio.windows import from_bounds

sys.path.insert(0, str(Path(__file__).parent))
import sources  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "raw"
SITE = ROOT / "site_data"
REL = ROOT / "release"
MANIFEST = ROOT / "data" / "manifest.json"
REPO = os.environ.get("GITHUB_REPOSITORY", "RizahMurseli/kosova-pop-observatory")
PAD = 0.02  # degrees around Kosovo when clipping

AGE_GROUPS = ["00", "01"] + [f"{a:02d}" for a in range(5, 95, 5)]
SSPS = ["SSP1", "SSP2", "SSP3", "SSP4", "SSP5"]


# --------------------------------------------------------------------------- helpers
def log(*a):
    print(*a, flush=True)


def manifest_hash(m: dict) -> str:
    return hashlib.sha256(json.dumps(m, sort_keys=True).encode()).hexdigest()[:16]


def fetch(url: str, dest_dir: Path) -> Path:
    """Download (or copy, for local/mock paths) a file once into raw/."""
    dest_dir.mkdir(parents=True, exist_ok=True)
    if not url.startswith("http"):
        return Path(url)
    dest = dest_dir / url.split("?")[0].rstrip("/").split("/")[-1]
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    tmp = dest.with_suffix(dest.suffix + ".part")
    log(f"  Downloading {dest.name}")
    for i in range(3):
        try:
            deadline = time.monotonic() + 1800
            with sources.SESSION.get(url, stream=True, timeout=(15, 60)) as r:
                r.raise_for_status()
                with open(tmp, "wb") as f:
                    downloaded, next_report = 0, 128 << 20
                    for chunk in r.iter_content(1 << 20):
                        if time.monotonic() > deadline:
                            raise TimeoutError(f"Download exceeded 30 minutes: {dest.name}")
                        f.write(chunk)
                        downloaded += len(chunk)
                        if downloaded >= next_report:
                            log(f"  {dest.name}: {downloaded >> 20} MiB downloaded")
                            next_report += 128 << 20
            tmp.rename(dest)
            return dest
        except Exception as e:  # noqa: BLE001
            tmp.unlink(missing_ok=True)
            log(f"  attempt {i+1} {url}: {e}")
    raise RuntimeError(f"download failed: {url}")



# --------------------------------------------------------------------------- remote reading
# Like a database "view": read only the Kosovo window straight from WorldPop's server
# with HTTP range requests (GDAL /vsicurl/), and download the whole file only if that fails.
os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("CPL_VSIL_CURL_ALLOWED_EXTENSIONS", ".tif,.tiff,.zip")
os.environ.setdefault("GDAL_HTTP_TIMEOUT", "45")
os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "2")
os.environ.setdefault("GDAL_HTTP_RETRY_DELAY", "3")
os.environ.setdefault("VSI_CACHE", "TRUE")
REMOTE_STATS = {"remote": 0, "downloaded": 0}


def read_any(url: str, sub: str, bounds):
    """Kosovo window of a raster: remote range read first, full download as fallback."""
    if re.search(r"/(?:XKX|KOS)/", url, re.I):
        REMOTE_STATS["downloaded"] += 1
        return read_clip(str(fetch(url, RAW / sub)), bounds)
    if url.startswith("http"):
        try:
            out = read_clip(f"/vsicurl/{url}", bounds)
            REMOTE_STATS["remote"] += 1
            return out
        except Exception as e:  # noqa: BLE001
            log(f"  remote read failed, downloading instead: {Path(url).name} ({e})")
    REMOTE_STATS["downloaded"] += 1
    return read_clip(str(fetch(url, RAW / sub)), bounds)


class HTTPRangeFile(io.RawIOBase):
    """Seekable read-only file over HTTP Range requests, so zipfile can read the
    central directory of a remote ZIP without downloading it."""

    def __init__(self, url):
        self.url, self.pos = url, 0
        r = sources.SESSION.head(url, allow_redirects=True, timeout=60)
        r.raise_for_status()
        self.size = int(r.headers["Content-Length"])
        # A response can advertise byte ranges but return the whole archive.
        self.read(1)
        self.pos = 0

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos

    def read(self, n=-1):
        if n is None or n < 0:
            n = self.size - self.pos
        if n == 0 or self.pos >= self.size:
            return b""
        end = min(self.size, self.pos + n) - 1
        with sources.SESSION.get(self.url, headers={"Range": f"bytes={self.pos}-{end}"},
                                 stream=True, timeout=(15, 45)) as response:
            expected = f"bytes {self.pos}-{end}/{self.size}"
            if response.status_code != 206 or response.headers.get("Content-Range") != expected:
                raise OSError(f"Server ignored or changed byte range ({response.status_code})")
            data = response.content
        if len(data) != end - self.pos + 1:
            raise OSError("Incomplete byte-range response")
        self.pos += len(data)
        return data

    def readinto(self, b):
        d = self.read(len(b))
        b[: len(d)] = d
        return len(d)


def remote_zip_members(url: str):
    """[(name, gdal_path)] if the rasters in a remote ZIP can be read in place, else None.
    In-place reading is efficient only for members stored without ZIP compression
    (GeoTIFFs are already compressed internally, so archives often store them)."""
    try:
        with zipfile.ZipFile(io.BufferedReader(HTTPRangeFile(url), 1 << 16)) as z:
            infos = [i for i in z.infolist() if i.filename.lower().endswith(".tif")]
        if infos and all(i.compress_type == zipfile.ZIP_STORED for i in infos):
            return [(i.filename, f"/vsizip//vsicurl/{url}/{i.filename}") for i in infos]
        log(f"  {Path(url).name}: rasters are ZIP-compressed, remote reading would not save data")
    except Exception as e:  # noqa: BLE001
        log(f"  remote ZIP listing failed ({e})")
    return None


def read_archive_member(archive_path, name, bounds):
    # Materialize one member so windowed GDAL reads don't restart ZIP inflation.
    with tempfile.TemporaryDirectory(dir=archive_path.parent) as scratch:
        raster = Path(scratch) / "member.tif"
        with zipfile.ZipFile(archive_path) as archive, archive.open(name) as src, raster.open("wb") as dst:
            shutil.copyfileobj(src, dst, 1 << 20)
        return read_clip(str(raster), bounds)


def kosovo():
    m = gpd.read_file(ROOT / "boundaries" / "kosovo_municipalities.geojson")
    r = gpd.read_file(ROOT / "boundaries" / "kosovo_regions.geojson")
    return m, r


def read_clip(path: str, bounds):
    """Read the Kosovo window of any raster (country file, global mosaic, file inside a zip)."""
    with rasterio.open(path) as src:
        w, s, e, n = bounds
        win = from_bounds(w - PAD, s - PAD, e + PAD, n + PAD, src.transform).round_offsets().round_lengths()
        arr = src.read(1, window=win, boundless=True, fill_value=src.nodata if src.nodata is not None else 0)
        tr = src.window_transform(win)
        arr = arr.astype("float32")
        if src.nodata is not None:
            arr[arr == src.nodata] = np.nan
        arr[(arr < 0) | (arr > 1e7)] = np.nan
        return arr, tr, src.crs


class Zones:
    """Fraction of every grid cell that falls in each municipality.

    1 km cells are split between municipalities by supersampling (10x10 sub-cells), so
    small municipalities such as Mamusha or Mitrovica North get a fair share instead of
    whatever cell centres happen to fall inside them. 100 m cells use cell centres.
    """

    def __init__(self, muni: gpd.GeoDataFrame, transform, shape, factor: int):
        self.ids = list(muni["id"])
        h, w = shape
        fine_tr = transform * transform.scale(1 / factor, 1 / factor)
        lab = features.rasterize(((g, i + 1) for i, g in enumerate(muni.geometry)),
                                 out_shape=(h * factor, w * factor), transform=fine_tr,
                                 fill=0, dtype="uint8")
        lab = lab.reshape(h, factor, w, factor)
        self.frac = np.zeros((len(self.ids), h, w), dtype="float32")
        for i in range(len(self.ids)):
            self.frac[i] = (lab == i + 1).sum(axis=(1, 3)) / (factor * factor)
        self.inside = self.frac.sum(axis=0)       # 0..1 share of the cell inside Kosovo

    def sums(self, arr) -> dict[str, float]:
        a = np.nan_to_num(arr, nan=0.0)
        return {mid: float((a * self.frac[i]).sum()) for i, mid in enumerate(self.ids)}


def cell_area_km2(transform, shape):
    """Area of each row of a WGS84 grid in km² (cells shrink towards the pole)."""
    h, _ = shape
    lat = transform.f + (np.arange(h) + 0.5) * transform.e
    dx = abs(transform.a) * 111.32 * np.cos(np.radians(lat))
    dy = abs(transform.e) * 110.57
    return (dx * dy)[:, None]


def roll_up(muni_vals: dict, muni: gpd.GeoDataFrame) -> tuple[dict, float]:
    reg: dict[str, float] = {}
    for mid, rid in zip(muni["id"], muni["region"]):
        reg[rid] = reg.get(rid, 0.0) + muni_vals.get(mid, 0.0)
    return reg, sum(muni_vals.values())


# --------------------------------------------------------------------------- rendering
def viridis_lut():
    from matplotlib import colormaps
    return (colormaps["viridis"](np.linspace(0, 1, 256))[:, :3] * 255).astype("uint8")


LUT = None


def render_png(arr, path: Path, vmax: float):
    """Population raster -> transparent PNG (log colour scale), for the web map."""
    global LUT
    if LUT is None:
        LUT = viridis_lut()
    from PIL import Image
    a = np.nan_to_num(arr, nan=0.0)
    t = np.clip(np.log1p(a) / np.log1p(vmax), 0, 1)
    idx = (t * 255).astype("uint8")
    rgba = np.zeros(a.shape + (4,), dtype="uint8")
    rgba[..., :3] = LUT[idx]
    rgba[..., 3] = np.where(a > 0.05, 230, 0)
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba, "RGBA").save(path, optimize=True)


def write_tif(arr, transform, crs, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    prof = dict(driver="GTiff", height=arr.shape[0], width=arr.shape[1], count=1, dtype="float32",
                crs=crs or "EPSG:4326", transform=transform, nodata=-99999, compress="deflate",
                predictor=3, tiled=True, blockxsize=256, blockysize=256)
    with rasterio.open(path, "w", **prof) as dst:
        dst.write(np.where(np.isnan(arr), -99999, arr).astype("float32"), 1)


def write_grid_json(arr, transform, zones: Zones, path: Path):
    """1 km grid for the browser: values rounded to whole people, -1 outside Kosovo."""
    h, w = arr.shape
    v = np.rint(np.nan_to_num(arr, nan=0.0)).astype("int64")
    v[zones.inside < 0.02] = -1
    obj = {"w": w, "h": h, "west": transform.c, "north": transform.f,
           "dx": transform.a, "dy": -transform.e, "values": v.ravel().tolist()}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":")))


def make_gif(frames: list[tuple[str, np.ndarray]], path: Path, vmax: float, outline):
    """Animated GIF with a year label, boundaries and legend."""
    import matplotlib
    matplotlib.use("Agg")
    import imageio.v2 as imageio
    import matplotlib.pyplot as plt
    from matplotlib.colors import LogNorm

    imgs = []
    for label, (arr, extent) in frames:
        fig, ax = plt.subplots(figsize=(6.4, 6.4), dpi=90)
        a = np.where(np.nan_to_num(arr) > 0.5, arr, np.nan)
        im = ax.imshow(a, extent=extent, cmap="viridis", norm=LogNorm(1, vmax), interpolation="nearest")
        outline.boundary.plot(ax=ax, color="#333", linewidth=0.4)
        ax.set_axis_off()
        ax.set_title(label, fontsize=13, loc="left")
        cb = fig.colorbar(im, ax=ax, fraction=0.035, pad=0.01)
        cb.set_label("banorë / km²  ·  people per km²", fontsize=8)
        ax.text(0.0, -0.02, "Data: WorldPop (CC BY 4.0)", transform=ax.transAxes, fontsize=7, va="top")
        fig.tight_layout()
        buf = io.BytesIO()
        fig.savefig(buf, format="png")
        plt.close(fig)
        buf.seek(0)
        imgs.append(imageio.imread(buf))
    path.parent.mkdir(parents=True, exist_ok=True)
    imageio.mimsave(path, imgs, duration=0.7, loop=0)


# --------------------------------------------------------------------------- build steps
class Builder:
    def __init__(self, man: dict):
        self.man = man
        self.muni, self.reg = kosovo()
        self.bounds = tuple(self.muni.total_bounds)
        self.stats = {"units": {
            "municipalities": [dict(id=r.id, name_sq=r.name_sq, name_en=r.name_en, region=r.region,
                                    area_km2=r.area_km2) for r in self.muni.itertuples()],
            "regions": [dict(id=r.id, name_sq=r.name_sq, name_en=r.name_en, area_km2=r.area_km2)
                        for r in self.reg.itertuples()]},
            "series": {}, "age": None, "settlement": None}
        self.grids: dict[str, list[int]] = {}
        self.downloads: list[dict] = []
        self.gif_frames: dict[str, list] = {}

    def add_series(self, key, label, source, res, values_by_year: dict[int, dict]):
        years = sorted(values_by_year)
        muni_ids = list(self.muni["id"])
        s = {"label": label, "source": source, "resolution": res, "years": years,
             "municipalities": {m: [round(values_by_year[y][m]) for y in years] for m in muni_ids},
             "regions": {}, "national": []}
        for y in years:
            reg, nat = roll_up(values_by_year[y], self.muni)
            for rid, v in reg.items():
                s["regions"].setdefault(rid, []).append(round(v))
            s["national"].append(round(nat))
        self.stats["series"][key] = s

    # ---- Global2 population, 100 m (municipal tables, map rasters, GeoTIFFs, 100 m CSV)
    def population_100m(self):
        info = self.man["population"].get("100m") or {}
        files = info.get("files") or {}
        if not files:
            return
        log(f"Global2 100 m: {len(files)} years")
        vals, zones, built = {}, None, {}
        vmax = None
        img_meta = {}
        tif_dir = REL / "tmp_g2_100m"
        for y in sorted(files, key=int):
            arr, tr, crs = read_any(files[y], "g2_100m", self.bounds)
            if zones is None:
                zones = Zones(self.muni, tr, arr.shape, 1)
                area = cell_area_km2(tr, arr.shape)
                mask = zones.inside > 0
            arr = np.where(mask, arr, np.nan)
            vals[int(y)] = zones.sums(arr)
            populated = (np.nan_to_num(arr) > 0).astype("float32") * area
            built[int(y)] = zones.sums(populated)
            vmax = vmax or float(np.nanpercentile(arr[arr > 0], 99.9))
            render_png(arr, SITE / "img100" / f"pop_{y}.png", vmax)
            write_tif(arr, tr, crs, tif_dir / f"kosovo_pop_100m_{y}.tif")
            h, w = arr.shape
            img_meta[y] = f"img100/pop_{y}.png"
            # 100 x 100 m grid as CSV (populated cells only)
            rows, cols = np.nonzero(np.nan_to_num(arr) > 0)
            xs, ys = rasterio.transform.xy(tr, rows, cols)
            ids = np.full(arr.shape, -1, dtype=int)
            for i in range(len(zones.ids)):
                ids[zones.frac[i] > 0.5] = i
            csv_path = REL / "tmp_csv" / f"kosovo_grid100m_{y}.csv"
            csv_path.parent.mkdir(parents=True, exist_ok=True)
            with open(csv_path, "w", newline="") as f:
                wr = csv.writer(f)
                wr.writerow(["lon", "lat", "population", "municipality_id"])
                for x_, y_, r, c in zip(xs, ys, rows, cols):
                    k = ids[r, c]
                    wr.writerow([f"{x_:.5f}", f"{y_:.5f}", f"{arr[r, c]:.2f}", zones.ids[k] if k >= 0 else ""])
        west, south, east, north = rasterio.transform.array_bounds(h, w, tr)
        self.stats["img100"] = {"bounds": [[south, west], [north, east]], "vmax": vmax, "files": img_meta}
        self.add_series("g2", "WorldPop Global2", info.get("alias"), "100m", vals)
        self.stats["settlement"] = {"label": "populated 100 m cells (km²)", "source": info.get("alias"),
                                    "years": sorted(built),
                                    "municipalities": {m: [round(built[y][m], 2) for y in sorted(built)]
                                                       for m in self.muni["id"]}}
        self.zip_dir(tif_dir, "kosovo_population_100m_geotiff.zip", "GeoTIFF 100 m, Global2 " + str(info.get("alias")))
        self.zip_dir(REL / "tmp_csv", "kosovo_grid_100m_csv.zip", "CSV 100×100 m grid (lon, lat, population, municipality)")

    # ---- Global2 1 km grid (for the interactive grid map, comparable with FuturePop)
    def population_1km(self):
        info = self.man["population"].get("1km") or {}
        files = info.get("files") or {}
        if not files:
            return
        log(f"Global2 1 km: {len(files)} years")
        zones = None
        frames = []
        tif_dir = REL / "tmp_g2_1km"
        for y in sorted(files, key=int):
            arr, tr, crs = read_any(files[y], "g2_1km", self.bounds)
            if zones is None:
                zones = Zones(self.muni, tr, arr.shape, 10)
            write_grid_json(arr, tr, zones, SITE / "grid" / f"g2_{y}.json")
            write_tif(np.where(zones.inside > 0, arr, np.nan), tr, crs, tif_dir / f"kosovo_pop_1km_{y}.tif")
            self.grids.setdefault("g2", []).append(int(y))
            frames.append((f"Kosova · {y} · WorldPop Global2", (arr, self.extent(tr, arr.shape))))
        self.gif_frames["g2"] = frames
        self.zip_dir(tif_dir, "kosovo_population_1km_geotiff.zip", "GeoTIFF 1 km, Global2 " + str(info.get("alias")))

    # ---- FuturePop SSP1-5
    def futurepop(self):
        fp = self.man.get("futurepop") or {}
        def scenario(item):
            ssp, url = item
            self.futurepop_scenario(ssp, url, fp.get("version"))

        # Two archives at a time, with each archive removed after Kosovo is clipped.
        with cf.ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(scenario, (fp.get("files") or {}).items()))

    def futurepop_scenario(self, ssp, url, version):
        log(f"FuturePop {ssp}: {url}")
        remote = url.startswith("http")
        archive_source = url.lower().endswith(".zip")
        local = None
        if archive_source:
            paths = remote_zip_members(url) if remote else None
            if not paths:
                local = fetch(url, RAW / "futurepop")
                with zipfile.ZipFile(local) as archive:
                    paths = [(name, None) for name in archive.namelist() if name.lower().endswith(".tif")]
                REMOTE_STATS["downloaded"] += int(remote)
        else:
            paths = [(Path(url).name, None)]
        vals, zones, frames = {}, None, []
        key = ssp.lower()
        tif_dir = REL / f"tmp_{key}"
        for name, p in paths:
            m = re.search(r"(?<![A-Za-z0-9])(20\d\d|2100)(?!\d)", Path(name).name)
            if not m:
                continue
            y = int(m.group(1))
            log(f"  FuturePop {ssp} {y}: {Path(name).name}")
            if archive_source:
                if local is None:
                    try:
                        arr, tr, crs = read_clip(p, self.bounds)
                        REMOTE_STATS["remote"] += 1
                    except Exception as error:
                        log(f"  Remote ZIP raster failed: {error}")
                        local = fetch(url, RAW / "futurepop")
                        REMOTE_STATS["downloaded"] += 1
                if local is not None:
                    arr, tr, crs = read_archive_member(local, name, self.bounds)
            else:
                arr, tr, crs = read_any(url, "futurepop", self.bounds)
            if not np.any(arr > 0):
                raise ValueError(f"Empty population raster for {ssp} {y}")
            if zones is None or grid != (tr, arr.shape):
                grid = (tr, arr.shape)
                zones = Zones(self.muni, tr, arr.shape, 10)
            vals[y] = zones.sums(arr)
            write_grid_json(arr, tr, zones, SITE / "grid" / f"{key}_{y}.json")
            write_tif(np.where(zones.inside > 0, arr, np.nan), tr, crs, tif_dir / f"kosovo_{key}_1km_{y}.tif")
            self.grids.setdefault(key, []).append(y)
            frames.append((y, (f"Kosova · {y} · FuturePop {ssp}", (arr, self.extent(tr, arr.shape)))))
        if vals:
            self.add_series(key, f"FuturePop {ssp}", version, "1km", vals)
            self.gif_frames[key] = [f for _, f in sorted(frames, key=lambda t: t[0])]
            self.grids[key].sort()
            self.zip_dir(tif_dir, f"kosovo_futurepop_{key}_1km_geotiff.zip",
                         f"GeoTIFF 1 km, FuturePop {ssp} {version}")
        if local is not None and url.startswith("http"):
            local.unlink(missing_ok=True)   # global zips are big; keep the runner disk free

    # ---- Age & sex
    def age(self):
        info = self.man.get("age") or {}
        files = info.get("files") or {}
        if not files:
            return
        years = sorted(files, key=int)
        log(f"Age/sex: {info.get('alias')} {len(years)} years")
        factor = 1 if info.get("res") == "100m" else 10
        zones_cache = {}
        out = {"source": info.get("alias"), "groups": AGE_GROUPS, "years": [int(y) for y in years],
               "municipalities": {}, "regions": {}, "national": {}}

        def one(u):
            mm = re.search(r"_([fm])_(\d{2})_\d{4}_", Path(u).name)
            if not mm or mm.group(2) not in AGE_GROUPS:
                return u, None, None
            return u, mm, read_any(u, "age", self.bounds)

        for y in years:
            log(f"  Age/sex {y}: {len(files[y])} rasters")
            with cf.ThreadPoolExecutor(8) as ex:
                got = list(ex.map(one, files[y]))
            per = {m: {"m": [0.0] * len(AGE_GROUPS), "f": [0.0] * len(AGE_GROUPS)} for m in self.muni["id"]}
            for u, mm, res in got:
                if res is None:
                    continue
                arr, tr, _ = res
                zk = (arr.shape, tr.c, tr.f)
                if zk not in zones_cache:
                    zones_cache[zk] = Zones(self.muni, tr, arr.shape, factor)
                gi = AGE_GROUPS.index(mm.group(2))
                for mid, v in zones_cache[zk].sums(arr).items():
                    per[mid][mm.group(1)][gi] += v
            nat = {"m": [0.0] * len(AGE_GROUPS), "f": [0.0] * len(AGE_GROUPS)}
            reg = {}
            for mid, rid in zip(self.muni["id"], self.muni["region"]):
                out["municipalities"].setdefault(mid, {})[y] = {s: [round(v) for v in per[mid][s]] for s in "mf"}
                r = reg.setdefault(rid, {"m": [0.0] * len(AGE_GROUPS), "f": [0.0] * len(AGE_GROUPS)})
                for s in "mf":
                    for i, v in enumerate(per[mid][s]):
                        r[s][i] += v
                        nat[s][i] += v
            for rid, r in reg.items():
                out["regions"].setdefault(rid, {})[y] = {s: [round(v) for v in r[s]] for s in "mf"}
            out["national"][y] = {s: [round(v) for v in nat[s]] for s in "mf"}
            if os.environ.get("CI"):
                shutil.rmtree(RAW / "age", ignore_errors=True)
        self.stats["age"] = out

    # ---- Settlement layer from WorldPop (if published for Kosovo)
    def settlement_layer(self):
        info = self.man.get("settlement") or {}
        files = info.get("files") or {}
        if not files:
            return
        log(f"Settlement: {info.get('alias')}")
        vals, zones, area = {}, None, None
        for y in sorted(files, key=int):
            try:
                arr, tr, _ = read_any(files[y], "settlement", self.bounds)
            except Exception as e:  # noqa: BLE001
                log(f"  skip {y}: {e}")
                continue
            if zones is None:
                zones = Zones(self.muni, tr, arr.shape, 1 if abs(tr.a) < 0.005 else 10)
                area = cell_area_km2(tr, arr.shape)
            share = np.clip(np.nan_to_num(arr), 0, 1)  # binary or fractional built-up
            vals[int(y)] = zones.sums(share * area)
        if vals:
            yrs = sorted(vals)
            self.stats["settlement_layer"] = {
                "label": info.get("name"), "source": f"{info.get('category')}/{info.get('alias')}", "years": yrs,
                "municipalities": {m: [round(vals[y][m], 2) for y in yrs] for m in self.muni["id"]}}

    # ---- outputs
    def extent(self, tr, shape):
        h, w = shape
        return [tr.c, tr.c + w * tr.a, tr.f + h * tr.e, tr.f]

    def zip_dir(self, d: Path, name: str, desc: str):
        if not d.exists():
            return
        out = REL / name
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for f in sorted(d.iterdir()):
                z.write(f, f.name)
        shutil.rmtree(d)
        self.downloads.append({"file": name, "desc": desc, "size_mb": round(out.stat().st_size / 1e6, 1)})

    def tables(self):
        """Flat CSV tables, also published in the release."""
        rows = [["series", "level", "id", "name_sq", "name_en", "year", "population"]]
        names = {u["id"]: u for u in self.stats["units"]["municipalities"] + self.stats["units"]["regions"]}
        for k, s in self.stats["series"].items():
            for i, y in enumerate(s["years"]):
                rows.append([k, "national", "XK", "Kosova", "Kosovo", y, s["national"][i]])
                for lvl in ("regions", "municipalities"):
                    for uid, v in s[lvl].items():
                        rows.append([k, lvl[:-1] if lvl != "municipalities" else "municipality", uid,
                                     names[uid]["name_sq"], names[uid]["name_en"], y, v[i]])
        REL.mkdir(parents=True, exist_ok=True)
        with open(REL / "kosovo_population_tables.csv", "w", newline="", encoding="utf-8") as f:
            csv.writer(f).writerows(rows)
        self.downloads.append({"file": "kosovo_population_tables.csv",
                               "desc": "All population series × national / region / municipality × year",
                               "size_mb": round((REL / "kosovo_population_tables.csv").stat().st_size / 1e6, 2)})

    def gifs(self):
        anim = {}
        for key, frames in self.gif_frames.items():
            if not frames:
                continue
            vmax = max(float(np.nanpercentile(a[a > 0], 99.5)) for _, (a, _) in frames)
            p = SITE / "anim" / f"{key}.gif"
            make_gif(frames, p, vmax, self.muni)
            shutil.copy(p, REL / f"kosovo_animation_{key}.gif")
            anim[key] = f"anim/{key}.gif"
        self.stats["animations"] = anim

    def finish(self, tag: str):
        SITE.mkdir(parents=True, exist_ok=True)
        geo = self.muni.copy()
        geo.to_file(SITE / "municipalities.geojson", driver="GeoJSON", COORDINATE_PRECISION=5)
        self.reg.to_file(SITE / "regions.geojson", driver="GeoJSON", COORDINATE_PRECISION=5)
        for f in ("municipalities.geojson", "regions.geojson"):
            shutil.copy(SITE / f, REL / f"kosovo_{f}")
        self.stats["grids"] = self.grids
        self.stats["updated"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
        self.stats["release_tag"] = tag
        (SITE / "stats.json").write_text(json.dumps(self.stats, separators=(",", ":"), ensure_ascii=False))
        catalog = {"updated": self.stats["updated"], "release_tag": tag, "repo": REPO,
                   "release_url": f"https://github.com/{REPO}/releases/tag/{tag}",
                   "downloads": [dict(d, url=f"https://github.com/{REPO}/releases/download/{tag}/{d['file']}")
                                 for d in sorted(self.downloads, key=lambda item: item["file"])],
                   "manifest": self.man}
        (SITE / "catalog.json").write_text(json.dumps(catalog, indent=1, ensure_ascii=False))


def mock_manifest() -> dict:
    """Synthetic rasters shaped like the real ones, for offline testing of the whole chain."""
    import mock
    return mock.build(RAW / "mock", ROOT)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--mock", action="store_true")
    ap.add_argument("--population-only", action="store_true", help="Publish a first edition with real Global2 population")
    ap.add_argument("--futurepop-smoke", choices=SSPS, help="Read the first usable raster of one real FuturePop archive; never publish")
    ap.add_argument("--check-only", action="store_true", help="only report whether WorldPop changed")
    a = ap.parse_args()

    if a.futurepop_smoke:
        future = sources.discover_futurepop()
        url = future["files"][a.futurepop_smoke]
        local = fetch(url, RAW / "futurepop")
        muni, _ = kosovo()
        with zipfile.ZipFile(local) as archive:
            member = next(n for n in archive.namelist() if n.lower().endswith(".tif"))
        arr, tr, _ = read_archive_member(local, member, muni.total_bounds)
        total = sum(Zones(muni, tr, arr.shape, 10).sums(arr).values())
        if total <= 0:
            raise RuntimeError(f"No population in Kosovo raster {member}")
        log(f"{a.futurepop_smoke}: {member} -> {arr.shape}, {total:,.0f} people")
        return
    if a.population_only:
        man = {"mode": "population-only", "population": sources.discover_population(),
               "futurepop": {}, "age": {}, "settlement": {}}
    else:
        man = mock_manifest() if a.mock else sources.discover()
    if not a.mock and not a.check_only:
        for resolution in ("100m", "1km"):
            available = man["population"].get(resolution, {}).get("files", {})
            missing = set(map(str, range(2015, 2031))) - set(available)
            if missing:
                sys.exit(f"Global2 {resolution}: missing years {', '.join(sorted(missing))}")
        if not a.population_only and set(man["futurepop"].get("files", {})) != set(SSPS):
            sys.exit("FuturePop discovery did not return all five scenarios")
    h = manifest_hash(man)
    old = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {}
    changed = old.get("hash") != h
    log(f"manifest {h} (previous {old.get('hash')}) -> {'CHANGED' if changed else 'unchanged'}")
    gh_out = os.environ.get("GITHUB_OUTPUT")
    if gh_out:
        with open(gh_out, "a") as f:
            f.write(f"changed={'true' if changed or a.force else 'false'}\n")
    if a.check_only or (not changed and not a.force):
        return

    if not (man["population"].get("100m", {}).get("files") or man["futurepop"].get("files")):
        sys.exit("No WorldPop files could be discovered; leaving the site as it is.")

    for d in (SITE, REL):
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
    tag = "data-" + dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d-%H%M")
    b = Builder(man)
    b.population_100m()
    b.population_1km()
    b.futurepop()
    b.age()
    b.settlement_layer()
    b.tables()
    b.gifs()
    if not a.mock and not a.population_only:
        for scenario in SSPS:
            years = set(b.grids.get(scenario.lower(), ()))
            if not set(range(2030, 2101, 5)) <= years:
                sys.exit(f"{scenario}: FuturePop projections for 2030–2100 are incomplete")
    b.finish(tag)
    if not a.mock:
        MANIFEST.parent.mkdir(parents=True, exist_ok=True)
        MANIFEST.write_text(json.dumps({"hash": h, "built": b.stats["updated"], "release_tag": tag,
                                        "manifest": man}, indent=1))
    if gh_out:
        with open(gh_out, "a") as f:
            f.write(f"tag={tag}\n")
    log(f"done: {tag} · rasters read in place on WorldPop: {REMOTE_STATS['remote']}, downloaded: {REMOTE_STATS['downloaded']}")


if __name__ == "__main__":
    main()
