# Across the Aisle - Oklahoma City (Unity)

Real OKC streets, buildings, parks, water and rail from the same OpenStreetMap data as the web game, built at start-up.
Drive with WASD. This is a first pass: no traffic, pedestrians or interiors yet.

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
- "InvalidOperationException ... Input System": Edit -> Project Settings -> Player -> Other Settings -> Active Input Handling -> **Both**, then restart.
- Pink materials: the project was not made from the Universal 3D template.
