"""Provisional OSM/SRTM extensions adjoining the Akure BlenderGIS terrain."""

import gzip
import json
import math

import numpy as np
from akure_north import OsmWays, R, raster, read_terrain


class Southern(OsmWays):
    def __init__(self, city, name, source):
        meta, north, north_grid = read_terrain(city / "akure-north/city.glb")
        self.lat, self.lng, self.datum = (
            meta["latitude"],
            meta["longitude"],
            meta["elevation"],
        )
        self.scale = math.cos(math.radians(self.lat))
        self.mx = math.radians(self.lng) * R
        self.my = math.asinh(math.tan(math.radians(self.lat))) * R

        southwest = name == "akure_southwest"
        if southwest:
            other, above, grid = read_terrain(city / "akure-south/city.glb")
            for key in ("latitude", "longitude", "elevation"):
                assert meta[key] == other[key]
            west, south = 5.1515, 7.1785
            xmax = north["min"][0]
        else:
            above, grid = north, north_grid
            west, south = 5.222, 7.1615
            xmax = (math.radians(5.245) * R - self.mx) * self.scale
        xmin = (math.radians(west) * R - self.mx) * self.scale
        ymin = (math.asinh(math.tan(math.radians(south))) * R - self.my) * self.scale
        ymax = -above["max"][2]
        self.bounds = xmin, ymin, xmax, ymax
        self.cols = math.ceil((xmax - xmin) / 30) + 1
        self.rows = math.ceil((ymax - ymin) / 30) + 1
        x = np.linspace(xmin, xmax, self.cols)[None, :]
        y = np.linspace(ymin, ymax, self.rows)[:, None]
        lon = np.degrees((self.mx + x / self.scale) / R)
        lat = np.degrees(np.arctan(np.sinh((self.my + y / self.scale) / R)))
        with gzip.open(source / "akure-north/ak-N07E005.hgt.gz") as f:
            hgt = np.frombuffer(f.read(), ">i2").reshape(3601, 3601)
        h = raster(hgt, (lon - 5) * 3600, (8 - lat) * 3600)
        assert 0 < h.min() and h.max() < 1500
        h -= self.datum
        # Interpolate the neighbouring borders and taper over two terrain cells.
        left, right = above["min"][0], above["max"][0]
        edge = raster(
            grid, (x - left) / (right - left) * (grid.shape[1] - 1), np.zeros_like(x)
        )
        h += (edge - h) * np.clip(1 - (ymax - y) / 60, 0, 1)
        if southwest:
            bottom, top = -north["max"][2], -north["min"][2]
            east = raster(
                north_grid,
                np.zeros_like(y),
                (y - bottom) / (top - bottom) * (north_grid.shape[0] - 1),
            )
            # Fade the eastern correction to zero at the shared northern edge.
            # Both neighbours already agree at the corner.
            correction = east - h[:, -1:]
            h += correction * np.clip(1 - (xmax - x) / 60, 0, 1)
            h[-1, :] = edge[0]
        self.heights = h.tolist()
        payload = json.loads((source / "akure-southern/ways.json").read_text())
        if payload.get("remark") or not payload.get("elements"):
            raise ValueError("Incomplete southern Overpass extract")
        self.ways = sorted(payload["elements"], key=lambda w: w["id"])
