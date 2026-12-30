# Akure South

Open the homepage or visit `/?place=akure-south&view=5th+Street`. The city
and nearby editable places share one geographic origin and camera. The viewer
masks city surfaces under editable places to avoid duplicate buildings.

To rebuild with Blender 5.3, run from the project root with Blender on PATH:

```sh
blender -b --factory-startup --disable-autoexec blender/akure_south.blend --python-exit-code 1 -P blender/build_akure.py
```

Keep the original BlenderGIS file locally in this directory. It includes packed
Google imagery and is ignored by Git. The converter uses only the mesh data,
georeferencing and the recovered SRTM height raster. It uses the larger
building and highway imports to avoid duplicating the smaller overlapping
imports. It samples one DEM because the source applies two displacements.
The GLB uses local metres, +X east, +Y up and +Z south. Scene extras record
the BlenderGIS origin and reference elevation. The mesh is a visual estimate.
Road surfaces, colours and roof profiles are generated. Landmark names are
navigation points, with no custom architectural modelling.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
under ODbL. Terrain from SRTM via BlenderGIS. The GLB has no satellite texture.

Git ignores all `.glb` files. On a fresh checkout, copy the generated model to
`world/south-west/ondo/akure/akure-south/city.glb` or regenerate it from the
local Blender file before building. Without the model the studio still builds,
city links fall back to a sample scene, and the model test skips.

The generator also writes `streets.json` beside the GLB. Commit the JSON when
updating city data. Each name maps to segments [x1, z1, x2, z2] in model metres.
Names come from BlenderGIS vertex groups common to both ends of a highway edge.
Signs show mapped names and shared nodes, not surveyed sign locations. The
distance readout measures straight-line ground distance from the camera target.
