"""Anchor the Northwest BlenderGIS export to the existing Akure surface."""

import math

import numpy as np
from akure_north import R, raster, read_terrain


class Northwest:
    # Keep separate BlenderGIS groups on the same named road searchable together.
    road_names = {
        "CCE Walk way": "CCE Walkway",
        "CCE walk way": "CCE Walkway",
        "Senate building Road": "Senate Building Road",
        "NORTHGATE ROAD": "Northgate Road",
    }
    landmarks = {
        "North Gate Security Post": "FUTA North Gate",
        "New Senate Building": "FUTA New Senate Building",
        "Old Senate Building": "FUTA Old Senate Building",
        "Akure Tech Hub": "Akure Tech Hub",
        "New FUTA Clinic": "New FUTA Clinic",
        "FUTA MULTIPURPOSE HALL": "FUTA Multipurpose Hall",
        "Obafemi Awolowo Auditorium(2500 Capacity)": "Obafemi Awolowo Auditorium",
        "Akindeko Hall": "Akindeko Hall",
        "Great Hall": "FUTA Great Hall",
        "School of Computing (SOC)": "FUTA School of Computing",
        "Obakekere Mosque": "Obakekere Mosque",
    }

    def __init__(self, scene, city):
        meta, self.south, self.south_grid = read_terrain(city / "akure-south/city.glb")
        other, self.north, self.north_grid = read_terrain(city / "akure-north/city.glb")
        for key in ("latitude", "longitude", "elevation"):
            assert meta[key] == other[key]
        self.lat, self.lng, self.datum = (
            meta["latitude"],
            meta["longitude"],
            meta["elevation"],
        )
        self.scale = math.cos(math.radians(self.lat))
        self.offset = (
            scene["crs x"] - R * math.radians(self.lng),
            scene["crs y"] - R * math.asinh(math.tan(math.radians(self.lat))),
        )
        self.west, _, z = self.south["min"]
        self.top = -z

    def overlap(self, x, y):
        return x * self.scale > self.west and y * self.scale < self.top

    def join(self, heights, xmin, ymin, dx, dy):
        h = np.asarray(heights)
        x = (xmin + np.arange(h.shape[1])[None, :] * dx) * self.scale
        y = (ymin + np.arange(h.shape[0])[:, None] * dy) * self.scale
        assert abs(x[0, -1] - self.north["min"][0]) < 0.01
        assert abs(y[-1, 0] + self.north["min"][2]) < 0.01
        assert abs(x[0, 120] - self.west) < 0.01 and abs(y[40, 0] - self.top) < 0.01
        # Match North's west edge, then let South own the shared corner.
        for box, grid in [(self.north, self.north_grid), (self.south, self.south_grid)]:
            left, _, z0 = box["min"]
            right, _, z1 = box["max"]
            boundary = raster(
                grid,
                (x - left) / (right - left) * (grid.shape[1] - 1),
                (y + z1) / (z1 - z0) * (grid.shape[0] - 1),
            )
            distance = np.hypot(x - np.clip(x, left, right), y - np.clip(y, -z1, -z0))
            h += (boundary - h) * np.clip(1 - distance / 90, 0, 1)
        # North already blends into South. Copy its touching vertices exactly
        # so the two rows next to the corner do not get blended twice.
        h[40:, -1] = self.north_grid[-(h.shape[0] - 40) :, 0]
        return h.tolist()
