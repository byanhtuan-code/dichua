# Model scripts

One Python file per family in `assets/`, all built on the kit in `instar/`:

| Module | What it gives you |
|--------|-------------------|
| `geom.py`  | `Part`, `Model`, lofts, tubes, balls, spikes, sheets, hair, noise |
| `mats.py`  | material expressions and factories (`chitin`, `soft`, `eye`, `wing`, `earth`, `bark`, `leaf`, `stone`, ...) |
| `bug.py`   | legs with IK, antennae, mandibles, eyes, fuzz, carried goods, the `Walker` clip set |
| `props.py` | twigs, soil mounds, pellets, leaves and grass, pennants, snail shells, acorn caps |
| `rig.py`   | `Pose` (turn, yaw, pitch, roll, shift, foot IK), `gait`, `key`, `wave`, `bump` |
| `bake.py`, `export.py`, `scene.py`, `preview.py` | plumbing |

    sh tools/blender/run.sh --view name     # look at build/view/name.jpg and name_clips.jpg
    sh tools/blender/run.sh name            # bake and export
    sh tools/blender/run.sh --list

A contact sheet shows: game camera, front three-quarter, side / top, rear, macro.
