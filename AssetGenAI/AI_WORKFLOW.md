# AssetGenAI instructions for a coding agent

The coding agent interprets the user's English description. AssetGenAI executes structured settings locally. There is no language model, API connection, or automatic prompt interpreter inside the generator.

1. Identify the environment in `config/settings.js` or use the ID named by the user. Read its settings. A saved `config/environments/<id in lowercase>.json` takes precedence over the built-in JavaScript preset. `data/terrain_config.json` records the settings of the last successful export.
2. Create a JSON patch with the settings the user asked to change. Omit settings that must stay the same. Use a new environment ID when the user requests a separate location. Do not select or change the output root unless the user asks.
3. Run `node src/revise.js path/to/patch.json` in `AssetGenAI`. Review the dry-run list of changed fields. Use `--environment NAME_001` to select a different source. Use `--new NAME_002` when deriving a separate environment. Neither option changes `config/settings.js`.
4. Run the same command with `--apply`. The generator validates the files and saves the revised JSON preset after it verifies the output. If generation fails, correct the settings and retry. A failed report does not mean the asset set is complete.
5. Run `npm run validate` for the active environment, or `node src/audit.js --environment NAME_002` for another environment. Inspect `reports/validation_report.json`, `data/terrain_manifest.json`, and the local preview. Report only checks that passed. Keep the game separate unless the user asks you to import the assets.

## Example

Request: “Make the western dunes taller, add more exposed rock, and deepen the rear gully. Keep the base layout and road positions.”

For the original SABLE_001 settings, the patch can contain:

```json
{
  "terrain": {
    "duneZones": [
      { "centerX": -185, "centerZ": 45, "radiusX": 75, "radiusZ": 185, "heightFactor": 1.65 }
    ],
    "rockIntensity": 13
  },
  "gully": { "depth": 17 }
}
```

Each dune zone is an ellipse in world XZ. The effect fades to zero at its edge. Its factor affects dune height only. The generator always protects the compound floor. Ground-dependent assets can get new elevations or placements when ground shape changes. Road centre lines, widths, junctions and the compound layout do not change unless their settings change.

Nested objects are merged. Arrays such as `roads` and `terrain.duneZones` are replaced as a unit. When editing an array, retain its unrelated entries. `null` removes an optional section (`mainRoad`, `roads`, `rocks`, or `terrain.duneZones`). Settings unknown to the selected preset are rejected, except for these optional sections. Never modify generated files to make a revision. Edit input settings and regenerate.
