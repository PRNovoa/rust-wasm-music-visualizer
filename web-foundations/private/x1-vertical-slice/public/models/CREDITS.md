# Model credits

Every model shipped in `public/models/` is built from the sources below by the scripts in
`tools/blender/` (`export_titania.py`, `build_forest.py`). The changes we made are listed
per file. CC BY 4.0: https://creativecommons.org/licenses/by/4.0/ — CC0: https://creativecommons.org/publicdomain/zero/1.0/

## titania-2k.glb, titania-1k.glb

- **Titania Prime** by Annabel Colom (@acc032000), CC BY 4.0 — https://sketchfab.com/3d-models/348dfb02af7e4db48b591b0927321065
- Character design: Titania Prime from *Warframe*, © Digital Extremes. Fan model, used for a non-commercial student project.
- Changes: posed in a seated levitation, pose baked into the mesh, armature removed, cloth vertices tagged (`_cloth`), rescaled, textures resized to 2048/1024 JPEG, Draco-compressed.

## forest.glb

| Node | Model | Creator | Licence | Source |
| --- | --- | --- | --- | --- |
| `HeroTree_1` | Fir tree | Georgeous | CC BY 4.0 | https://sketchfab.com/3d-models/fir-tree-0965de5def1342cd8b8b1a0fa5643e27 |
| `HeroTree_2` | Spruce tree | Georgeous | CC BY 4.0 | https://sketchfab.com/3d-models/spruce-tree-7a5db417827244d98827459bce0cc944 |
| `HeroTree_3` | Old tree | evolveduk | CC BY 4.0 | https://sketchfab.com/3d-models/old-tree-3cb4d59eb4844dc4802480e9ee53785e |
| `HeroTree_4`, `HeroTree_5` | 3 English Oak Set (Quercus Robur) | yag1z | CC BY 4.0 | https://sketchfab.com/3d-models/3-english-oak-set-quercus-robur-updated-750fac732a8c453e9dd748f1396275fa |
| `TreeProto_A` | Fir tree | evolveduk | CC BY 4.0 | https://sketchfab.com/3d-models/fir-tree-3f39aa5485e94477a36b435f7a1a8b54 |
| `TreeProto_B` | Spruce | evolveduk | CC BY 4.0 | https://sketchfab.com/3d-models/spruce-a50a5df3164246a5af97992cec33a143 |
| `TreeProto_C` | Pine Tree | evolveduk | CC BY 4.0 | https://sketchfab.com/3d-models/pine-tree-d45218a3fab349e5b1de040f29e7b6f9 |
| `Rock` | Rock Moss Set 01 (one rock) | Poly Haven | CC0 | https://polyhaven.com/a/rock_moss_set_01 |
| `FloraProto_C` (fern) | Fern 02 | Poly Haven | CC0 | https://polyhaven.com/a/fern_02 |
| `Ground` (texture) | Forest Ground 04 | Poly Haven | CC0 | https://polyhaven.com/a/forest_ground_04 |

- Changes: trees rescaled and re-based, the oak set split into separate trees, leaf materials alpha-tested, textures resized to 1024 WebP, Draco-compressed.
- Made in Blender for this project: the terrain mesh, the glowing mushrooms and bulb plants (`FloraProto_A`, `FloraProto_B`), the spores on the fern, the `flora_glow` material, and the generated trunk silhouettes on `FarCard`.

## public/draco/

Draco decoder from three.js (`examples/jsm/libs/draco/gltf/`), Apache License 2.0, © Google.
