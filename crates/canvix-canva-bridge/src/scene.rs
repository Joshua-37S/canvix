use crate::Coverage;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

#[derive(Clone, Copy, Debug, Serialize)]
pub struct Affine(pub [f64; 6]);

impl Affine {
    pub const IDENTITY: Self = Self([1., 0., 0., 1., 0., 0.]);
    pub fn translation(x: f64, y: f64) -> Self {
        Self([1., 0., 0., 1., x, y])
    }
    pub fn scale(x: f64, y: f64) -> Self {
        Self([x, 0., 0., y, 0., 0.])
    }
    pub fn rotation(degrees: f64) -> Self {
        let (sin, cos) = degrees.to_radians().sin_cos();
        Self([cos, sin, -sin, cos, 0., 0.])
    }
    /// Compose with the inner transform, in SVG matrix order.
    pub fn compose(self, inner: Self) -> Self {
        let [a, b, c, d, x, y] = self.0;
        let [e, f, g, h, u, v] = inner.0;
        Self([
            a * e + c * f,
            b * e + d * f,
            a * g + c * h,
            b * g + d * h,
            a * u + c * v + x,
            b * u + d * v + y,
        ])
    }
    pub fn point(self, x: f64, y: f64) -> (f64, f64) {
        let [a, b, c, d, u, v] = self.0;
        (a * x + c * y + u, b * x + d * y + v)
    }
    fn native(self) -> Option<(f64, f64, f64, f64, f64)> {
        let [a, b, c, d, x, y] = self.0;
        let sx = a.hypot(b);
        let sy = c.hypot(d);
        (self.0.iter().all(|x| x.is_finite())
            && sx > 0.0001
            && sy > 0.0001
            && a * d - b * c > 0.
            && (a * c + b * d).abs() < sx * sy * 0.0001)
            .then_some((x, y, sx, sy, b.atan2(a).to_degrees()))
    }
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct Bounds {
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, Serialize)]
pub struct TextStyle {
    pub family: String,
    pub size: f64,
    pub colour: String,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strike: bool,
    pub align: String,
}

impl Default for TextStyle {
    fn default() -> Self {
        Self {
            family: "Arial".into(),
            size: 16.,
            colour: "#1F2226".into(),
            bold: false,
            italic: false,
            underline: false,
            strike: false,
            align: "left".into(),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    pub text: String,
    pub start_utf16: usize,
    pub end_utf16: usize,
    pub style: TextStyle,
}

pub(crate) fn push_run(runs: &mut Vec<Run>, text: &str, style: &TextStyle) {
    if text.is_empty() {
        return;
    }
    let start_utf16 = runs.last().map_or(0, |r| r.end_utf16);
    runs.push(Run {
        text: text.into(),
        start_utf16,
        end_utf16: start_utf16 + text.encode_utf16().count(),
        style: style.clone(),
    });
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Asset {
    Embedded {
        data_url: String,
        sha256: String,
    },
    LocalMedia {
        path: String,
        sha256: Option<String>,
    },
    Unresolved {
        reference: String,
        sha256: Option<String>,
    },
}

pub(crate) fn asset(src: &str, hash: Option<&str>) -> Asset {
    let hash = hash
        .filter(|h| h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()))
        .map(str::to_ascii_lowercase);
    if let Some(id) = src.strip_prefix("/api/media/").filter(|id| {
        !id.is_empty()
            && id.len() <= 100
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    }) {
        return Asset::LocalMedia {
            path: format!("/api/media/{id}"),
            sha256: hash,
        };
    }
    if let Some((header, payload)) = src.split_once(',')
        && header.len() < 30
        && let Some(mime) = header
            .strip_prefix("data:")
            .and_then(|v| v.strip_suffix(";base64"))
        && let Ok(bytes) = STANDARD.decode(payload)
        && bytes.len() <= 256 * 1024
    {
        let valid = match mime {
            "image/png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
            "image/jpeg" => bytes.starts_with(b"\xff\xd8\xff"),
            "image/gif" => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
            "image/webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
            _ => false,
        };
        if valid {
            return Asset::Embedded {
                data_url: src.into(),
                sha256: format!("{:x}", Sha256::digest(bytes)),
            };
        }
    }
    // An unresolved reference is metadata only. It is never projected as a URL.
    let reference = if src.starts_with("https://") || src.starts_with("http://") {
        "External image"
    } else {
        "Unresolved image"
    };
    Asset::Unresolved {
        reference: reference.into(),
        sha256: hash,
    }
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum LayerContent {
    Text {
        runs: Vec<Run>,
        style: TextStyle,
        list: Option<&'static str>,
    },
    Shape {
        kind: &'static str,
        fill: String,
        stroke: String,
        border: f64,
        radius: f64,
        path: Option<String>,
    },
    Line {
        x2: f64,
        y2: f64,
        stroke: String,
        width: f64,
        start_arrow: bool,
        end_arrow: bool,
    },
    Image {
        asset: Asset,
        radius: f64,
    },
    Table {
        cells: Vec<Vec<String>>,
        style: TextStyle,
    },
}

#[derive(Debug, Serialize)]
pub struct Layer {
    pub bounds: Bounds,
    pub transform: Affine,
    pub opacity: f64,
    pub content: LayerContent,
}

#[derive(Debug, Serialize)]
pub struct Page {
    pub dimensions: Bounds,
    pub background: String,
    pub notes: Option<String>,
    pub layers: Vec<Layer>,
}

impl Default for Page {
    fn default() -> Self {
        Self {
            dimensions: Bounds {
                width: 1080.,
                height: 1080.,
            },
            background: "#FFFFFF".into(),
            notes: None,
            layers: Vec::new(),
        }
    }
}

#[derive(Default, Debug, Serialize)]
pub struct Scene {
    pub pages: Vec<Page>,
}

fn font(family: &str, report: &mut Coverage) -> String {
    const FONTS: &[&str] = &[
        "Arial",
        "Inter",
        "Poppins",
        "Roboto",
        "Montserrat",
        "Open Sans",
        "Lato",
        "Georgia",
        "Times New Roman",
        "Courier New",
        "Helvetica",
        "Verdana",
        "Playfair Display",
        "DM Sans",
        "Nunito",
        "Source Sans 3",
    ];
    if let Some(f) = FONTS.iter().find(|f| f.eq_ignore_ascii_case(family)) {
        return (*f).into();
    }
    let fallback = match family.to_ascii_lowercase().as_str() {
        "serif" => "Georgia",
        "monospace" => "Courier New",
        _ => "Arial",
    };
    let entry = format!(
        "{} → {fallback}",
        family.chars().take(60).collect::<String>()
    );
    if report.font_fallbacks.len() < 40 && !report.font_fallbacks.contains(&entry) {
        report.font_fallbacks.push(entry);
    }
    fallback.into()
}

pub(crate) fn project(scene: Scene, report: &mut Coverage) -> Vec<Value> {
    scene.pages.into_iter().enumerate().map(|(index, page)| {
        let elements: Vec<_> = page.layers.into_iter().enumerate()
            .filter_map(|(i, layer)| project_layer(layer, report, format!("import-{index}-{i}"))).collect();
        report.converted += elements.len();
        json!({"id":format!("import-page-{index}"),"width":page.dimensions.width,"height":page.dimensions.height,
               "background":{"type":"solid","color":page.background},"notes":page.notes,"elements":elements})
    }).collect()
}

fn project_layer(layer: Layer, report: &mut Coverage, id: String) -> Option<Value> {
    let Layer {
        bounds,
        transform,
        opacity,
        content,
    } = layer;
    let (x, y, sx, sy, rotation) = if let LayerContent::Line { x2, y2, .. } = &content {
        let (x, y) = transform.point(0., 0.);
        let (end_x, end_y) = transform.point(*x2, *y2);
        let (dx, dy) = (end_x - x, end_y - y);
        (x, y, dx.hypot(dy), 0., dy.atan2(dx).to_degrees())
    } else if let Some(native) = transform.native() {
        native
    } else {
        report.warn("Sheared, reflected or degenerate object needs raster fallback.");
        return None;
    };
    if [x, y, sx, sy, rotation]
        .iter()
        .any(|n| !n.is_finite() || n.abs() > 50_000.)
    {
        report.warn("Transformed object exceeds supported canvas bounds.");
        return None;
    }
    let width = (bounds.width * sx).clamp(1., 50_000.);
    let height = (bounds.height * sy).clamp(1., 50_000.);
    let mut value = match content {
        LayerContent::Text { runs, style, list } => {
            if runs.len() > 200 || runs.last().is_some_and(|r| r.end_utf16 > 20_000) {
                report.warn("Text box exceeds the editable text or rich-run limit.");
                return None;
            }
            let family = font(&style.family, report);
            for run in &runs {
                if !run.style.family.eq_ignore_ascii_case(&style.family)
                    || (run.style.size - style.size).abs() > 0.01
                {
                    report.warn("Inline font family or size was flattened to the text box style.");
                    break;
                }
            }
            let text: String = runs.iter().map(|r| r.text.as_str()).collect();
            let spans: Vec<_> = runs.into_iter().map(|r| {
                json!({"text":r.text,"bold":r.style.bold,"italic":r.style.italic,
                       "underline":r.style.underline,"strike":r.style.strike,"color":r.style.colour})
            }).collect();
            json!({"type":"text","text":text,"spans":spans,"fontSize":(style.size*sy).clamp(1.,512.),
                "fontFamily":family,"bold":style.bold,"italic":style.italic,"underline":style.underline,
                "strike":style.strike,"uppercase":false,"align":style.align,"fill":style.colour,
                "lineHeight":1.2,"letterSpacing":0,"listStyle":list.unwrap_or("none")})
        }
        LayerContent::Shape {
            kind,
            fill,
            stroke,
            border,
            radius,
            path,
        } => json!({"type":kind,"fill":fill,"stroke":stroke,"strokeWidth":border*sx.min(sy),
                   "cornerRadius":radius*sx.min(sy),"pathData":path}),
        LayerContent::Line {
            stroke,
            width,
            start_arrow,
            end_arrow,
            ..
        } => json!({"type":"line","stroke":stroke,"strokeWidth":width,"arrowStart":start_arrow,
                   "arrowEnd":end_arrow,"dashed":false}),
        LayerContent::Image { asset, radius } => {
            let (src, hash) = match asset {
                Asset::Embedded { data_url, sha256 } => (data_url, Some(sha256)),
                Asset::LocalMedia { path, sha256 } => (path, sha256),
                Asset::Unresolved { sha256, .. } => {
                    report.warn(
                        "Unresolved image left as an editable frame. No external URL was loaded.",
                    );
                    (String::new(), sha256)
                }
            };
            if src.is_empty() {
                json!({"type":"frame","frameShape":"rect","src":"","naturalWidth":bounds.width,
                       "naturalHeight":bounds.height,"fill":"#E3E8ED","radius":radius,"sourceAssetHash":hash})
            } else {
                json!({"type":"image","src":src,"naturalWidth":bounds.width,"naturalHeight":bounds.height,"radius":radius,"sourceAssetHash":hash})
            }
        }
        LayerContent::Table { cells, style } => {
            let rows = cells.len();
            let cols = cells.iter().map(Vec::len).max().unwrap_or(0);
            if rows == 0 || cols == 0 {
                return None;
            }
            let flat: Vec<_> = cells
                .into_iter()
                .flat_map(|mut r| {
                    r.resize(cols, String::new());
                    r.into_iter().map(|text| json!({"text":text}))
                })
                .collect();
            json!({"type":"table","rows":rows,"cols":cols,"cells":flat,"colWidths":vec![width/cols as f64; cols],
                "rowHeight":height/rows as f64,"borderColor":"#BBBBBB","borderWidth":1,
                "headerFill":"transparent","headerTextColor":style.colour,"fill":"transparent",
                "textColor":style.colour,"fontSize":style.size,"fontFamily":font(&style.family, report)})
        }
    };
    let is_line = value["type"] == "line";
    let obj = value.as_object_mut()?;
    obj.extend(serde_json::Map::from_iter([
        ("id".into(), json!(id)),
        ("x".into(), json!(x)),
        ("y".into(), json!(y)),
        ("width".into(), json!(width)),
        ("height".into(), json!(if is_line { 0. } else { height })),
        ("rotation".into(), json!(rotation)),
        ("opacity".into(), json!(opacity.clamp(0., 1.))),
        ("locked".into(), json!(false)),
        ("visible".into(), json!(true)),
        (
            "shadow".into(),
            json!({"enabled":false,"color":"#000000","blur":0,"offsetX":0,"offsetY":0,"opacity":0}),
        ),
    ]));
    Some(value)
}
