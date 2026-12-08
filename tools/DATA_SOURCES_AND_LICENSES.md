# Data sources and licenses

- Buildings, roads, parks, water, highway geometry: OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright). Highway segments fetched through the official OSM API. No Google Maps data used or scraped.
- Pedestrian model models/ped/CesiumMan.glb: CesiumMan by Cesium, CC BY 4.0.
- Three.js r170: MIT.
- Business names/brands come from OSM tags; storefront textures are original, generated in code. Business data is not independently verified and may be out of date.
- Civic missions, organizations and volunteer opportunities are simulated and not real listings.
- Geographic accuracy is approximate; no claim of 100% accuracy is made.

## Traffic signals
10 s phases per intersection with offsets: green 7.5 s, yellow 1.5 s, all-red 1 s. Tested by tools/../test-env/sig1.py (no overlap, all-red present).
