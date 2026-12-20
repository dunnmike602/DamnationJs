# AssetGenAI — Standalone game environment generator

AssetGenAI generates, exports, and validates game environments in Node.js. The local Three.js preview displays the exported meshes. A coding agent can translate your description into settings and run the generator. No terrain application, paid service, or external AI API is required.

## Generate and view Fort Sable

Install Node.js 22.12 or later. Open a terminal in `AssetGenAI`, then run:

```powershell
npm ci
npm run generate
npm run validate
npm run dev
```

Open [http://127.0.0.1:4174/](http://127.0.0.1:4174/), or use the URL Vite prints. The preview loads files from disk. It does not generate terrain in the browser.

- Select **Overhead** to see the compound and rear gully together.
- Select **Ground level** to inspect the flat, compacted compound and the higher terrain around it.
- Select **Rear gully** to inspect the channel and banks.
- Select **Main road** to look north along the south approach.
- Use **Surface** to switch between the textured terrain, untextured shape, and each material mask. In a mask, white means full coverage and black means no coverage.
- Use the checkboxes to show or hide desert terrain, the compound and slopes, roads, rocks, or the 211 m boundary. The mask views hide roads and rocks so you can inspect the mask on its own. Drag to orbit, right-drag to pan, and scroll to zoom.

After you change a terrain setting, run `npm run generate` again and refresh the browser. After you change the output root or environment in `settings.js`, restart the preview server.

## Fort Sable variations

The three variants are in `exports/fort-sable/terrain/`. The original `terrain/SABLE_001/` is separate and is not changed. Start the regular preview server and add `?variation=SABLE_001`, `?variation=SABLE_002`, or `?variation=SABLE_003` to its URL.

The variants use one surveyed road layout and three fixed seeds. Their wash crosses the access road at X = 2.379525 m, Z = −224 m. The road follows the exported terrain through the wash. The outer routes use a grade limit without changing their horizontal positions. `data/gully_crossing.json` contains the measured terrain profiles. `data/vegetation_placement.json` describes scrub patches with a position, radius, density and shape seed. The scrub layer in the preview displays placement markers only. It does not export plant geometry.

On a fresh output root, `npm run generate:variations` runs the existing generator and verifies all three outputs before it publishes them. It refuses to overwrite an existing collection. `npm run capture:variations` saves aerial, compound ground-level and wash views from the existing preview, with their image hashes in each `preview/preview_index.json`. This command uses your installed Chrome or Edge. It checks the images and does not replace existing previews.

The variants use weathered charcoal tarmac on the main access road only. `roads/main_roads.glb` contains its own colour, cutout and normal textures. The cutout exposes the actual wash terrain. The surrounding ground uses stony albedo, normal and roughness maps. The base roads, tracks and heightmaps are unchanged.

Use `npm run refresh:variations` to update only the surface assets and their records in an existing collection. It stages all three exports, compares protected files and road mesh data against the existing exports, and captures new previews before publishing. The additional `preview/tarmac_detail.png` shows road wear at ground level.

Run `node src/refresh-variations.js --environment SABLE_001` from `AssetGenAI` to refresh only the Balanced Desert. Its surface maps include round, blended ground around the buildings and a rectangular parade ground. The main road has a worn white centre line that stops at the wash. The ground finish replaces the square medical and service aprons without moving their road connections.

The compound dirt roads and access spurs in `SABLE_001` are part of the terrain material. They have darker compacted centres, feathered shoulders and rounded ends. A painted spur joins the armoury road to a compacted gravel hardstand at the Satellite Array. Their paths remain in the export and the road mask. The preview switch for separate road meshes does not hide these painted surfaces.

## Settings and files

- [config/settings.js](config/settings.js) selects the output root and active environment. Relative paths start at `AssetGenAI`. Absolute paths also work. In JavaScript, a Windows path can use forward slashes, for example `F:/GameDevelopment/Terrain/output`.
- [config/environments/sable_001.js](config/environments/sable_001.js) is the original preset. The same seed and settings produce the same output. A saved `config/environments/sable_001.json` takes precedence. [AI_WORKFLOW.md](AI_WORKFLOW.md) explains how to revise the preset or create a separate environment from a description.
- [src/generator/](src/generator/) generates and checks terrain data independently of [preview/](preview/), which builds and displays the terrain mesh.

The default output is `AssetGenAI/terrain/SABLE_001/`. Each environment has its own `terrain`, `roads`, `base`, `rocks`, `textures`, `masks`, `data`, `preview`, and `reports` directories. Regenerating one environment replaces its generated files and leaves other environments unchanged.

- `terrain/heightmap.png` and `terrain/heightmap.bin`: The 2048 × 2048 elevation grid as 16-bit grayscale PNG and little-endian Float32 metres. The Float32 file is 16 MiB.
- `terrain/terrain.glb`: Indexed terrain mesh with separate `desert-ground`, `base-surface`, and `base-transition` nodes. It includes world-aligned UVs, normals, and vertex colours for use without textures.
- `base/base_surface.glb`, `base/base_transition.glb`, `base/base_albedo.png`, and `base/base_config.json`: Independent compound exports. Do not draw the separate meshes over the same surfaces in `terrain.glb`. The base albedo uses the local UVs in `base_surface.glb`. The transition uses the world UVs and terrain textures.
- `textures/terrain_albedo.png`, `terrain_normal.png`, `terrain_roughness.png` and `terrain_ao.png`: 2048 × 2048 terrain maps. Albedo is sRGB. The other maps are linear data. The normal map contains small surface changes only, since the mesh already provides the terrain slopes.
- `masks/sand_mask.png`, `rock_mask.png`, `dirt_mask.png` and `gully_mask.png`: 2048 × 2048 grayscale blend weights. The gully mask marks sediment; exposed rock on the banks appears in the rock mask.
- `roads/main_roads.glb`, `roads/secondary_roads.glb`, `roads/tracks.glb`, `roads/road_config.json` and `masks/road_mask.png`: Coloured road and track meshes, their world-space path settings, and a 2048 × 2048 road footprint mask. Road meshes use small vertical offsets. The main road has a graded shoulder in the terrain. The dirt tracks use sandy edge colours and follow the exported ground triangles.
- `rocks/rock_01.glb` through `rock_05.glb` and `rocks/rock_placement.json`: Reusable models plus placed instances. Placement records specify the model, world X/Y/Z, uniform scale, and rotation about +Y in radians.
- `data/terrain_config.json`, `data/environment_metadata.json`, and `data/terrain_manifest.json`: Effective settings, coordinates, and the asset inventory. Inspect the manifest for scales, dimensions, hashes, and assets that do not apply to a preset.
- `preview/terrain.json`, `preview/terrain_samples.f32`, and `preview/heightfield.f32`: Compatibility metadata, a smaller terrain grid, and the full heightfield. `preview/heightfield.f32` is identical to `terrain/heightmap.bin`. The preview renders the exported GLB and uses the grid for camera heights.
- `reports/validation_report.json`: Pass or fail status with geometry, height, road, rock, and image checks. A failed or running report cannot certify the output. If a process stops without releasing `reports/.generation.lock`, make sure its process is no longer running, then remove that lock before retrying.

## Coordinates and height

One world unit is one metre. Y points up, +X points east, and +Z points north. The 500 × 500 m terrain covers −250 to +250 m on both X and Z. Height values are actual world elevations with limits of −50 to +50 m. The terrain does not have to reach either limit.

The base floor measures 211 × 211 m, from −105.5 to +105.5 m on X and Z. Its elevation is Y = 4 m. The slopes begin outside these bounds. The preview mesh has vertices at the exact floor edges, independent of the regular heightfield grid.

Each height row runs from −250 m to +250 m in X. Rows run from −250 m to +250 m in Z. Both endpoints are included. The 16-bit PNG uses `Y = minElevation + sample × (maxElevation − minElevation) / 65535`, where the sample is an unsigned 16-bit integer. Browser image decoding can lose height precision. Load `terrain/heightmap.bin` as an `ArrayBuffer` in Three.js:

```js
const heights = new DataView(arrayBuffer);
const elevation = (column, row) => heights.getFloat32((row * 2048 + column) * 4, true);
```

The exported terrain draws about 138,000 triangles instead of the full grid's 8.38 million. `terrain.previewSegments` selects the exported mesh detail. If collision must follow the roads exactly, use the exported ground triangles or the matching preview grid for collision. A new mesh made from the full heightfield can follow finer relief between the exported vertices. Texture rows start at south (minimum Z) and increase toward north. With Three.js, use `flipY = false` and world-aligned UVs that increase with +X and +Z. One texel covers about 24 cm, so these maps describe broader surface features.

The main road matches the game drive in plan: centre X = 2.379525 m, from Z = −250 m to Z = −14.25 m, width 5.3 m. It passes through the main gate position at Z = −105 m and stops at the south edge of the parade road. The graded approach rises from 2 m to the 4 m compound floor. Four additional paths provide an eastern service road, a western dirt road, a vehicle track, and a patrol track. The generator does not export buildings, gates, or other game props.

See [examples/load-environment.js](examples/load-environment.js) for a complete Three.js import with materials, instanced rocks, and precise height data.

## Verify

Run `npm test` to check deterministic generation, terrain and compound geometry, gully shape, image and model integrity, revision scope, and output isolation. `npm run validate` rechecks the saved files against the report. Run `npm run build` and `npm run preview` to test the production preview at the URL Vite prints. The build does not include generated terrain files; generate them before starting the preview.

## Update the copy in the game

Dustline uses separate copies of the validated terrain grid, textures, road meshes, rock models, and scrub placement data. The game can run without AssetGenAI installed. The visible terrain and Rapier collision use the same grid. The camp structures and road layout are shared. Scrub is data only.

Start Dustline with `npm run dev` from the main game folder. The normal game URL always loads `SABLE_001` (Balanced Desert). The other variants are for AssetGenAI preview and export only.

After you regenerate `SABLE_001` for the main game, import it from the main game folder:

```powershell
node scripts/import-sable-terrain.mjs
```

The importer verifies the export and updates `src/environment/assets/`, the single asset folder used at startup. To use another output root, pass the path to its validated `SABLE_001` directory.
