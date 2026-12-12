"""Discover the newest WorldPop / FuturePop datasets available for Kosovo.

Everything here is *discovery only*: it returns a manifest (plain dict) that lists
which release of each product is newest and which files belong to it. The build step
compares that manifest with the last one it processed and only re-runs when
something changed, which is how the site updates itself when WorldPop publishes.
"""
from __future__ import annotations

import json
import re
import time
from html.parser import HTMLParser
from urllib.parse import urljoin

import requests

HUB = "https://hub.worldpop.org/rest/data"
FUTUREPOP_DIR = "https://data.worldpop.org/repo/prj/FuturePop/"
ISO_CANDIDATES = ["XKX", "KOS"]          # WorldPop Global2 uses XKX, the 2000-2020 archive KOS
UA = {"User-Agent": "kosova-pop-observatory (+https://github.com)"}

SESSION = requests.Session()
SESSION.headers.update(UA)


def get_json(url: str, params: dict | None = None, tries: int = 4):
    for i in range(tries):
        try:
            r = SESSION.get(url, params=params, timeout=60)
            if r.status_code == 404:
                return None
            r.raise_for_status()
            return r.json()
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                print(f"  ! {url} {params or ''}: {e}")
                return None
            time.sleep(3 * (i + 1))


def get_text(url: str, tries: int = 4) -> str | None:
    for i in range(tries):
        try:
            r = SESSION.get(url, timeout=60)
            if r.status_code == 404:
                return None
            r.raise_for_status()
            return r.text
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                print(f"  ! {url}: {e}")
                return None
            time.sleep(3 * (i + 1))


def head_ok(url: str) -> bool:
    try:
        r = SESSION.head(url, timeout=60, allow_redirects=True)
        return r.status_code == 200
    except Exception:  # noqa: BLE001
        return False


# --------------------------------------------------------------------------- hub API
def list_aliases(category: str) -> list[dict]:
    js = get_json(f"{HUB}/{category}")
    return (js or {}).get("data", []) if isinstance(js, dict) else []


def release_key(alias: str):
    """'G2_CN_POP_R25A_100m' -> (25, 'A'); used to sort releases newest-first."""
    m = re.search(r"_R(\d{2})([A-Z])_", alias + "_")
    return (int(m.group(1)), m.group(2)) if m else (0, "")


def pick_latest_g2(aliases: list[dict], kind: str, res: str) -> str | None:
    """Newest Global2 constrained release for e.g. kind='POP', res='100m'.

    Matches G2_CN_POP_R25A_100m, and future ones such as G2_CN_POP_R26A_100m.
    Zipped (`_z`) and under-18 variants are ignored.
    """
    pat = re.compile(rf"^G2_CN_{kind}_R\d{{2}}[A-Z]_{res}$")
    cands = [a["alias"] for a in aliases if pat.match(a.get("alias") or "")]
    return max(cands, key=release_key) if cands else None


def country_entries(category: str, alias: str) -> tuple[str | None, list[dict]]:
    for iso in ISO_CANDIDATES:
        js = get_json(f"{HUB}/{category}/{alias}", {"iso3": iso})
        data = (js or {}).get("data") if isinstance(js, dict) else None
        if data:
            return iso, data
    return None, []


def entry_year(e: dict) -> int | None:
    for k in ("popyear", "year"):
        v = e.get(k)
        if v and str(v)[:4].isdigit():
            return int(str(v)[:4])
    m = re.search(r"(20\d\d|2100)", json.dumps(e.get("files", "")))
    return int(m.group(1)) if m else None


def entry_files(e: dict) -> list[str]:
    f = e.get("files") or []
    if isinstance(f, str):
        f = [f]
    return [u for u in f if isinstance(u, str) and u.startswith("http")]


# --------------------------------------------------------------------------- products
def discover_population() -> dict:
    """Global2 population counts 2015-2030, 100 m and 1 km."""
    aliases = list_aliases("pop")
    out = {}
    for res in ("100m", "1km"):
        alias = pick_latest_g2(aliases, "POP", res)
        files = {}
        iso = None
        if alias:
            iso, entries = country_entries("pop", alias)
            for e in entries:
                y = entry_year(e)
                tifs = [u for u in entry_files(e) if u.lower().endswith(".tif")]
                if y and tifs:
                    files[str(y)] = tifs[0]
        if not files:                       # API down or changed: fall back to the known layout
            alias = alias or f"G2_CN_POP_R25A_{res}"
            rel = "R20%02d%s" % release_key(alias) if release_key(alias)[0] else "R2025A"
            for y in range(2015, 2031):
                u = (f"https://data.worldpop.org/GIS/Population/Global_2015_2030/{rel}/{y}/XKX/v1/"
                     f"{res}/constrained/xkx_pop_{y}_CN_{res}_{rel}_v1.tif")
                files[str(y)] = u
            if not head_ok(files["2020"]):
                files = {}
        out[res] = {"alias": alias, "iso": iso, "files": files}
        print(f"  population {res}: {alias} ({len(files)} years)")
    return out


def discover_age() -> dict:
    """Global2 age & sex structures (5-year groups, male/female)."""
    aliases = list_aliases("age_structures")
    for res in ("100m", "1km"):
        alias = pick_latest_g2(aliases, "Age", res)
        if not alias:
            continue
        iso, entries = country_entries("age_structures", alias)
        files: dict[str, list[str]] = {}
        for e in entries:
            y = entry_year(e)
            fl = [u for u in entry_files(e) if re.search(r"_[fm]_\d{2}_\d{4}_", u)]
            if y and fl:
                files.setdefault(str(y), []).extend(fl)
        if files:
            print(f"  age/sex {res}: {alias} ({len(files)} years)")
            return {"alias": alias, "res": res, "iso": iso,
                    "files": {y: sorted(set(v)) for y, v in files.items()}}
    print("  age/sex: not found")
    return {}


def discover_settlement() -> dict:
    """Built-settlement / settlement-growth layers, if WorldPop has them for Kosovo."""
    for cat in ("gbsg", "urban_change"):
        for a in sorted(list_aliases(cat), key=lambda a: release_key(a.get("alias", "")), reverse=True):
            alias = a.get("alias")
            if not alias:
                continue
            iso, entries = country_entries(cat, alias)
            files = {}
            for e in entries:
                y = entry_year(e)
                tifs = [u for u in entry_files(e) if u.lower().endswith(".tif")]
                if y and tifs:
                    files[str(y)] = tifs[0]
            if files:
                print(f"  settlement: {cat}/{alias} ({len(files)} years)")
                return {"category": cat, "alias": alias, "name": a.get("name"), "files": files}
    print("  settlement: not found (built area will be derived from populated 100 m cells)")
    return {}


class _Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            for k, v in attrs:
                if k == "href" and v:
                    self.links.append(v)


def _links(url: str) -> list[str]:
    html = get_text(url)
    if not html:
        return []
    p = _Links()
    p.feed(html)
    return [urljoin(url, h) for h in p.links]


def version_key(name: str):
    nums = re.findall(r"\d+", re.sub(r"^.*?_v", "", name))
    return tuple(int(n) for n in nums)


def discover_futurepop() -> dict:
    """FuturePop SSP1-5 1 km projections (global zips, one per scenario)."""
    zips: dict[str, str] = {}
    version = None
    # 1) hub API
    aliases = [a["alias"] for a in list_aliases("future_pop") if a.get("alias")]
    for alias in sorted(aliases, key=version_key, reverse=True):
        js = get_json(f"{HUB}/future_pop/{alias}")
        for e in ((js or {}).get("data") or []) if isinstance(js, dict) else []:
            for u in entry_files(e):
                m = re.search(r"(SSP[1-5])", u, re.I)
                if m and u.lower().endswith((".zip", ".tif")):
                    zips[m.group(1).upper()] = u
        if zips:
            version = alias
            break
    # Current versions have a release directory and a population download page.
    dirs = [l for l in _links(FUTUREPOP_DIR) if re.search(r"SSPs?_1km_v[\d_]+/?$", l)]
    for folder in sorted(dirs, key=version_key, reverse=True):
        release_dirs = [u for u in _links(folder) if re.search(r"/R20\d{2}[A-Z]/$", u)]
        catalogs = sorted(set(release_dirs), reverse=True) or [folder]
        for catalog in catalogs:
            found = {}
            for link in _links(catalog):
                match = re.search(r"(SSP[1-5]).*\.zip$", link, re.I)
                if match and ("2100_2300" not in link and
                              (not release_dirs or "/population/" in link)):
                    found[match.group(1).upper()] = link
            if len(found) == 5:
                label = folder.rstrip("/").rsplit("/", 1)[-1]
                if release_dirs:
                    label += " " + catalog.rstrip("/").rsplit("/", 1)[-1]
                print(f"  FuturePop: {label} ({len(found)} scenarios)")
                return {"version": label, "files": dict(sorted(found.items()))}
    # 3) known v0.2 layout as last resort
    if not zips:
        base = "https://data.worldpop.org/repo/prj/FuturePop/SSPs_1km_v0_2/"
        cand = {f"SSP{i}": f"{base}FuturePop_SSP{i}_1km_v0_2.zip" for i in range(1, 6)}
        if head_ok(cand["SSP2"]):
            zips, version = cand, "SSPs_1km_v0_2"
    print(f"  FuturePop: {version} ({len(zips)} scenarios)")
    return {"version": version, "files": dict(sorted(zips.items()))}


def discover() -> dict:
    print("Discovering WorldPop datasets for Kosovo …", flush=True)
    return {
        "population": discover_population(),
        "age": discover_age(),
        "settlement": discover_settlement(),
        "futurepop": discover_futurepop(),
    }


if __name__ == "__main__":
    print(json.dumps(discover(), indent=1)[:4000])
