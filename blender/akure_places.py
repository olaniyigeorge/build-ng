"""Build a small search index from named OSM features (Overpass out center)."""

import json
import sys
from pathlib import Path

city = Path(__file__).resolve().parents[1] / "world/south-west/ondo/akure"
data = json.loads(Path(sys.argv[1]).read_text())
if data.get("remark") or not data.get("elements"):
    raise ValueError("Incomplete place extract")
categories = (
    "amenity",
    "place",
    "shop",
    "tourism",
    "leisure",
    "office",
    "public_transport",
    "aeroway",
)
places = []
for item in data["elements"]:
    t = item["tags"]
    point = item.get("center", item)
    name = " ".join(t["name"].split())
    kind = next(t[k] for k in categories if t.get(k))
    if not name or name.lower() in ("yes", "no", "unknown", "unnamed"):
        continue
    places.append(
        dict(
            name=name,
            kind=kind.replace("_", " "),
            lat=point["lat"],
            lng=point["lon"],
            osm=f"{item['type']}/{item['id']}",
        )
    )
places.sort(key=lambda p: (p["name"].casefold(), p["osm"]))
with (city / "places.json").open("w") as out:
    json.dump(
        dict(source=data["osm3s"], places=places), out, ensure_ascii=False, indent=2
    )
    out.write("\n")
