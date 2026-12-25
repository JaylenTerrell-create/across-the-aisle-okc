# Across the Aisle - Oklahoma City (Unity)

Real OKC streets, buildings, parks, water and rail from the same OpenStreetMap data as the web game, built at start-up.
Drive with WASD. v3: procedural PBR (normal maps, glossy glass, puddles), plus slots for real photoscanned textures, an HDRI sky and a real car model. No traffic, pedestrians or interiors yet.

## Setup (about 30 minutes, mostly downloading)
1. Install **Unity Hub** (unity.com/download), then install **Unity 6 LTS** with the **WebGL Build Support** module ticked.
2. In Unity Hub: New project -> template **Universal 3D** -> name it anything -> Create.
3. Close nothing. In your file explorer, copy this repo's `unity-okc/Assets/` folders **Scripts, Editor, Resources** into the new project's `Assets/` folder (merge, do not delete anything).
4. Click back into Unity and wait for the import bar. (A one-time compile happens.)
5. Menu bar -> **Across the Aisle -> 1 - Create scene (run once)**.
6. Press the **Play** button. Wait ~10-30 s while the city builds. Drive.

## Put it on a link
7. Menu bar -> **Across the Aisle -> 2 - Build for web (WebGL)**. It writes the `Build/WebGL` folder inside the project.
8. Upload that folder to any static host (Vercel, Netlify, itch.io "HTML5"). It needs no server settings.

## Controls
W/S gas and brake, A/D steer, Space handbrake, Shift boost, C hood camera, T weather (clear / golden hour / overcast and wet), R reset.

## If something breaks
Copy the red errors from the Console window (Window -> General -> Console) and send them back.
- Controls dead or Input errors: the scripts handle both input systems, so paste me the Console error.
- Pink materials: the project was not made from the Universal 3D template.

## Make it photoreal (drop-in slots, no code)
The city auto-uses anything you put in `Assets/Resources/Photoreal/` (Unity imports it with the right settings by itself):

| Folder | Put here | Notes |
|---|---|---|
| `asphalt/` | one texture set | files named `...diff...`, `...nor_gl...`, `...rough...` (1K or 2K) |
| `sidewalk/` | one texture set | same |
| `grass/` | one texture set | same |
| `sky/` | one `.hdr` HDRI, 2K | replaces the procedural sky, the sun and reflections follow it |
| `car/` | one car model (`.fbx`/`.obj`/prefab) | auto-scaled to 4.6 m. If it drives backwards, select Car in the scene and set Model Yaw to 180 |

Only drop the diffuse/color, `nor_gl` (OpenGL normal, NOT `nor_dx`) and `rough` maps. Skip AO, displacement and the rest, they only bloat the build.

Free CC0 sources: polyhaven.com (textures, HDRIs), ambientcg.com (textures). Names I confirmed exist on Poly Haven: `kloofendal_48d_partly_cloudy` and `overcast_soil` (HDRIs), `brushed_concrete_2` (sidewalk), `bitumen` (road-ish). For asphalt and grass, search those words in Poly Haven Textures and pick the one that looks right.
A model with pink materials: select it, Materials tab -> Extract Materials into `Photoreal/car`, then menu **Across the Aisle -> 4 - Fix pink materials**.
glTF files need the free "glTFast" package (Window -> Package Manager -> Unity Registry); FBX needs nothing.

After adding files just press Play again (or rebuild). Delete a file to go back to procedural.
