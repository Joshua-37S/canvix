use crate::scene::{asset, push_run};
use crate::style::{self, Style, colour, num, property_colour, scalar};
use crate::{
    Affine, Bounds, Coverage, ImportError, Layer, LayerContent, Page, Run, Scene, TextStyle,
};
use scraper::{Element, ElementRef, Html, Node, Selector};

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
    // CF_HTML may prefix its markup with byte-offset headers. Parse the
    // HTML including fragment comments, without rendering those headers.
    let input = if input.trim_start().starts_with("Version:") {
        input.find('<').map_or(input, |offset| &input[offset..])
    } else {
        input
    };
    let fragment = Html::parse_fragment(input);
    if fragment.tree.nodes().take(crate::MAX_NODES + 1).count() > crate::MAX_NODES {
        return Err(crate::error(
            "limit",
            "HTML exceeds the clipboard node limit.",
        ));
    }
    if fragment
        .tree
        .nodes()
        .any(|n| n.ancestors().take(crate::MAX_DEPTH + 1).count() > crate::MAX_DEPTH)
    {
        return Err(crate::error(
            "limit",
            "HTML exceeds the clipboard nesting limit.",
        ));
    }
    let mut inspected = 0;
    for node in fragment.tree.nodes() {
        let element = ElementRef::wrap(node);
        let inline = element.and_then(|e| {
            e.attr("data-canva")
                .or_else(|| e.attr("data-canva-clipboard"))
        });
        let script = element
            .filter(|e| e.value().name() == "script")
            .filter(|e| {
                e.attr("type").is_some_and(|m| {
                    matches!(m, "application/x-canva" | "application/x-canva+json")
                })
            })
            .map(|e| e.text().collect::<String>());
        let comment = match node.value() {
            Node::Comment(c) => {
                let s = c.trim();
                s.strip_prefix("canva:")
                    .or_else(|| s.strip_prefix("CANVA:"))
                    .or_else(|| {
                        (s.starts_with('{')
                            && (s.contains("\"pages\"") || s.contains("\"elements\"")))
                        .then_some(s)
                    })
            }
            _ => None,
        };
        if let Some(payload) = inline.or(script.as_deref()).or(comment) {
            inspected += 1;
            if inspected > 8 {
                return Err(crate::error(
                    "limit",
                    "Too many embedded clipboard payloads.",
                ));
            }
            let mut structured = Coverage::default();
            match crate::capture::parse(payload, &mut structured, nesting + 1) {
                Ok(scene) if scene.pages.iter().any(|p| !p.layers.is_empty()) => {
                    *report = structured;
                    return Ok(scene);
                }
                Err(e) if e.code == "limit" => return Err(e),
                _ => report.warn("Unrecognised embedded Canva data. Checked the visible HTML for editable content."),
            }
        }
    }
    let roots = Selector::parse("[data-page], [data-canva-page]").expect("static selector");
    let authored: Vec<_> = fragment
        .select(&roots)
        .filter(|e| {
            !e.ancestors()
                .skip(1)
                .filter_map(ElementRef::wrap)
                .any(|a| a.attr("data-page").is_some() || a.attr("data-canva-page").is_some())
        })
        .take(crate::MAX_PAGES + 1)
        .collect();
    let has_pages = !authored.is_empty();
    let mut pages = Vec::new();
    for root in if has_pages {
        authored
    } else {
        vec![fragment.root_element()]
    } {
        let mut page = Page::default();
        if has_pages {
            let s = style::rules(root);
            page.dimensions = bounds(root, &s, page.dimensions, page.dimensions);
            page.background = fill(root, &s, false).unwrap_or(page.background);
        }
        let frame = page.dimensions;
        let mut walker = Walk {
            page: &mut page,
            report,
        };
        let graphics = Context {
            matrix: Affine::IDENTITY,
            frame,
            text: TextStyle::default(),
            alpha: 1.,
            svg: false,
            fill: None,
            stroke: None,
        };
        walker.children(root, &graphics)?;
        pages.push(page);
    }
    Ok(Scene { pages })
}

#[derive(Clone)]
struct Context {
    matrix: Affine,
    frame: Bounds,
    text: TextStyle,
    alpha: f64,
    svg: bool,
    fill: Option<String>,
    stroke: Option<String>,
}

struct Walk<'a> {
    page: &'a mut Page,
    report: &'a mut Coverage,
}

fn bounds(el: ElementRef<'_>, s: &Style<'_>, parent: Bounds, fallback: Bounds) -> Bounds {
    let width = num(s, "width", parent.width).or_else(|| {
        el.attr("width")
            .and_then(|w| style::dimension(w, parent.width))
    });
    let height = num(s, "height", parent.height).or_else(|| {
        el.attr("height")
            .and_then(|h| style::dimension(h, parent.height))
    });
    Bounds {
        width: width.unwrap_or(fallback.width).clamp(1., 50_000.),
        height: height.unwrap_or(fallback.height).clamp(1., 50_000.),
    }
}

fn fill(el: ElementRef<'_>, s: &Style<'_>, svg: bool) -> Option<String> {
    if svg {
        return property_colour(s, "fill").or_else(|| el.attr("fill").and_then(colour));
    }
    property_colour(s, "background-color").or_else(|| property_colour(s, "background"))
}

fn block(name: &str) -> bool {
    matches!(
        name,
        "html"
            | "body"
            | "div"
            | "section"
            | "article"
            | "p"
            | "h1"
            | "h2"
            | "h3"
            | "h4"
            | "h5"
            | "h6"
            | "ul"
            | "ol"
            | "li"
            | "table"
            | "blockquote"
            | "pre"
            | "figure"
    )
}

fn blocked(name: &str) -> bool {
    matches!(
        name,
        "script"
            | "style"
            | "link"
            | "meta"
            | "template"
            | "iframe"
            | "object"
            | "embed"
            | "foreignObject"
            | "foreignobject"
            | "video"
            | "audio"
            | "input"
            | "form"
            | "use"
            | "canvas"
            | "defs"
            | "symbol"
            | "marker"
            | "title"
            | "desc"
    )
}

fn collect_runs(el: ElementRef<'_>, inherited: &TextStyle, runs: &mut Vec<Run>) {
    for node in el.children() {
        match node.value() {
            Node::Text(text) => push_run(runs, text, inherited),
            Node::Element(_) => {
                let child = ElementRef::wrap(node).expect("element node");
                if child.value().name() == "br" {
                    push_run(runs, "\n", inherited);
                } else if !blocked(child.value().name()) {
                    let css = style::rules(child);
                    if css.get("display") != Some(&"none") && child.attr("hidden").is_none() {
                        let style = style::text_style(child, &css, inherited);
                        collect_runs(child, &style, runs);
                        if block(child.value().name()) {
                            push_run(runs, "\n", &style);
                        }
                    }
                }
            }
            _ => {}
        }
    }
}

impl Walk<'_> {
    fn push(
        &mut self,
        context: &Context,
        bounds: Bounds,
        content: LayerContent,
    ) -> Result<(), ImportError> {
        if self.page.layers.len() >= crate::MAX_LAYERS {
            return Err(crate::error(
                "limit",
                "HTML exceeds the editable object limit.",
            ));
        }
        self.page.layers.push(Layer {
            bounds,
            transform: context.matrix,
            opacity: context.alpha,
            content,
        });
        Ok(())
    }

    fn children(&mut self, el: ElementRef<'_>, parent: &Context) -> Result<f64, ImportError> {
        let mut flow = 0.;
        let mut children = Vec::new();
        for child in el.child_elements() {
            let s = style::rules(child);
            if blocked(child.value().name()) {
                if !matches!(child.value().name(), "defs" | "meta" | "title" | "desc") {
                    self.report.warn(format!(
                        "Skipped {} content.",
                        child.value().name().chars().take(32).collect::<String>()
                    ));
                }
                continue;
            }
            if child.attr("hidden").is_some()
                || s.get("display") == Some(&"none")
                || s.get("visibility") == Some(&"hidden")
            {
                continue;
            }
            let at = flow;
            if !parent.svg && !matches!(s.get("position"), Some(&"absolute" | &"fixed")) {
                flow +=
                    num(&s, "height", parent.frame.height).unwrap_or(parent.text.size * 1.4 + 8.);
            }
            let z = num(&s, "z-index", 1.).unwrap_or(0.) as i32;
            children.push((z, at, child, s));
        }
        children.sort_by_key(|(z, _, _, _)| *z);
        for (_, at, child, s) in children {
            self.element(child, s, parent, at)?;
        }
        if !parent.svg {
            let bare: String = el
                .children()
                .filter_map(|n| n.value().as_text().map(|t| t.to_string()))
                .collect();
            if !bare.trim().is_empty() {
                let mut runs = Vec::new();
                push_run(&mut runs, bare.trim(), &parent.text);
                self.push(
                    parent,
                    Bounds {
                        width: parent.frame.width,
                        height: parent.text.size * 1.4,
                    },
                    LayerContent::Text {
                        runs,
                        style: parent.text.clone(),
                        list: None,
                    },
                )?;
            }
        }
        Ok(flow)
    }

    fn element(
        &mut self,
        el: ElementRef<'_>,
        s: Style<'_>,
        parent: &Context,
        flow_y: f64,
    ) -> Result<(), ImportError> {
        let tag = el.value().name();
        let svg = parent.svg || tag == "svg";
        let x = num(&s, "left", parent.frame.width)
            .or_else(|| svg.then(|| el.attr("x").and_then(scalar)).flatten())
            .unwrap_or(0.);
        let y = num(&s, "top", parent.frame.height)
            .or_else(|| svg.then(|| el.attr("y").and_then(scalar)).flatten())
            .unwrap_or(
                if svg || matches!(s.get("position"), Some(&"absolute" | &"fixed")) {
                    0.
                } else {
                    flow_y
                },
            );
        let text = style::text_style(el, &s, &parent.text);
        let text_width = (text.size
            * 0.65
            * el.text()
                .take(4_000)
                .map(|t| t.chars().count().min(2_000))
                .sum::<usize>() as f64
            + 8.)
            .clamp(32., parent.frame.width.max(32.));
        let default = match tag {
            "img" | "image" => Bounds {
                width: 240.,
                height: 160.,
            },
            "table" => Bounds {
                width: 360.,
                height: 120.,
            },
            "svg" => Bounds {
                width: 300.,
                height: 150.,
            },
            "div" | "section" | "article" | "g" | "ul" | "ol" => parent.frame,
            _ => Bounds {
                width: text_width,
                height: text.size * 1.4,
            },
        };
        let frame = bounds(el, &s, parent.frame, default);
        let mut ctx = Context {
            matrix: parent.matrix.compose(Affine::translation(x, y)),
            frame,
            text,
            alpha: parent.alpha
                * num(&s, "opacity", 1.)
                    .or_else(|| el.attr("opacity").and_then(scalar))
                    .unwrap_or(1.)
                    .clamp(0., 1.),
            svg,
            fill: fill(el, &s, svg).or_else(|| svg.then(|| parent.fill.clone()).flatten()),
            stroke: property_colour(&s, "stroke")
                .or_else(|| el.attr("stroke").and_then(colour))
                .or_else(|| parent.stroke.clone()),
        };
        if let Some(t) = s.get("transform").copied().or_else(|| el.attr("transform")) {
            let Some(transform) = style::transforms(t, frame, svg) else {
                self.report
                    .warn("Unsupported CSS or SVG transform. Object omitted.");
                return Ok(());
            };
            let (ox, oy) = if svg {
                (0., 0.)
            } else {
                style::origin(&s, frame)
            };
            ctx.matrix = ctx
                .matrix
                .compose(Affine::translation(ox, oy))
                .compose(transform)
                .compose(Affine::translation(-ox, -oy));
        }
        if ["grid", "flex", "inline-grid", "inline-flex"]
            .iter()
            .any(|x| s.get("display") == Some(x))
        {
            self.report
                .warn("Flex or grid layout uses an approximate reading-order layout.");
        }
        if [
            "filter",
            "mask",
            "clip-path",
            "mix-blend-mode",
            "background-image",
        ]
        .iter()
        .any(|p| s.contains_key(*p) || el.attr(p).is_some())
        {
            self.report
                .warn("An effect, clip or complex background requires visual fallback.");
        }
        if tag == "svg" {
            if let Some(view) = el.attr("viewBox").or_else(|| el.attr("viewbox")) {
                let values: Vec<_> = view
                    .split(|c: char| c.is_whitespace() || c == ',')
                    .filter(|p| !p.is_empty())
                    .map(scalar)
                    .collect::<Option<Vec<_>>>()
                    .unwrap_or_default();
                if let [x, y, w, h] = values.as_slice()
                    && *w > 0.
                    && *h > 0.
                {
                    let (a, b) = (frame.width / w, frame.height / h);
                    let mode = el.attr("preserveAspectRatio").unwrap_or("xMidYMid meet");
                    let (sx, sy) = if mode == "none" {
                        (a, b)
                    } else {
                        let scale = a.min(b);
                        (scale, scale)
                    };
                    if !matches!(mode, "none" | "xMidYMid" | "xMidYMid meet") {
                        self.report
                            .warn("SVG viewport alignment was approximated with centred meet.");
                    }
                    ctx.matrix = ctx
                        .matrix
                        .compose(Affine::translation(
                            (frame.width - w * sx) / 2.,
                            (frame.height - h * sy) / 2.,
                        ))
                        .compose(Affine::scale(sx, sy))
                        .compose(Affine::translation(-x, -y));
                    ctx.frame = Bounds {
                        width: *w,
                        height: *h,
                    };
                } else {
                    self.report.warn("Invalid SVG viewBox ignored.");
                }
            }
            self.children(el, &ctx)?;
            return Ok(());
        }
        let radius = num(&s, "border-radius", frame.width)
            .or_else(|| el.attr("rx").and_then(scalar))
            .unwrap_or(0.)
            .max(0.);
        let border = num(&s, "border-width", frame.width)
            .or_else(|| el.attr("stroke-width").and_then(scalar))
            .or_else(|| {
                s.get("border")
                    .and_then(|b| b.split_whitespace().find_map(scalar))
            })
            .unwrap_or(if svg && ctx.stroke.is_some() { 1. } else { 0. })
            .max(0.);
        let stroke = ctx
            .stroke
            .clone()
            .or_else(|| property_colour(&s, "border-color"))
            .or_else(|| {
                s.get("border")
                    .and_then(|b| b.split_whitespace().find_map(colour))
            })
            .unwrap_or_else(|| "transparent".into());
        match tag {
            "img" | "image" => {
                let src = el.attr("src").or_else(|| el.attr("href")).unwrap_or("");
                if s.contains_key("object-fit") || s.contains_key("object-position") {
                    self.report
                        .warn("Image crop or fit is represented by its bounding box.");
                }
                return self.push(
                    &ctx,
                    frame,
                    LayerContent::Image {
                        asset: asset(src, el.attr("data-sha256")),
                        radius,
                    },
                );
            }
            "line" | "hr" if svg || tag == "hr" => {
                let point = |n| el.attr(n).and_then(scalar).unwrap_or(0.);
                let (x1, y1) = (point("x1"), point("y1"));
                ctx.matrix = ctx.matrix.compose(Affine::translation(x1, y1));
                return self.push(
                    &ctx,
                    Bounds {
                        width: 1.,
                        height: 0.,
                    },
                    LayerContent::Line {
                        x2: if svg { point("x2") - x1 } else { frame.width },
                        y2: point("y2") - y1,
                        stroke: if stroke == "transparent" {
                            "#1F2226".into()
                        } else {
                            stroke
                        },
                        width: border.max(1.),
                        start_arrow: el
                            .attr("marker-start")
                            .is_some_and(|v| v.starts_with("url(#")),
                        end_arrow: el
                            .attr("marker-end")
                            .is_some_and(|v| v.starts_with("url(#")),
                    },
                );
            }
            "rect" | "circle" | "ellipse" if svg => {
                let (kind, bounds) = if tag == "rect" {
                    ("rect", frame)
                } else {
                    let r = |name| el.attr(name).and_then(scalar);
                    let (rx, ry) = (
                        r("rx").or_else(|| r("r")).unwrap_or(0.),
                        r("ry").or_else(|| r("r")).unwrap_or(0.),
                    );
                    if rx <= 0. || ry <= 0. {
                        self.report.warn("SVG ellipse has invalid radii.");
                        return Ok(());
                    }
                    ctx.matrix = ctx.matrix.compose(Affine::translation(
                        r("cx").unwrap_or(0.) - rx,
                        r("cy").unwrap_or(0.) - ry,
                    ));
                    (
                        "ellipse",
                        Bounds {
                            width: rx * 2.,
                            height: ry * 2.,
                        },
                    )
                };
                return self.push(
                    &ctx,
                    bounds,
                    LayerContent::Shape {
                        kind,
                        fill: ctx.fill.clone().unwrap_or_else(|| "#000000".into()),
                        stroke,
                        border,
                        radius,
                        path: None,
                    },
                );
            }
            "polygon" | "polyline" if svg => {
                let Some(points) = el
                    .attr("points")
                    .map(|p| {
                        p.split(|c: char| c.is_whitespace() || c == ',')
                            .filter(|p| !p.is_empty())
                            .take(201)
                            .map(scalar)
                            .collect::<Option<Vec<_>>>()
                    })
                    .flatten()
                    .filter(|p| p.len() >= 4 && p.len() <= 200 && p.len() % 2 == 0)
                else {
                    self.report.warn("Unsupported SVG polygon points.");
                    return Ok(());
                };
                let mut a = (f64::INFINITY, f64::INFINITY);
                let mut b = (f64::NEG_INFINITY, f64::NEG_INFINITY);
                for p in points.chunks_exact(2) {
                    a = (a.0.min(p[0]), a.1.min(p[1]));
                    b = (b.0.max(p[0]), b.1.max(p[1]));
                }
                let bounds = Bounds {
                    width: (b.0 - a.0).max(1.),
                    height: (b.1 - a.1).max(1.),
                };
                let mut path = String::new();
                for (i, p) in points.chunks_exact(2).enumerate() {
                    use std::fmt::Write;
                    let _ = write!(
                        path,
                        "{} {:.4} {:.4} ",
                        if i == 0 { 'M' } else { 'L' },
                        (p[0] - a.0) / bounds.width * 100.,
                        (p[1] - a.1) / bounds.height * 100.
                    );
                }
                if tag == "polygon" {
                    path.push('Z');
                }
                ctx.matrix = ctx.matrix.compose(Affine::translation(a.0, a.1));
                return self.push(
                    &ctx,
                    bounds,
                    LayerContent::Shape {
                        kind: "path",
                        fill: ctx.fill.clone().unwrap_or_else(|| "#000000".into()),
                        stroke,
                        border,
                        radius: 0.,
                        path: Some(path),
                    },
                );
            }
            "table" => {
                let rows = Selector::parse("tr").expect("static selector");
                let cells: Vec<Vec<_>> = el
                    .select(&rows)
                    .take(21)
                    .map(|row| {
                        row.child_elements()
                            .filter(|c| matches!(c.value().name(), "td" | "th"))
                            .take(21)
                            .map(|c| {
                                if c.attr("rowspan").is_some() || c.attr("colspan").is_some() {
                                    self.report.warn("Table spans were flattened.");
                                }
                                c.text()
                                    .flat_map(str::chars)
                                    .take(400)
                                    .collect::<String>()
                                    .trim()
                                    .to_string()
                            })
                            .collect()
                    })
                    .collect();
                if cells.len() > 20 || cells.iter().any(|r| r.len() > 20) {
                    self.report
                        .warn("Table exceeds the editable 20 by 20 cell limit.");
                    return Ok(());
                }
                return self.push(
                    &ctx,
                    frame,
                    LayerContent::Table {
                        cells,
                        style: ctx.text.clone(),
                    },
                );
            }
            _ => {}
        }
        if svg && !matches!(tag, "g" | "text" | "tspan") {
            self.report.warn(format!(
                "Unsupported SVG {} requires visual fallback.",
                tag.chars().take(32).collect::<String>()
            ));
            return Ok(());
        }
        if !svg && (ctx.fill.as_deref().is_some_and(|c| c != "transparent") || border > 0.) {
            self.push(
                &ctx,
                frame,
                LayerContent::Shape {
                    kind: "rect",
                    fill: ctx.fill.clone().unwrap_or_else(|| "transparent".into()),
                    stroke,
                    border,
                    radius,
                    path: None,
                },
            )?;
        }
        let has_boxes = el.child_elements().any(|c| {
            let name = c.value().name();
            let css = style::rules(c);
            !blocked(name)
                && (block(name)
                    || matches!(name, "img" | "svg" | "hr")
                    || matches!(css.get("position"), Some(&"absolute" | &"fixed")))
        });
        if has_boxes || svg && tag == "g" {
            self.children(el, &ctx)?;
        } else {
            let mut runs = Vec::new();
            collect_runs(el, &ctx.text, &mut runs);
            if runs.iter().any(|r| !r.text.trim().is_empty()) {
                if tag == "text" && svg {
                    ctx.matrix = ctx.matrix.compose(Affine::translation(0., -ctx.text.size));
                    self.report.warn("SVG text baseline was approximated.");
                }
                let list = if tag == "li" {
                    Some(
                        if el
                            .parent_element()
                            .is_some_and(|p| p.value().name() == "ol")
                        {
                            "number"
                        } else {
                            "bullet"
                        },
                    )
                } else {
                    None
                };
                self.push(
                    &ctx,
                    frame,
                    LayerContent::Text {
                        runs,
                        style: ctx.text.clone(),
                        list,
                    },
                )?;
            }
        }
        Ok(())
    }
}
