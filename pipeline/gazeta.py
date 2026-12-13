"""Build the newspaper bundle and a feed of dated notices from official sources."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
import json
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET

PANEL = {
    "indicators": "indicators.json", "scenarios": "scenarios.json",
    "pyramids": "pyramids.json", "classes": "classes.json", "quality": "quality.json",
    "degurba": "degurba.json", "concentration": "concentration.json",
}
ASK_HOST = "https://askdata.rks-gov.net"
ASK_BRANCHES = [
    "Births and deaths/Births/Monthly indicators",
    "Births and deaths/Mortality/Monthly indicators",
    "Migration",
    "Estimate, projection and structure of population/Population estimate",
    "Estimate, projection and structure of population/Population projection",
]
REPO = "RizahMurseli/kosova-pop-observatory"
PUBLISHED_NEWS = "https://rizahmurseli.github.io/kosova-pop-observatory/gazeta-news.json"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, data):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    temp.replace(path)


def fetch(url):
    request = Request(url, headers={"User-Agent": "Kosova Pop Observatory (public data updates)"})
    with urlopen(request, timeout=12) as response:
        data = response.read(2_000_001)
    if len(data) > 2_000_000:
        raise ValueError("Official source response exceeded the expected size")
    return data


def d3_geo(geo):
    # D3 uses clockwise exterior rings for polygons smaller than a hemisphere.
    for feature in geo["features"]:
        geometry = feature["geometry"]
        polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
        for polygon in polygons:
            for index, ring in enumerate(polygon):
                area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:]))
                if (area > 0) == (index == 0):
                    ring.reverse()
    return geo


def build_bundle(directory):
    panel = directory / "panel"
    bundle = {key: read_json(panel / file)["rows"] for key, file in PANEL.items()}
    coverage = {(row["id"], int(row["viti"])) for row in bundle["indicators"]}
    units = {uid for uid, _ in coverage}
    for year in (2015, 2024, 2025, 2030):
        if any((uid, year) not in coverage for uid in units):
            raise ValueError(f"Newspaper indicators lack required coverage for {year}")
    if "XK" not in units or not bundle["quality"]:
        raise ValueError("Newspaper requires Kosovo's national and census statistics")
    bundle["geo"] = d3_geo(read_json(panel / "municipalities.json"))
    bundle["grid"] = read_json(panel / "degurba_grid.json")
    if not bundle["grid"]["years"].get("Global2 2025"):
        raise ValueError("The 2025 DEGURBA map is missing")
    catalog = read_json(directory / "catalog.json")
    bundle["release"] = catalog["release_tag"]
    manifest = catalog.get("manifest", {})
    bundle["versions"] = {
        "global2": manifest.get("population", {}).get("100m", {}).get("alias"),
        "futurepop": (manifest.get("futurepop") or {}).get("version"),
    }
    write_json(directory / "gazeta-data.json", bundle)
    print(f"Newspaper bundle: {bundle['release']}, {len(units)} editions")


def worldpop():
    root = ET.fromstring(fetch("https://www.worldpop.org/feed/"))
    entries = []
    for item in root.findall("./channel/item"):
        categories = {(node.text or "").lower() for node in item.findall("category")}
        if not categories.intersection({"population data", "futurepop", "census", "open data", "migration"}):
            continue
        title, url = item.findtext("title"), item.findtext("link")
        published = item.findtext("pubDate")
        if title and url and published:
            entries.append({
                "title": " ".join(title.split()), "url": url,
                "date": parsedate_to_datetime(published).date().isoformat(), "source": "WorldPop",
            })
    return entries


def ask_branch(branch):
    path = "Population/" + branch
    rows = json.loads(fetch(f"{ASK_HOST}/api/v1/sq/ASKdata/{quote(path)}"))
    entries = []
    for row in rows:
        if row.get("type") == "t" and row.get("updated") and row.get("text"):
            table = quote(row["id"], safe="")
            folder = quote("ASKdata__" + path.replace("/", "__"), safe="")
            entries.append({
                "title": " ".join(row["text"].split()), "source": "ASKdata",
                "date": date.fromisoformat(row["updated"].split("T")[0]).isoformat(),
                "url": f"{ASK_HOST}/pxweb/sq/ASKdata/{folder}/{table}/",
            })
    return entries


def release_notice(directory):
    catalog = read_json(directory / "catalog.json")
    tag = catalog["release_tag"]
    published = datetime.strptime(tag, "data-%Y%m%d-%H%M").date()
    return [{
        "title": f"Paketa e të dhënave të popullsisë · {tag}",
        "source": "Kosova Pop Observatory", "date": published.isoformat(),
        "url": f"https://github.com/{REPO}/releases/tag/{tag}",
    }]


def safe_entry(item):
    hosts = {"WorldPop": "www.worldpop.org", "ASKdata": "askdata.rks-gov.net",
             "Kosova Pop Observatory": "github.com"}
    try:
        url = urlsplit(item["url"])
        published = date.fromisoformat(item["date"])
        return (
            url.scheme == "https" and url.hostname == hosts[item["source"]]
            and bool(item["title"].strip()) and published <= datetime.now(timezone.utc).date()
        )
    except (KeyError, TypeError, ValueError, AttributeError):
        return False


def build_news(directory):
    previous = []
    try:
        previous = json.loads(fetch(PUBLISHED_NEWS)).get("items", [])
    except (OSError, ValueError, AttributeError) as error:
        print(f"Previous headlines unavailable: {error}")

    sources = {"WorldPop": worldpop, **{f"ASKdata / {branch}": (lambda path=branch: ask_branch(path))
                                         for branch in ASK_BRANCHES}}
    fresh = release_notice(directory)
    available = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        pending = {name: pool.submit(load) for name, load in sources.items()}
        for name, future in pending.items():
            try:
                fresh.extend(future.result())
                available.append(name)
            except (OSError, ValueError, TypeError, KeyError, AttributeError, ET.ParseError) as error:
                print(f"::warning::{name}: {error}")
    unique = {item["url"]: item for item in [*previous, *fresh] if safe_entry(item)}
    ordered = sorted(unique.values(), key=lambda item: (item["date"], item["title"]), reverse=True)
    # Give each publisher room in the newspaper even when another issues many notices.
    items = [item for source in ("Kosova Pop Observatory", "WorldPop", "ASKdata")
             for item in [entry for entry in ordered if entry["source"] == source][:4]]
    write_json(directory / "gazeta-news.json", {
        "checked_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "items": sorted(items, key=lambda item: item["date"], reverse=True),
    })
    print(f"Newspaper notices: {len(items)} from {len(available)} successful source checks")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--news-only", action="store_true")
    args = parser.parse_args()
    if not args.news_only:
        build_bundle(args.directory)
    build_news(args.directory)


if __name__ == "__main__":
    main()
