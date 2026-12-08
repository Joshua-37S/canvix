use crate::scene::{asset, push_run};
use crate::style::colour;
use crate::{Affine, Bounds, Coverage, ImportError, Layer, LayerContent, Page, Scene, TextStyle};
use base64::{
    Engine,
    engine::general_purpose::{STANDARD, STANDARD_NO_PAD, URL_SAFE, URL_SAFE_NO_PAD},
};
use serde_json::Value;

fn field<'a>(v: &'a Value, keys: &[&str]) -> &'a Value {
    keys.iter().find_map(|k| v.get(*k)).unwrap_or(&Value::Null)
}

fn text<'a>(v: &'a Value, keys: &[&str]) -> Option<&'a str> {
    field(v, keys).as_str()
}

fn num(v: &Value, keys: &[&str], default: f64) -> f64 {
    field(v, keys)
        .as_f64()
        .filter(|n| n.is_finite() && n.abs() <= 50_000.)
        .unwrap_or(default)
}

fn style(v: &Value, mut style: TextStyle) -> TextStyle {
    if let Some(f) = text(v, &["fontFamily", "family", "font"]) {
        style.family = f.chars().take(100).collect();
    }
    style.size = num(v, &["fontSize", "size"], style.size).clamp(1., 512.);
    if let Some(fill) = text(v, &["color", "colour", "fill"]).and_then(colour) {
        style.colour = fill;
    }
    if let Some(align) =
        text(v, &["align", "textAlign"]).filter(|a| matches!(*a, "left" | "center" | "right"))
    {
        style.align = align.into();
    }
    style.bold = v["bold"]
        .as_bool()
        .or_else(|| {
            v.get("fontWeight")
                .map(|w| w.as_u64().is_some_and(|w| w >= 600) || w == "bold")
        })
        .unwrap_or(style.bold);
    style.italic = v["italic"].as_bool().unwrap_or(style.italic);
    style.underline = v["underline"].as_bool().unwrap_or(style.underline);
    style.strike = v["strike"].as_bool().unwrap_or(style.strike);
    style
}

fn geometry(v: &Value, default: Bounds) -> Bounds {
    let box_v = field(v, &["bounds", "rect", "position"]);
    Bounds {
        width: num(
            v,
            &["width", "w"],
            num(box_v, &["width", "w"], default.width),
        )
        .clamp(1., 50_000.),
        height: num(
            v,
            &["height", "h"],
            num(box_v, &["height", "h"], default.height),
        )
        .clamp(1., 50_000.),
    }
}

fn transform(v: &Value, b: Bounds) -> Option<Affine> {
    let box_v = field(v, &["bounds", "rect", "position"]);
    let x = num(v, &["x", "left"], num(box_v, &["x", "left"], 0.));
    let y = num(v, &["y", "top"], num(box_v, &["y", "top"], 0.));
    let t = field(v, &["transform", "matrix"]);
    let matrix = match t {
        Value::Null => Affine::rotation(num(v, &["rotation", "angle"], 0.)),
        Value::String(css) => crate::style::transforms(css, b, false)?,
        Value::Array(values) if values.len() == 6 => {
            let mut a = [0.; 6];
            for (i, n) in values.iter().enumerate() {
                a[i] = n.as_f64().filter(|n| n.is_finite() && n.abs() <= 50_000.)?;
            }
            Affine(a)
        }
        _ => return None,
    };
    Some(Affine::translation(x, y).compose(matrix))
}

fn guard(value: &Value, depth: usize, count: &mut usize) -> Result<(), ImportError> {
    *count += 1;
    if depth > crate::MAX_DEPTH || *count > crate::MAX_NODES {
        return Err(crate::error(
            "limit",
            "Capture exceeds the clipboard nesting or node limit.",
        ));
    }
    match value {
        Value::Array(items) => {
            for v in items {
                guard(v, depth + 1, count)?;
            }
        }
        Value::Object(map) => {
            for v in map.values() {
                guard(v, depth + 1, count)?;
            }
        }
        _ => {}
    }
    Ok(())
}

pub(crate) fn parse(
    input: &str,
    report: &mut Coverage,
    nesting: usize,
) -> Result<Scene, ImportError> {
    if nesting > 2 {
        return Err(crate::error(
            "limit",
            "Too many nested clipboard envelopes.",
        ));
    }
    let input = input.trim();
    let decoded;
    let data = if input.starts_with('{') || input.starts_with('[') {
        input
    } else if input.starts_with('<') {
        return crate::html::parse(input, report, nesting + 1);
    } else {
        let token = input.strip_prefix("base64:").unwrap_or(input);
        let bytes = [STANDARD, STANDARD_NO_PAD, URL_SAFE, URL_SAFE_NO_PAD]
            .iter()
            .find_map(|codec| codec.decode(token).ok())
            .ok_or(crate::error(
                "invalid",
                "Capture is not recognised JSON or base64.",
            ))?;
        decoded = String::from_utf8(bytes)
            .map_err(|_| crate::error("invalid", "Capture is not UTF-8 JSON."))?;
        decoded.as_str()
    };
    if data.len() > crate::MAX_INPUT_BYTES {
        return Err(crate::error(
            "limit",
            "Decoded capture exceeds the clipboard size limit.",
        ));
    }
    let v: Value = serde_json::from_str(data)
        .map_err(|_| crate::error("invalid", "Capture JSON could not be parsed."))?;
    guard(&v, 0, &mut 0)?;
    let mut root = &v;
    for _ in 0..3 {
        let inner = field(
            root,
            &[
                "capture",
                "document",
                "design",
                "payload",
                "clipboard",
                "scene",
            ],
        );
        if inner.is_object() || inner.is_array() {
            root = inner;
        } else if let Some(s) = inner.as_str() {
            return parse(s, report, nesting + 1);
        } else {
            break;
        }
    }
    if let Some(encoded) = text(
        root,
        &[
            "canva",
            "data-canva",
            "application/x-canva",
            "application/x-canva+json",
        ],
    ) {
        // A paste envelope may contain both proprietary data and a visible HTML fallback.
        let mut structured = Coverage::default();
        match parse(encoded, &mut structured, nesting + 1) {
            Ok(scene) if scene.pages.iter().any(|p| !p.layers.is_empty()) => {
                *report = structured;
                return Ok(scene);
            }
            Err(e) if e.code == "limit" => return Err(e),
            _ => report.warn("Unrecognised Canva capture metadata."),
        }
    }
    if let Some(html) = text(root, &["html", "text/html", "x/html", "x"])
        && html.trim_start().starts_with('<')
    {
        return crate::html::parse(html, report, nesting + 1);
    }
    let list = root
        .as_array()
        .or_else(|| field(root, &["pages", "slides"]).as_array());
    let pages: Vec<&Value> = if let Some(items) = list {
        if items.len() > crate::MAX_PAGES {
            return Err(crate::error("limit", "Capture exceeds eight pages."));
        }
        items.iter().collect()
    } else if field(root, &["elements", "layers", "objects", "nodes"]).is_array() {
        vec![root]
    } else {
        return Err(crate::error(
            "unsupported",
            "Capture has no recognised editable page structure.",
        ));
    };
    let mut output = Scene::default();
    let mut count = 0;
    for v in pages {
        let mut page = Page::default();
        page.dimensions = geometry(v, page.dimensions);
        page.background = text(v, &["background", "backgroundColor"])
            .or_else(|| v["background"]["color"].as_str())
            .and_then(colour)
            .unwrap_or(page.background);
        page.notes = text(v, &["notes", "speakerNotes"]).map(|s| s.chars().take(4000).collect());
        if v["hidden"] == true {
            report.warn("Hidden page state is not represented in the editor.");
        }
        if let Some(layers) = field(v, &["elements", "layers", "objects", "nodes"]).as_array() {
            stack(layers, Affine::IDENTITY, 1., &mut page, report, &mut count)?;
        } else {
            report.warn("Skipped an unsupported capture page envelope.");
        }
        output.pages.push(page);
    }
    Ok(output)
}

fn stack(
    values: &[Value],
    parent: Affine,
    alpha: f64,
    page: &mut Page,
    report: &mut Coverage,
    count: &mut usize,
) -> Result<(), ImportError> {
    let mut ordered: Vec<_> = values.iter().collect();
    ordered.sort_by_key(|v| num(v, &["zIndex", "z"], 0.) as i32);
    for v in ordered {
        *count += 1;
        if *count > crate::MAX_LAYERS {
            return Err(crate::error(
                "limit",
                "Capture exceeds the editable object limit.",
            ));
        }
        if v["visible"] == false || v["hidden"] == true {
            report.warn("Skipped a hidden source object.");
            continue;
        }
        let kind = text(v, &["type", "kind", "shape"]).unwrap_or("");
        let bounds = geometry(
            v,
            Bounds {
                width: 120.,
                height: 60.,
            },
        );
        let Some(t) = transform(v, bounds) else {
            report.warn("Unsupported capture transform.");
            continue;
        };
        let transform = parent.compose(t);
        let opacity = alpha * num(v, &["opacity"], 1.).clamp(0., 1.);
        if matches!(kind, "group" | "container") {
            if let Some(children) =
                field(v, &["children", "elements", "layers", "nodes"]).as_array()
            {
                stack(children, transform, opacity, page, report, count)?;
            } else {
                report.warn("Capture group has no recognised objects.");
            }
            continue;
        }
        if v.get("crop").is_some() || v.get("mask").is_some() || v.get("clip").is_some() {
            report.warn("Capture crop or mask is approximated by an editable bounding box.");
        }
        let ink = |keys: &[&str], fallback: &str| {
            text(v, keys)
                .and_then(colour)
                .unwrap_or_else(|| fallback.into())
        };
        let content = match kind {
            "text" | "textbox" | "paragraph" => {
                let style = style(v, TextStyle::default());
                let full = text(v, &["text", "value", "content"]).unwrap_or("");
                let units: Vec<_> = full.encode_utf16().collect();
                let mut runs = Vec::new();
                let mut offset = 0;
                if let Some(spans) = field(v, &["spans", "runs"]).as_array() {
                    for span in spans {
                        let run_style = self::style(span, style.clone());
                        if let Some(run) = span["text"].as_str() {
                            push_run(&mut runs, run, &run_style);
                        } else {
                            let start = field(span, &["startUtf16", "start"])
                                .as_u64()
                                .and_then(|i| usize::try_from(i).ok());
                            let end = field(span, &["endUtf16", "end"])
                                .as_u64()
                                .and_then(|i| usize::try_from(i).ok());
                            if let (Some(start), Some(end)) = (start, end)
                                && start >= offset
                                && end >= start
                                && end <= units.len()
                                && let (Ok(gap), Ok(segment)) = (
                                    String::from_utf16(&units[offset..start]),
                                    String::from_utf16(&units[start..end]),
                                )
                            {
                                push_run(&mut runs, &gap, &style);
                                push_run(&mut runs, &segment, &run_style);
                                offset = end;
                            } else {
                                report.warn("Invalid UTF-16 style range was skipped.");
                            }
                        }
                    }
                }
                if offset > 0
                    && let Ok(tail) = String::from_utf16(&units[offset..])
                {
                    push_run(&mut runs, &tail, &style);
                }
                if runs.is_empty()
                    || !full.is_empty()
                        && runs.iter().map(|r| r.text.as_str()).collect::<String>() != full
                {
                    if !runs.is_empty() {
                        report.warn("Text runs did not match the source. The full text was preserved without their styling.");
                    }
                    runs.clear();
                    push_run(&mut runs, full, &style);
                }
                if runs.is_empty() {
                    continue;
                }
                let list = match v["listStyle"].as_str() {
                    Some("bullet") => Some("bullet"),
                    Some("number") => Some("number"),
                    _ => None,
                };
                LayerContent::Text { runs, style, list }
            }
            "rect" | "rectangle" | "roundedRect" | "ellipse" | "circle" | "triangle" => {
                LayerContent::Shape {
                    kind: match kind {
                        "ellipse" | "circle" => "ellipse",
                        "triangle" => "triangle",
                        _ => "rect",
                    },
                    fill: ink(&["fill", "backgroundColor"], "transparent"),
                    stroke: ink(&["stroke", "borderColor"], "transparent"),
                    border: num(v, &["strokeWidth", "borderWidth"], 0.).max(0.),
                    radius: num(v, &["cornerRadius", "radius", "rx"], 0.).max(0.),
                    path: None,
                }
            }
            "line" | "arrow" => LayerContent::Line {
                x2: num(v, &["dx", "x2"], bounds.width),
                y2: num(v, &["dy", "y2"], 0.),
                stroke: ink(&["stroke", "color"], "#1F2226"),
                width: num(v, &["strokeWidth"], 2.).clamp(0.1, 100.),
                start_arrow: v["arrowStart"] == true,
                end_arrow: kind == "arrow" || v["arrowEnd"] == true,
            },
            "image" | "photo" | "frame" => LayerContent::Image {
                asset: asset(
                    text(v, &["src", "url", "dataUrl"])
                        .or_else(|| v["asset"]["src"].as_str())
                        .unwrap_or(""),
                    text(v, &["sha256", "mediaHash"]).or_else(|| v["asset"]["sha256"].as_str()),
                ),
                radius: num(v, &["radius", "cornerRadius"], 0.).max(0.),
            },
            "table" => {
                let Some(rows) = v["cells"].as_array().filter(|r| {
                    r.len() <= 20
                        && r.iter()
                            .all(|r| r.as_array().is_some_and(|c| c.len() <= 20))
                }) else {
                    report.warn("Capture table has an unsupported layout.");
                    continue;
                };
                let cells = rows
                    .iter()
                    .map(|r| {
                        r.as_array()
                            .unwrap()
                            .iter()
                            .map(|c| {
                                c.as_str()
                                    .or_else(|| c["text"].as_str())
                                    .unwrap_or("")
                                    .chars()
                                    .take(400)
                                    .collect()
                            })
                            .collect()
                    })
                    .collect();
                LayerContent::Table {
                    cells,
                    style: style(v, TextStyle::default()),
                }
            }
            _ => {
                report.warn(format!(
                    "Unsupported capture object: {}.",
                    kind.chars().take(32).collect::<String>()
                ));
                continue;
            }
        };
        page.layers.push(Layer {
            bounds,
            transform,
            opacity,
            content,
        });
    }
    Ok(())
}
