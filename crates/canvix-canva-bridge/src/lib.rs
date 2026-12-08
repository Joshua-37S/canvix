//! Data-only clipboard import. The scene is independent of HTML, Konva and GPUI.
mod capture;
mod html;
mod scene;
mod style;

pub use scene::{Affine, Asset, Bounds, Layer, LayerContent, Page, Run, Scene, TextStyle};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const MAX_INPUT_BYTES: usize = 512 * 1024;
pub const MAX_WIRE_BYTES: usize = 3 * 1024 * 1024;
pub const MAX_NODES: usize = 4_000;
pub const MAX_DEPTH: usize = 32;
pub const MAX_PAGES: usize = 8;
pub const MAX_LAYERS: usize = 200;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Html,
    Capture,
}

#[derive(Debug, Deserialize)]
pub struct ImportRequest {
    pub format: Format,
    pub input: String,
    #[serde(default)]
    pub allow_raster_fallback: bool,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct ImportError {
    pub code: &'static str,
    pub message: &'static str,
}

fn error(code: &'static str, message: &'static str) -> ImportError {
    ImportError { code, message }
}

#[derive(Default, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Coverage {
    pub converted: usize,
    pub pages: usize,
    pub unsupported_count: usize,
    pub unsupported: Vec<String>,
    pub font_fallbacks: Vec<String>,
    pub raster_warning: Option<&'static str>,
}

impl Coverage {
    fn warn(&mut self, item: impl Into<String>) {
        self.unsupported_count += 1;
        if self.unsupported.len() < 40 {
            self.unsupported.push(item.into());
        }
    }
}

#[derive(Debug, Serialize)]
pub struct Output {
    pub app: &'static str,
    pub v: u8,
    pub elements: Vec<Value>,
    pub pages: Vec<Value>,
    pub report: Coverage,
}

/// Parse a bounded clipboard input for consumption by an arbitrary renderer.
pub fn parse(request: &ImportRequest) -> Result<(Scene, Coverage), ImportError> {
    if request.input.len() > MAX_INPUT_BYTES {
        return Err(error("limit", "Clipboard content exceeds 512 KiB."));
    }
    let mut report = Coverage::default();
    let scene = match request.format {
        Format::Html => html::parse(&request.input, &mut report, 0)?,
        Format::Capture => capture::parse(&request.input, &mut report, 0)?,
    };
    if scene.pages.len() > MAX_PAGES
        || scene.pages.iter().map(|p| p.layers.len()).sum::<usize>() > MAX_LAYERS
    {
        return Err(error(
            "limit",
            "Clipboard content exceeds eight pages or 200 objects.",
        ));
    }
    report.pages = scene.pages.len();
    if request.allow_raster_fallback && report.unsupported_count > 0 {
        report.raster_warning =
            Some("Raster fallback needs a separately supplied image. No HTML was rendered.");
    }
    Ok((scene, report))
}

/// Project the scene onto Canvix's editable object model, reporting lossy cases.
pub fn convert(request: &ImportRequest) -> Result<Output, ImportError> {
    let (scene, mut report) = parse(request)?;
    let pages = scene::project(scene, &mut report);
    if request.allow_raster_fallback && report.unsupported_count > 0 {
        report.raster_warning =
            Some("Raster fallback needs a separately supplied image. No HTML was rendered.");
    }
    let elements = pages
        .first()
        .and_then(|p| p["elements"].as_array())
        .cloned()
        .unwrap_or_default();
    Ok(Output {
        app: "canvix",
        v: 1,
        elements,
        pages,
        report,
    })
}
