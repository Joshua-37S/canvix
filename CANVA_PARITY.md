# Canva Paste and Canvix Document Parity

## Clipboard Formats

Canvix copies selected elements as `application/x-canvix` and a JSON
fallback in plain text. Its envelope is `{ app: "canvix", v: 1, elements }`.
The editor also accepts ordinary text and image files. The Canvix design
row stores an ordered `PageData[]` with native elements rendered through
Konva. See [clipboard serialization](src/lib/clipboard/system-clipboard.ts)
and [document types](src/lib/types.ts).

The local PPTX-to-Canva paste contract produces a capture envelope, a
coverage report, an `x/html` paste payload, indexed chunks of up to eight
pages and separate media files. Its native paste readiness depends on
known fonts, supported geometry and bound media IDs. An arbitrary HTML
fragment or a Canvix clipboard envelope does not fulfil that contract.
This comparison used the format instructions alone. The work included
no private designs, payload samples, media or live Canva session.

## Field Mapping

| Source content | Canvix document | Conversion work |
| --- | --- | --- |
| Page size, order, background and notes | Design width/height, page overrides, ordered pages, background and notes | Normalise the coordinate system and unit scale. Hidden-page state needs an explicit extension. |
| Text, run styles, alignment and colour | `TextElement`, `TextSpan[]` and flat style fields | Preserve UTF-16 offsets, line breaks and paragraph semantics. Map font faces and weights. Verify wrap, leading, bullets and insets after rendering. |
| Bounds, rotation, stacking, rectangles, lines | Base geometry, array order, shape and line elements | Resolve nested transforms, origin and clipping before producing native objects. Map endpoints, radii and arrow markers per renderer. |
| Raster pictures and frame crops | Image/frame elements, asset references, natural dimensions and masks | Convert Canva media bindings to uploaded bytes or resolvable URLs. Hash and bind assets per destination. Map crop, mask and offset together. |
| Paths, groups, charts, tables, effects and video | Partial semantic equivalents with renderer-specific fields | Use explicit adapters per supported feature. Keep unresolved items in a coverage report. A raster fallback is a separate opt-in with an editability cost. |
| Native IDs, component metadata and collaboration history | Stable Canvix IDs and local merge stamps | Maintain source-to-target mappings. Generate fresh destination IDs and preserve the native envelope on the Canva side. |

## Converter Boundary

Use a renderer-independent scene model for pages, layers, text runs,
transforms and content-hashed asset references. Parse approved source HTML
or capture JSON as data. Resolve supported inline styles and transforms
without executing scripts or loading arbitrary external resources. Convert
the canonical scene to Canvix pages or to the existing native Canva
envelope. Keep clipboard handling and media uploading outside the converter.

Start with public or synthetic fixtures for rectangles, rotated text,
mixed-style Unicode, lines and a cropped photo. Compare page order, words,
editable object types, bounds and source media hashes. Render both results to
check wrap and crops. On a future authorised Canva run, verify the saved
result after reloading each chunk. Clipboard dispatch alone cannot prove
that the destination stored editable objects.
