# BuildNG World Directory

This directory holds all community-contributed Nigerian places and development proposals.

## Hierarchy Convention

```text
world/
└── <geopolitical-zone>/        # north-central | north-east | north-west | south-east | south-south | south-west
    └── <state>/                # e.g., ondo, lagos, fct, kano, rivers, enugu
        └── <city>/             # e.g., akure, ikeja, abuja
            └── <street>/       # e.g., oyemekun-road-corridor
                ├── place.json
                ├── base/
                └── proposals/
                    └── <proposal-slug>/
```

See [docs/CONTRIBUTING.md](../docs/CONTRIBUTING.md) for manifest examples, accuracy standards, and asset budgets.

For mapped areas outside Nigeria use `world/global/<country>/<city>/<area>/`. See [the connected world guide](../docs/SCENES.md) for shared boundaries, refreshes, attribution and separate proposal geometry.
