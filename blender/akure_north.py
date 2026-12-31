"""Prepare the Akure North BlenderGIS planes in the existing South GLB frame."""

import gzip
import json
import math
import struct
from itertools import pairwise

import bpy
import numpy as np

R = 6378137
# The split keeps each Overpass response small. Ways crossing a split share IDs.
BOXES = [
    "7.16629,5.20751,7.1996,5.25",
    "7.1996,5.24,7.2535,5.25",
    "7.2535,5.20751,7.34069,5.25",
    "7.16629,5.25,7.34069,5.42726",
]


def raster(grid, i, j):
    i = np.clip(i, 0, grid.shape[1] - 1.000001)
    j = np.clip(j, 0, grid.shape[0] - 1.000001)
    a, b = i.astype(int), j.astype(int)
    p, q = i - a, j - b
    return (grid[b, a] * (1 - p) + grid[b, a + 1] * p) * (1 - q) + (
        grid[b + 1, a] * (1 - p) + grid[b + 1, a + 1] * p
    ) * q


def read_terrain(path):
    """Read the regular metre grid and origin from a sibling BuildNG GLB."""
    with path.open("rb") as f:
        f.seek(12)
        length, kind = struct.unpack("<II", f.read(8))
        assert kind == 0x4E4F534A
        doc = json.loads(f.read(length))
        meta = doc["scenes"][0]["extras"]
        accessor = doc["accessors"][
            doc["meshes"][0]["primitives"][0]["attributes"]["POSITION"]
        ]
        view = doc["bufferViews"][accessor["bufferView"]]
        f.seek(8 + view.get("byteOffset", 0), 1)
        vertices = np.frombuffer(f.read(view["byteLength"]), "<f4").reshape(-1, 3)
    cols = np.count_nonzero(vertices[:, 2] == vertices[0, 2])
    grid = vertices[:, 1].reshape(-1, cols)
    return meta, accessor, grid


class OsmWays:
    def overlap(self, x, y):
        return False

    def coords(self, way):
        points = []
        for p in way["geometry"]:
            x = (math.radians(p["lon"]) * R - self.mx) * self.scale
            y = (
                math.asinh(math.tan(math.radians(p["lat"]))) * R - self.my
            ) * self.scale
            if not points or points[-1] != (x, y):
                points.append((x, y))
        return points

    def edges(self, kind):
        for way in self.ways:
            t = way["tags"]
            if not t.get(kind) or t.get("area") == "yes":
                continue
            points = self.coords(way)
            for a, b in pairwise(points):
                yield a, b, t[kind], [t["name"]] if t.get("name") else []

    def buildings(self):
        for way in self.ways:
            tags = way["tags"]
            if not tags.get("building") or tags["building"] == "no":
                continue
            xy = self.coords(way)
            if len(xy) < 4 or xy[0] != xy[-1]:
                continue
            xy.pop()
            x = sum(p[0] for p in xy) / len(xy)
            y = sum(p[1] for p in xy) / len(xy)
            xmin, ymin, xmax, ymax = self.bounds
            if self.overlap(x, y) or not (xmin <= x <= xmax and ymin <= y <= ymax):
                continue
            area = sum(a * d - b * c for (a, b), (c, d) in zip(xy, xy[1:] + xy[:1])) / 2
            if abs(area) < 0.1:
                continue
            if area < 0:
                xy.reverse()
            try:
                height = (
                    float(tags["height"].rstrip(" m"))
                    if "height" in tags
                    else 3 * float(tags.get("building:levels", 2))
                )
            except ValueError:
                height = 6
            yield xy, (x, y), abs(area), height, [tags.get("name", "")]


class North(OsmWays):
    def __init__(self, scene, root, source):
        meta, accessor, south_grid = read_terrain(
            root.parent / "world/south-west/ondo/akure/akure-south/city.glb"
        )
        cols = south_grid.shape[1]
        self.lat, self.lng, self.datum = (
            meta["latitude"],
            meta["longitude"],
            meta["elevation"],
        )
        self.scale = math.cos(math.radians(self.lat))
        self.mx = math.radians(self.lng) * R
        self.my = math.asinh(math.tan(math.radians(self.lat))) * R

        def bounds(obj):
            points = np.array(
                [(obj.matrix_world @ v.co)[:2] for v in obj.data.vertices]
            )
            points = (
                points + [scene["crs x"] - self.mx, scene["crs y"] - self.my]
            ) * self.scale
            return *points.min(axis=0), *points.max(axis=0)

        planes = sorted(
            (
                o
                for o in scene.objects
                if o.name.startswith("EXPORT_GOOGLE_SAT_WM") and o.type == "MESH"
            ),
            key=lambda o: o.dimensions.x,
        )
        xmin, ymin, xmax, ymax = bounds(planes[-1])
        # Pixel-aligned footprint. Use the same origin, metre scale and datum as South.
        self.bounds = xmin, ymin, xmax, ymax
        self.cols, self.rows = 801, 641
        x = np.linspace(xmin, xmax, self.cols)[None, :]
        y = np.linspace(ymin, ymax, self.rows)[:, None]
        longitude = np.degrees((self.mx + x / self.scale) / R)
        latitude = np.degrees(np.arctan(np.sinh((self.my + y / self.scale) / R)))
        assert 5.20751 <= longitude.min() < longitude.max() <= 5.42726
        assert 7.16629 <= latitude.min() < latitude.max() <= 7.34069
        with gzip.open(source / "ak-N07E005.hgt.gz") as f:
            hgt = np.frombuffer(f.read(), ">i2").reshape(3601, 3601)
        h = raster(hgt, (longitude - 5) * 3600, (8 - latitude) * 3600)
        # The session reused one file path for successive imports. The recovered
        # raster belongs to the middle-sized plane only. Apply it once.
        inset = planes[-2]
        left, bottom, right, top = bounds(inset)
        layer = inset.data.uv_layers["demUVmap.001"].data
        u, v = layer[0].uv
        image = bpy.data.images.load(
            str(root / "akure_north_srtm.tif"), check_existing=False
        )
        image.colorspace_settings.name = "Non-Color"
        width, height = image.size
        assert (width, height) == (436, 315)
        dem = np.array(image.pixels[:]).reshape(height, width, 4)[:, :, 0]
        i = (u + (layer[2].uv.x - u) * (x - left) / (right - left)) * width - 0.5
        j = (v + (layer[2].uv.y - v) * (y - bottom) / (top - bottom)) * height - 0.5
        weight = np.clip(
            np.minimum(np.minimum(x - left, right - x), np.minimum(y - bottom, top - y))
            / 100,
            0,
            1,
        )
        h += weight * (raster(dem, i, j) - h)
        assert h.min() > 0 and h.max() < 1500
        h -= self.datum
        # South owns the shared rectangle. Snap dimensions to its three
        # boundaries and blend the bordering 90 metres into its surface.
        west, _, z0 = accessor["min"]
        east, _, z1 = accessor["max"]
        self.east, self.bottom, self.top = east, -z1, -z0
        for axis, coord in [(x, east), (y, -z1), (y, -z0)]:
            assert np.min(abs(axis - coord)) < 0.05
        seam = raster(
            south_grid,
            (x - west) / (east - west) * (cols - 1),
            (y + z1) / (z1 - z0) * (south_grid.shape[0] - 1),
        )
        distance = np.hypot(
            np.maximum(0, x - east), np.maximum(0, np.maximum(-z1 - y, y + z0))
        )
        self.heights = (h + (seam - h) * np.clip(1 - distance / 90, 0, 1)).tolist()
        ways = {}
        for box in BOXES:
            payload = json.loads((source / f"ak-north-{box}.json").read_text())
            if payload.get("remark") or not payload.get("elements"):
                raise ValueError(f"Incomplete Overpass extract {box}")
            ways.update((w["id"], w) for w in payload["elements"])
        self.ways = [ways[k] for k in sorted(ways)]

    def overlap(self, x, y):
        return x < self.east and self.bottom < y < self.top
