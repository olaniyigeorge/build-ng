"""Build a static, metre-scale GLB from the Akure BlenderGIS exports."""

import json
import math
import random
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

scene = bpy.context.scene
root = Path(__file__).resolve().parent
name = Path(bpy.data.filepath).stem
if "--" in sys.argv:
    name = sys.argv[sys.argv.index("--") + 1]
southern = name in {"akure_southwest", "akure_oda"}
if not southern:
    assert scene["SRID"] == "EPSG:3857" and scene["scale"] == 1
if not southern and name not in {"akure_north", "akure_south", "akure_northwest"}:
    raise ValueError("Unknown Akure Blender source")
out = root.parent / "world/south-west/ondo/akure" / name.replace("_", "-")
out.mkdir(parents=True, exist_ok=True)
rng = random.Random(42)
osm = None
northwest = name == "akure_northwest"
offset_x = offset_y = 0
sys.dont_write_bytecode = True
sys.path.insert(0, str(root))
if southern:
    from akure_southern import Southern

    osm = Southern(out.parent, name, root / "source")
elif name == "akure_north":
    from akure_north import North

    osm = North(scene, root, root / "source" / "akure-north")
if osm:
    latitude, longitude = osm.lat, osm.lng
    xmin, ymin, xmax, ymax = osm.bounds
    scale, datum = 1, osm.datum
    cols, rows, heights = osm.cols, osm.rows, osm.heights
    nx, ny = cols - 1, rows - 1
    dx, dy = (xmax - xmin) / nx, (ymax - ymin) / ny
else:
    latitude, longitude = scene["latitude"], scene["longitude"]
    scale = math.cos(math.radians(scene["latitude"]))
    ground = scene.objects["EXPORT_GOOGLE_SAT_WM"].data
    xmin, ymin, _ = np.min([v.co[:] for v in ground.vertices], axis=0)
    xmax, ymax, _ = np.max([v.co[:] for v in ground.vertices], axis=0)
    image = bpy.data.images["srtm_bgis.tif.001"]
    if northwest:
        from akure_northwest import Northwest

        nw = Northwest(scene, out.parent)
        offset_x, offset_y = nw.offset
        xmin, xmax = xmin + offset_x, xmax + offset_x
        ymin, ymax = ymin + offset_y, ymax + offset_y
        latitude, longitude = nw.lat, nw.lng
        scale = nw.scale
    image.filepath = str(
        root / ("akure_northwest_srtm.tif" if northwest else "srtm_bgis.tif")
    )
    image.reload()
    cols, rows = image.size
    assert cols and rows
    grid = np.array(image.pixels[:]).reshape(rows, cols, 4)[:, :, 0]
    uv = ground.uv_layers["demUVmap.001"].data
    u, v = uv[0].uv
    du, dv = uv[2].uv.x - u, uv[2].uv.y - v

    # Use one SRTM displacement. Recompute bases instead of using doubled Z values.
    def sample(x, y):
        i = min(
            cols - 1.00001, max(0, (u + du * (x - xmin) / (xmax - xmin)) * cols - 0.5)
        )
        j = min(
            rows - 1.00001, max(0, (v + dv * (y - ymin) / (ymax - ymin)) * rows - 0.5)
        )
        a, b = int(i), int(j)
        p, q = i - a, j - b
        return (grid[b, a] * (1 - p) + grid[b, a + 1] * p) * (1 - q) + (
            grid[b + 1, a] * (1 - p) + grid[b + 1, a + 1] * p
        ) * q

    datum = nw.datum if northwest else round(sample(0, 0))
    # Match the terrain's triangle diagonals for roads and foundations.
    if northwest:
        assert (cols, rows) == (436, 275) and grid.min() > 200 and grid.max() < 600
        # 40 cells per BlenderGIS map tile matches both shared boundaries.
        nx, ny = 440, 280
    else:
        nx, ny = cols - 1, rows - 1
    dx, dy = (xmax - xmin) / nx, (ymax - ymin) / ny
    heights = [
        [sample(xmin + i * dx, ymin + j * dy) - datum for i in range(nx + 1)]
        for j in range(ny + 1)
    ]
    cols, rows = nx + 1, ny + 1
    if northwest:
        heights = nw.join(heights, xmin, ymin, dx, dy)


def overlap(x, y):
    if northwest:
        return nw.overlap(x, y)
    return osm is not None and osm.overlap(x, y)


def level(x, y):
    i, j = (
        min(nx - 1e-7, max(0, (x - xmin) / dx)),
        min(ny - 1e-7, max(0, (y - ymin) / dy)),
    )
    a, b = int(i), int(j)
    p, q = i - a, j - b
    lo, hi = heights[b], heights[b + 1]
    if p + q <= 1:
        return lo[a] * (1 - p - q) + lo[a + 1] * p + hi[a] * q
    return hi[a + 1] * (p + q - 1) + lo[a + 1] * (1 - q) + hi[a] * (1 - p)


# Indexed primitives with linear vertex colours keep the city to four draw calls.
doc = dict(
    asset=dict(version="2.0"),
    scene=0,
    scenes=[dict(nodes=[])],
    nodes=[],
    meshes=[],
    bufferViews=[],
    accessors=[],
    materials=[
        dict(
            doubleSided=True,
            pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=1),
        )
    ],
)
blob = bytearray()


def accessor(data, dtype, kind, code, **extra):
    arr = np.asarray(data, dtype=dtype)
    doc["bufferViews"].append(
        dict(buffer=0, byteOffset=len(blob), byteLength=arr.nbytes)
    )
    blob.extend(arr.tobytes())
    blob.extend(b"\0" * (-len(blob) % 4))
    if kind == "VEC3":
        extra.update(min=arr.min(axis=0).tolist(), max=arr.max(axis=0).tolist())
    doc["accessors"].append(
        dict(
            bufferView=len(doc["bufferViews"]) - 1,
            componentType=code,
            count=arr.size if kind == "SCALAR" else len(arr),
            type=kind,
            **extra,
        )
    )
    return len(doc["accessors"]) - 1


pos, colors, faces = [], [], []


def vertex(x, y, z, color):
    pos.append((x * scale, z, -y * scale))
    colors.append(color)
    return len(pos) - 1


def finish(name):
    print(name, len(pos), len(faces))
    assert len(faces) and np.isfinite(pos).all()
    attrs = dict(
        POSITION=accessor(pos, "<f4", "VEC3", 5126),
        COLOR_0=accessor(colors, "u1", "VEC4", 5121, normalized=True),
    )
    primitive = dict(
        attributes=attrs, indices=accessor(faces, "<u4", "SCALAR", 5125), material=0
    )
    idx = len(doc["nodes"])
    doc["scenes"][0]["nodes"].append(idx)
    doc["nodes"].append(dict(name=name, mesh=idx))
    doc["meshes"].append(dict(primitives=[primitive]))
    pos.clear()
    colors.clear()
    faces.clear()


def rgb(hexcode):
    return tuple(round((n / 255) ** 2.2 * 255) for n in bytes.fromhex(hexcode)) + (255,)


for j, row in enumerate(heights):
    for i, h in enumerate(row):
        tint = max(0, min(1, (h + 22) / 70))
        k = vertex(
            xmin + i * dx,
            ymin + j * dy,
            h,
            (
                round(111 - 70 * tint),
                round(130 - 53 * tint),
                round(64 - 33 * tint),
                255,
            ),
        )
        if overlap(xmin + (i - 0.5) * dx, ymin + (j - 0.5) * dy):
            continue
        if i and j:
            faces.extend([(k - cols - 1, k - cols, k - 1), (k - cols, k, k - 1)])
finish("Terrain")


def tags(obj, vert):
    return [obj.vertex_groups[g.group].name for g in vert.groups]


def point(v):
    return v.co.x + offset_x, v.co.y + offset_y


def edges(source):
    if osm:
        yield from osm.edges(source.split(":")[1].split(".")[0])
        return
    obj = scene.objects[source]
    verts = obj.data.vertices
    for edge in obj.data.edges:
        a, b = (verts[k] for k in edge.vertices)
        shared = set(tags(obj, a)) & set(tags(obj, b))
        names = [tag[5:] for tag in sorted(shared) if tag.startswith("Name:")]
        if northwest:
            names = sorted({nw.road_names.get(n, n) for n in names})
        kind = next(
            (t.split("=")[1] for t in tags(obj, a) if t.startswith("Tag:highway=")), ""
        )
        yield point(a), point(b), kind, names


streets = {}
highway = "Ways:highway" if northwest else "Ways:highway.001"
for source, name in [("Ways:waterway", "Waterways"), (highway, "Roads")]:
    for (x, y), (ex, ey), kind, names in edges(source):
        if (
            max(x, ex) < xmin
            or min(x, ex) > xmax
            or max(y, ey) < ymin
            or min(y, ey) > ymax
        ):
            continue
        major = kind.startswith(("primary", "secondary", "tertiary"))
        width = 9 if major else 2 if kind in ("footway", "path") else 5
        color = rgb(
            "357e95" if name == "Waterways" else "51565a" if major else "827970"
        )
        length = math.hypot(ex - x, ey - y)
        if length < 0.01:
            continue
        ux, uy = (ex - x) / length, (ey - y) / length
        steps = math.ceil(length / 6)
        prev = None
        ends = []
        for i in range(steps + 1):
            dist = (length + width * 0.5) * i / steps - width * 0.25
            cx, cy = x + dist * ux, y + dist * uy
            if not (xmin <= cx <= xmax and ymin <= cy <= ymax) or overlap(cx, cy):
                prev = None
                continue
            if name == "Roads":
                # Retain the exact shared nodes at junctions, without the
                # visual overlap used to join the road ribbons.
                px, py = (x, y) if i == 0 else (ex, ey) if i == steps else (cx, cy)
                if (
                    xmin <= px <= xmax
                    and ymin <= py <= ymax
                    and not (northwest and nw.overlap(px, py))
                ):
                    ends.append([round(px * scale, 1), round(-py * scale, 1)])
            for side in (-width / 2, width / 2):
                px, py = cx - uy * side, cy + ux * side
                k = vertex(
                    px,
                    py,
                    level(px, py)
                    + (0.14 if name == "Waterways" else 0.4 if major else 0.29),
                    color,
                )
            if prev is not None:
                faces.extend([(prev - 1, k - 1, prev), (prev, k - 1, k)])
            prev = k
        if len(ends) > 1 and ends[0] != ends[-1]:
            for road in names:
                streets.setdefault(road, []).append(ends[0] + ends[-1])
    if name == "Waterways" and not faces:
        pos.clear()
        colors.clear()
    else:
        finish(name)

with (out / "streets.json").open("w") as f:
    json.dump(streets, f, sort_keys=True, separators=(",", ":"))
    f.write("\n")

walls = list(map(rgb, "e2c7a2 d9c8b5 eadbc2 c6b095 cfaa85".split()))
roofs = list(
    map(rgb, "994b38 b55f45 864839 874739 758083 6c7478 a69b88 625f5b".split())
)


def buildings():
    if osm:
        yield from osm.buildings()
        return
    obj = scene.objects["Areas:building" if northwest else "Areas:building.001"]
    verts = obj.data.vertices
    for poly in obj.data.polygons:
        if poly.normal.z < 0.999 or poly.area < 0.1:
            continue
        ids = list(poly.vertices)
        n = len(ids)
        xy = [point(verts[k]) for k in ids]
        x, y, _ = poly.center
        x += offset_x
        y += offset_y
        if overlap(x, y) or not (xmin <= x <= xmax and ymin <= y <= ymax):
            continue
        # BlenderGIS writes the base ring immediately before the roof ring.
        base = [verts[k].co for k in range(min(ids) - n, min(ids))]
        height = poly.center.z - max(p.z for p in base)
        names = [t[5:] for t in tags(obj, verts[ids[0]]) if t.startswith("Name:")]
        yield xy, (x, y), poly.area, height, names


count = 0
landmarks = {}
for xy, (x, y), area, height, names in buildings():
    n = len(xy)
    if not 1 <= height <= 150:
        height = 6
    levels = [level(*p) for p in xy]
    top = max(levels) + height
    wall, roof = rng.choice(walls), rng.choice(roofs)
    start = len(pos)
    for (px, py), h in zip(xy, levels):
        vertex(px, py, min(levels) - 1, wall)
        vertex(px, py, top, wall)
    cap = len(pos)
    for px, py in xy:
        vertex(px, py, top, roof)
    for i in range(n):
        a, b = start + 2 * i, start + 2 * ((i + 1) % n)
        faces.extend([(a, b, a + 1), (a + 1, b, b + 1)])
    if (
        n == 4
        and area < 650
        and all(
            (xy[i][0] - x) * (xy[(i + 1) % n][1] - y)
            > (xy[i][1] - y) * (xy[(i + 1) % n][0] - x)
            for i in range(n)
        )
    ):
        peak = vertex(x, y, top + min(2.5, math.sqrt(area) * 0.16), roof)
        faces.extend((cap + i, cap + (i + 1) % n, peak) for i in range(n))
    else:
        for tri in tessellate_polygon([[Vector(p) for p in xy]]):
            faces.append(tuple(cap + k for k in tri))
    count += 1
    for tag in names:
        if northwest and tag in nw.landmarks:
            landmarks[nw.landmarks[tag]] = [
                round(x * scale),
                round(top),
                round(-y * scale),
            ]
        elif tag in (
            "Akure Central Mosque",
            "Adegbemile Cultural Centre",
            "Akure Sports Stadium",
            "NURTW Secretariat",
            "Ebenezer Hotel",
        ):
            landmarks[tag] = [round(x * scale), round(top), round(-y * scale)]
finish("Buildings")
meta = dict(
    buildings=count,
    landmarks=landmarks,
    latitude=latitude,
    longitude=longitude,
    elevation=datum,
    width=round((xmax - xmin) * scale),
    depth=round((ymax - ymin) * scale),
)
doc["scenes"][0]["extras"] = meta
doc["buffers"] = [dict(byteLength=len(blob))]
header = json.dumps(doc, separators=(",", ":")).encode()
header += b" " * (-len(header) % 4)
with (out / "city.glb").open("wb") as f:
    f.write(
        struct.pack(
            "<4sIIII", b"glTF", 2, 28 + len(header) + len(blob), len(header), 0x4E4F534A
        )
    )
    f.write(header)
    f.write(struct.pack("<II", len(blob), 0x004E4942))
    f.write(blob)
print(meta)
