"""Synthetic stand-ins for the WorldPop files, used only by `build.py --mock` to test
the whole chain (clipping, zonal statistics, rendering, website) without downloading."""
from __future__ import annotations

import zipfile
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin

CITIES = [(42.663, 21.165, 1.0), (42.215, 20.741, .55), (42.659, 20.288, .4), (42.384, 20.430, .4),
          (42.891, 20.866, .35), (42.370, 21.155, .4), (42.463, 21.469, .35), (42.802, 21.233, .2)]
W, N, E, S = 19.95, 43.30, 21.85, 41.82


def surface(res, growth=1.0, spread=1.0):
    nx, ny = int(round((E - W) / res)), int(round((N - S) / res))
    lon = W + (np.arange(nx) + .5) * res
    lat = N - (np.arange(ny) + .5) * res
    X, Y = np.meshgrid(lon, lat)
    z = np.zeros_like(X)
    for la, lo, wgt in CITIES:
        d2 = ((X - lo) * 0.74) ** 2 + (Y - la) ** 2
        z += wgt * np.exp(-d2 / (2 * (0.035 * spread) ** 2)) + 0.08 * wgt * np.exp(-d2 / (2 * 0.25 ** 2))
    rng = np.random.default_rng(1)
    z *= rng.uniform(.6, 1.4, z.shape)
    z[z < 0.004] = 0
    return z / z.sum() * 1.75e6 * growth, from_origin(W, N, res, res)


def write(path, arr, tr):
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(path, "w", driver="GTiff", height=arr.shape[0], width=arr.shape[1], count=1,
                       dtype="float32", crs="EPSG:4326", transform=tr, nodata=-99999, compress="deflate") as d:
        d.write(arr.astype("float32"), 1)


def build(raw: Path, root: Path) -> dict:
    raw.mkdir(parents=True, exist_ok=True)
    man = {"population": {"100m": {"alias": "MOCK_100m", "files": {}}, "1km": {"alias": "MOCK_1km", "files": {}}},
           "age": {}, "settlement": {}, "futurepop": {"version": "MOCK", "files": {}}}
    r100, r1k = 1 / 1200, 1 / 120
    for y in range(2015, 2031):
        g = 1 + (y - 2015) * 0.004
        for res, key in ((r100, "100m"), (r1k, "1km")):
            p = raw / f"pop_{key}_{y}.tif"
            if not p.exists():
                a, tr = surface(res, g, 1 + (y - 2015) * .01)
                write(p, a, tr)
            man["population"][key]["files"][str(y)] = str(p)
    groups = ["00", "01"] + [f"{a:02d}" for a in range(5, 95, 5)]
    shares = np.array([1.1, 4.4] + [7.5, 7.6, 7.8, 8.2, 8.4, 8.0, 7.2, 6.5, 6.0, 5.6, 5.0, 4.4, 3.6, 2.6, 1.6, 0.9, .4, .2])
    shares = shares / shares.sum()
    man["age"] = {"alias": "MOCK_age", "res": "1km", "files": {}}
    for y in (2015, 2020, 2025, 2030):
        base, tr = surface(r1k, 1 + (y - 2015) * .004)
        aging = np.linspace(1 - (y - 2015) * .01, 1 + (y - 2015) * .02, len(groups))
        sh = shares * aging / (shares * aging).sum()
        fl = []
        for s, f in (("m", .495), ("f", .505)):
            for g, w in zip(groups, sh):
                p = raw / "age" / f"xkx_{s}_{g}_{y}_CN_1km_MOCK.tif"
                if not p.exists():
                    write(p, base * w * f, tr)
                fl.append(str(p))
        man["age"]["files"][str(y)] = fl
    for i, gr in enumerate([0.93, 1.0, 1.12, 0.97, 0.88], start=1):
        z = raw / f"FuturePop_SSP{i}_1km_MOCK.zip"
        if not z.exists():
            with zipfile.ZipFile(z, "w") as zz:
                for y in range(2025, 2101, 5):
                    t = (y - 2025) / 75
                    a, tr = surface(r1k, 1.04 * (gr ** (t * 3)), 1 + t * (0.6 if i in (1, 5) else .2))
                    tmp = raw / "tmp.tif"
                    write(tmp, a, tr)
                    zz.write(tmp, f"FuturePop_SSP{i}_1km/ssp{i}_{y}_1km.tif")
        man["futurepop"]["files"][f"SSP{i}"] = str(z)
    return man
