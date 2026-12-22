# Tokyo scene assets

The street was modelled for NeoTab with Blender scripts. Its surfaces and some of its props are derived from [Poly Haven](https://polyhaven.com/) assets, which are released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain, no attribution required). All shops, brands and posters are invented.

| File | Contents |
|---|---|
| `street.bin.gz`, `street.json` | The street (40 bytes per vertex: position, normal, sway, uv, material, colour, stored light), a grid of the light in the air, and the position of every sign |
| `light.webp`, `light2.webp` | Light maps for walls and ground, path traced in Blender Cycles: the signs, then flickering signs, open sky and train light. Logarithmic scale |
| `surfaces_a.webp`, `surfaces_b.webp`, `relief.webp` | Surface colours, then normals and roughness, one square per material. From White Plaster 02, Concrete Wall 006 and 008, Long White Tiles, Rectangular Facade Tiles, Square Tiled Wall, Dark Brick Wall, Dark Wooden Planks, Japanese Cedar Planks, Worn Corrugated Iron, Painted Metal Shutter, Rusty Painted Metal, Asphalt 02, Concrete Pavement and Interior Tiles |
| (props in the files above) | Exterior Aircon Unit, Plastic Crate 01 to 03, Trashbag, Cardboard Box 01, Metal Stool 01, Wooden Stool 01, Bar Chair Round 01, Metal Trash Can, Small LPG Tank, Potted Plant 02, Concrete Cat Statue, Utility Box 01, Power Box 01, Modular Electricity Poles and Security Camera 01, simplified |
| `signs.webp` | Signs, posters, lanterns and vending machines, drawn for NeoTab. Alpha is how much each part glows |
| `noise.png` | Generated for NeoTab |

The lettering is drawn with fonts under the [SIL Open Font License](https://openfontlicense.org/): Dela Gothic One, RocknRoll One, Reggae One, DotGothic16, Potta One, Yuji Boku, Zen Antique, Yusei Magic and M PLUS Rounded 1c. The fonts themselves are not included.
