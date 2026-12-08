use crate::{Affine, Bounds, TextStyle};
use scraper::ElementRef;
use std::collections::BTreeMap;

pub(crate) type Style<'a> = BTreeMap<String, &'a str>;

pub(crate) fn rules(el: ElementRef<'_>) -> Style<'_> {
    el.attr("style")
        .unwrap_or("")
        .split(';')
        .filter_map(|part| {
            let (key, value) = part.split_once(':')?;
            Some((
                key.trim().to_ascii_lowercase(),
                value.trim().trim_end_matches("!important").trim(),
            ))
        })
        .collect()
}

pub(crate) fn scalar(input: &str) -> Option<f64> {
    let input = input.trim();
    let number = input
        .strip_suffix("px")
        .unwrap_or(input)
        .parse::<f64>()
        .ok()?;
    (number.is_finite() && number.abs() <= 50_000.).then_some(number)
}

pub(crate) fn dimension(input: &str, total: f64) -> Option<f64> {
    if let Some(percent) = input.trim().strip_suffix('%') {
        return scalar(percent).map(|p| p * total / 100.);
    }
    scalar(input)
}

pub(crate) fn num(s: &Style<'_>, key: &str, total: f64) -> Option<f64> {
    s.get(key).and_then(|v| dimension(v, total))
}

pub(crate) fn colour(value: &str) -> Option<String> {
    let value = value.trim();
    if let Some(hex) = value.strip_prefix('#') {
        return ([3, 4, 6, 8].contains(&hex.len()) && hex.bytes().all(|b| b.is_ascii_hexdigit()))
            .then(|| value.into());
    }
    let lowered = value.to_ascii_lowercase();
    if [
        "transparent",
        "black",
        "white",
        "red",
        "green",
        "blue",
        "purple",
        "yellow",
        "orange",
        "pink",
        "gray",
        "grey",
        "navy",
        "teal",
        "silver",
        "lime",
        "maroon",
        "aqua",
        "fuchsia",
        "rebeccapurple",
        "none",
    ]
    .contains(&lowered.as_str())
    {
        return Some(if lowered == "none" {
            "transparent".into()
        } else {
            lowered
        });
    }
    let (function, args) = lowered.split_once('(')?;
    let args = args.strip_suffix(')')?;
    if ["rgb", "rgba", "hsl", "hsla"].contains(&function)
        && !args.is_empty()
        && args.len() <= 80
        && args
            .bytes()
            .all(|b| b.is_ascii_digit() || b" ,.%-+/".contains(&b))
    {
        return Some(lowered);
    }
    None
}

pub(crate) fn property_colour(s: &Style<'_>, property: &str) -> Option<String> {
    s.get(property).and_then(|v| colour(v))
}

pub(crate) fn text_style(el: ElementRef<'_>, s: &Style<'_>, inherited: &TextStyle) -> TextStyle {
    let mut style = inherited.clone();
    match el.value().name() {
        "b" | "strong" | "th" => style.bold = true,
        "i" | "em" => style.italic = true,
        "u" => style.underline = true,
        "s" | "del" | "strike" => style.strike = true,
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
            style.bold = true;
            style.size = match el.value().name() {
                "h1" => 32.,
                "h2" => 26.,
                "h3" => 22.,
                _ => 18.,
            };
        }
        _ => {}
    }
    if let Some(size) =
        num(s, "font-size", style.size).or_else(|| el.attr("font-size").and_then(scalar))
    {
        style.size = size.clamp(1., 512.);
    }
    if let Some(family) = s
        .get("font-family")
        .copied()
        .or_else(|| el.attr("font-family"))
    {
        style.family = family
            .split(',')
            .next()
            .unwrap_or("Arial")
            .trim()
            .trim_matches(['\'', '"'])
            .chars()
            .take(100)
            .collect();
    }
    if let Some(col) = property_colour(s, "color").or_else(|| el.attr("fill").and_then(colour)) {
        style.colour = col;
    }
    if let Some(weight) = s
        .get("font-weight")
        .copied()
        .or_else(|| el.attr("font-weight"))
    {
        style.bold =
            matches!(weight, "bold" | "bolder") || scalar(weight).is_some_and(|n| n >= 600.);
    }
    if let Some(italic) = s.get("font-style") {
        style.italic = matches!(*italic, "italic" | "oblique");
    }
    if let Some(decoration) = s
        .get("text-decoration")
        .or_else(|| s.get("text-decoration-line"))
    {
        style.underline = decoration.contains("underline");
        style.strike = decoration.contains("line-through");
    }
    if let Some(align) = s
        .get("text-align")
        .filter(|a| matches!(**a, "left" | "center" | "right"))
    {
        style.align = (*align).into();
    }
    style
}

fn angle(input: &str, svg: bool) -> Option<f64> {
    if let Some(v) = input.strip_suffix("deg") {
        return scalar(v);
    }
    if let Some(v) = input.strip_suffix("rad") {
        return scalar(v).map(f64::to_degrees);
    }
    if let Some(v) = input.strip_suffix("turn") {
        return scalar(v).map(|v| v * 360.);
    }
    scalar(input).filter(|a| svg || *a == 0.)
}

pub(crate) fn transforms(mut text: &str, bounds: Bounds, svg: bool) -> Option<Affine> {
    let mut result = Affine::IDENTITY;
    if text.trim() == "none" {
        return Some(result);
    }
    for _ in 0..16 {
        text = text.trim().trim_start_matches(',').trim();
        if text.is_empty() {
            return Some(result);
        }
        let (name, rest) = text.split_once('(')?;
        let (args, tail) = rest.split_once(')')?;
        let args: Vec<_> = args
            .split(|c: char| c.is_whitespace() || c == ',')
            .filter(|s| !s.is_empty())
            .collect();
        let matrix = match (name.trim().to_ascii_lowercase().as_str(), args.as_slice()) {
            ("matrix", [a, b, c, d, x, y]) => Affine([
                scalar(a)?,
                scalar(b)?,
                scalar(c)?,
                scalar(d)?,
                scalar(x)?,
                scalar(y)?,
            ]),
            ("translate", [x]) | ("translatex", [x]) => {
                Affine::translation(dimension(x, bounds.width)?, 0.)
            }
            ("translatey", [y]) => Affine::translation(0., dimension(y, bounds.height)?),
            ("translate", [x, y]) => {
                Affine::translation(dimension(x, bounds.width)?, dimension(y, bounds.height)?)
            }
            ("scale", [s]) => Affine::scale(scalar(s)?, scalar(s)?),
            ("scale", [x, y]) => Affine::scale(scalar(x)?, scalar(y)?),
            ("scalex", [x]) => Affine::scale(scalar(x)?, 1.),
            ("scaley", [y]) => Affine::scale(1., scalar(y)?),
            ("rotate", [a]) => Affine::rotation(angle(a, svg)?),
            ("rotate", [a, x, y]) if svg => Affine::translation(scalar(x)?, scalar(y)?)
                .compose(Affine::rotation(angle(a, svg)?))
                .compose(Affine::translation(-scalar(x)?, -scalar(y)?)),
            ("skewx", [a]) => Affine([1., 0., angle(a, svg)?.to_radians().tan(), 1., 0., 0.]),
            ("skewy", [a]) => Affine([1., angle(a, svg)?.to_radians().tan(), 0., 1., 0., 0.]),
            _ => return None,
        };
        result = result.compose(matrix);
        text = tail;
    }
    text.trim().is_empty().then_some(result)
}

pub(crate) fn origin(style: &Style<'_>, b: Bounds) -> (f64, f64) {
    let mut args = style
        .get("transform-origin")
        .copied()
        .unwrap_or("50% 50%")
        .split_whitespace();
    let resolve = |value: &str, total: f64| match value {
        "left" | "top" => 0.,
        "right" | "bottom" => total,
        "center" => total / 2.,
        _ => dimension(value, total).unwrap_or(total / 2.),
    };
    let first = args.next().unwrap_or("center");
    let second = args.next().unwrap_or("center");
    if matches!(first, "top" | "bottom") || matches!(second, "left" | "right") {
        (resolve(second, b.width), resolve(first, b.height))
    } else {
        (resolve(first, b.width), resolve(second, b.height))
    }
}
