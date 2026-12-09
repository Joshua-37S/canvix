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

The [Rust bridge](crates/canvix-canva-bridge/) parses clipboard content into
the same public scene types a GPUI client can import. The Canvix projection
returns the native v1 clipboard envelope, up to eight pages and a coverage
report. The editor inserts the first page's objects onto the open canvas
and appends any remaining imported pages. The existing Canvix clipboard,
plain text and OS image handlers remain available.

### Supported Input

- HTML flow text, inline styles and fixed or absolute boxes. The bridge maps
  basic font styles, explicit line breaks, fills, borders, rounded corners,
  lists, rectangular tables and nested 2D transforms. It reports flex/grid
  approximation, effects and unrepresentable shear or reflection.
- Inline SVG rectangles, circles, ellipses, lines, marker directions,
  polygons, polylines and text. SVG viewport transforms are applied before
  projecting elements. Arbitrary SVG paths, masks, filters and unsupported
  viewBox alignment appear in the coverage report.
- JSON with `pages` or `slides`, or a page containing
  `elements`, `layers`, `objects` or `nodes`. Optional
  `capture`, `document`, `design`, `payload` or `clipboard`
  wrappers are recognised. Text styles can use inclusive start and
  exclusive end UTF-16 offsets. A range cutting a surrogate pair is
  rejected while preserving the source text.
- Embedded PNG, JPEG, GIF and WebP data URLs and same-origin
  `/api/media/<id>` references. Larger embedded images use the existing
  uploads library. External and unresolved images become frames. The
  content hash stays as source metadata where available.

The bridge treats input as data. It does not run scripts, execute styles,
render a browser page or fetch arbitrary resources. It bounds inputs to
512 KiB, 4,000 parsed nodes, 32 levels of nesting, eight pages and 200
objects. Unsupported objects are reported. Opting into raster fallback
reports that an explicit image is required. The service does not
automatically render untrusted HTML.

### Runtime and Live Clipboard Checklist

The Pro uses the native arm64 executable behind
`POST /api/import/canva-paste`. Its Homebrew compiler has no installed
browser WebAssembly standard library or bindings tool. Builds copy the
native executable alongside the standalone Next server. The pure Rust
library does not depend on the server or runtime.

In the private Pro deployment, the route uses the editor's normal
access policy. Each request names an existing design. An account-owned
design requires its owner's verified session, and a legacy or guest
design is editable with its link inside the private tailnet. Browser
requests also pass the same-origin check. The route limits the
request stream to 3 MiB, invokes at most two helpers at once, and uses
stdin, a five-second kill timeout and a 3 MiB output limit. A local
`/api/media/<id>` reference must match a finalized upload owned by
the signed-in account or the calling browser's anonymous token.
Other images become empty editable frames. External CDN URLs, including
their signed query strings, never become image sources in the saved design.

For calibration, run the development app and add
`?canvixPasteDiagnostics=1` to the editor URL. You can also start the
dev app with `NEXT_PUBLIC_CANVIX_PASTE_DIAGNOSTICS=1`. Each browser
console entry contains only `mime`, `byteLength` and `sha256`.
The diagnostic samples up to 16 text and eight file representations,
each up to 3 MiB, and is disabled in production.

When testing a real Canva tab, copy a synthetic canvas containing one
editable heading, a shape and a picture. Confirm which of the following
survive the browser clipboard event, without recording workspace IDs,
asset credentials or real design content:

1. `text/html`, `text/plain`, `application/x-canva`,
   `application/x-canva+json`, `x/html` and any raster fallback.
2. Whether the HTML has a CF_HTML header, fragment markers, a
   `data-canva` or `data-canva-clipboard` attribute, a recognised
   comment prefix, or a typed payload inside a script element.
3. Whether the payload is ordinary JSON, padded or URL-safe base64 JSON,
   an opaque binary envelope, or only a bitmap. For an opaque envelope,
   the bridge attempts the visible HTML and reports unsupported metadata.
4. Whether positions and fonts are present inline, or only available
   through class names, external CSS or private media bindings.

The synthetic fixtures exercise these candidate carriers. The exact
clipboard formats emitted by a live Canva tab remain unverified.

### Design Notes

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
