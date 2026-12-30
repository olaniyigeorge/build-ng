# Akure South

Open **Explore Akure South in 3D** in the studio or visit `/?place=akure-south`.
The standalone city view loads the model on demand. It overlaps the small
Akure editor samples, so it is kept separate from editable neighbourhoods.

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
the city view displays setup instructions, and the model test skips.
