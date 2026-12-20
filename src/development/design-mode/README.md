# Design Mode

Start the normal game with `npm run dev`. Enter play, then press `.` to enter Design Mode. Press `.` again to return to the same gameplay camera and controls. The editor is not included in production builds.

- Click a visible object to select its placement. Use Alt + click to select a model part. Click empty space to clear the selection.
- Select Move (`1`), Rotate (`2`), or Scale (`3`). Drag an axis or plane handle to constrain an edit. Use the centre move handle for movement in the view plane, the free-rotation ring for free rotation, or a centre scale handle for uniform scaling.
- Right-drag to orbit, middle-drag to pan, and use the wheel to zoom. Press `F` to frame the selection. Right-click a selected object and select **Copy Details** to export its current configuration. The panel retains the text if clipboard access is denied.
- Select **Import GLB…**, choose a local `.glb` with embedded textures, and click a surface to place it. You can also drag one `.glb` file from the desktop onto the viewport. Press `Esc` to cancel an unplaced import. The placed model is selected for editing. It is a visual object for the current session; the import does not add collision or copy the GLB into the project.
- Right-click the selection and choose **Delete** to remove it from the current scene. This also removes collision shapes owned by the selection. Deleting a model part does not remove a collider shared by its parent. The terrain and player vehicle cannot be deleted. Reload the game to restore authored objects.

The tool edits the live scene. Edits remain in that session after exit. They do not change source assets, terrain generator data, or level definitions. Copy the configuration to apply a permanent change to the project. Named gameplay zones, authored terrain height queries, and vehicle tuning are separate from scene transforms. A model part can also share its parent building's collider; use the complete building selection to move that collider. Parts controlled directly by gameplay animation can be reset by that animation when play resumes.

The game loop delegates to the editor only while it is active. The editor uses a separate camera and input surface. Scene producers can register asset references and collider or instance ownership through `SceneBindings.js`. Editor cleanup removes its own helpers without reparenting scene objects.
