---
name: hypha-model
description: Build 3D interfaces, scenes and models as <h-model> HTML on the Hypha Model engine layer (no Blender, no binary assets) — bake, LODs, physics/ECS/input/UI — and look at the rendered screenshot. Use when someone asks for a 3D interface, 3D dashboard, viewer, 3D model, prop, character part, procedural asset or an interactive 3D scene.
---

# Hypha Model

A model in this workspace is **source text**, not a binary asset.

- `models/<name>.html` — what you write
- `shots/<name>.png` — what the engine rendered
- `node tools/bake.mjs models/<name>.html` — the only command you need

`bake` prints a JSON report and writes `shots/<name>.png`. When the bake fails it prints the error
and exits non-zero. After a successful bake, **look at the screenshot** — that is the model.

## Format

```html
<h-model name="crate">
  <h-box size="1 0.8 1" color="#a8783f"></h-box>
  <h-box size="1.08 0.08 1.08" y="0.42" color="#8a5f2e"></h-box>
  <h-instances count="4 1 1" step="0.45 0 0">
    <h-box size="0.12 0.8 0.12" color="#7a5a35"></h-box>
  </h-instances>
</h-model>
```

| tag | attributes | what |
|---|---|---|
| `h-box` | `size="w h d"` | box |
| `h-sphere` | `radius` | sphere |
| `h-cylinder` | `radius`, `height` | cylinder, axis Y |
| `h-cone` | `radius`, `height` | cone, axis Y |
| `h-torus` | `radius`, `tube` | ring |
| `h-extrude` | `points="x z x z …"`, `depth` | simple polygon in XZ, extruded along Y |
| `h-revolve` | `profile="r y r y …"`, `seg` | profile revolved around Y (lathe) |
| `h-instances` | `count="nx ny nz"`, `step="x y z"` | repeat children on a grid |
| `h-subtract` / `h-union` / `h-intersect` | children: first = base, rest = operands | CSG boolean (manifold-3d). Result gets the container's `color`, normals recomputed |

Any element: `x y z` translate · `rx ry rz` rotate in degrees · `sx sy sz` / `scale` ·
`color="#rrggbb"` (or `"r g b"`). Children inherit the transform. Close your tags —
`<h-box …></h-box>` or `<h-box …/>` both work.

Y is up. Put the bottom at y = 0. About 1 unit is a hand-held prop.

## Rig & animation (optional)

```html
<h-rig>
  <h-bone name="root" y="0.8">
    <h-bone name="armR" x="0.42" y="0.2">
      <h-bone name="foreR" y="-0.35"></h-bone>
    </h-bone>
  </h-bone>
</h-rig>
<h-anim name="wave" len="1" loop>
  <h-track bone="armR" axis="z" keys="0:0 0.25:-45 0.5:0 0.75:20 1:0"/>
</h-anim>
```

- `<h-bone name ...>` nested; same transform attrs as geometry (x y z / rx ry rz).
- Skinning weights are **automatic** (inverse distance to the bone's segment, top 4, normalised).
- `<h-anim name len loop>` with `<h-track bone axis keys="t:deg …">` (linear keys, one axis per track).
- Exported to GLB as a glTF skin + animation clips; the three demo plays it with AnimationMixer.
- The baked workbench (own WebGPU) has no skinning and shows the rest pose.
- Sample: `app/models/wave.html`.

## Loop

1. write `models/<name>.html`
2. `node tools/bake.mjs models/<name>.html`
3. look at `shots/<name>.png`
4. change something, bake again

The report (triangles, LOD chain, AABB, bake ms) is the objective feedback; the screenshot is the
visual one. A run that only reads the report is flying blind — look at the image.

## Examples

`app/models/chest.html` (28 parts, the biggest), `tree.html`, `vase.html` (revolve),
`star.html` (extrude), `sword.html`, `crate.html`, `fence.html` (instances), `pipe.html` (CSG subtract). Copy shapes from them.

## Tips

- Build big shapes from `h-box`; repeat with `h-instances`.
- Rounded things: `h-sphere` / `h-revolve`. Flat silhouettes: `h-extrude`.
- Colors are flat per part; light comes from the upper right, so a darker bottom reads well.
- If the bake errors out, read the message — it says which attribute or tag broke.
- Anything unusual (huge AABB, NaN) shows up in the report; check the AABB against what you meant.
- `--iters` style harnesses don't exist here: bake, look, decide yourself.