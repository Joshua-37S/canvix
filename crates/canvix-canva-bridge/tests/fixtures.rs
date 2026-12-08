use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use canvix_canva_bridge::{Format, ImportRequest, LayerContent, convert, parse};
use serde_json::json;

fn html(input: &str) -> ImportRequest {
    ImportRequest {
        format: Format::Html,
        input: input.into(),
        allow_raster_fallback: false,
    }
}

fn capture(input: String) -> ImportRequest {
    ImportRequest {
        format: Format::Capture,
        input,
        allow_raster_fallback: false,
    }
}

#[test]
fn positioned_html_preserves_rounding_paint_order_and_nested_rotation() {
    let result=convert(&html(r##"
        <div style="position:absolute;left:20px;top:30px;width:400px;height:250px;transform-origin:top left;transform:rotate(90deg)">
          <p style="position:absolute;top:12px;left:10px;z-index:2;width:200px;font-family:Inter">Edited <b>text</b></p>
          <div style="position:absolute;top:12px;left:10px;z-index:1;width:200px;height:80px;background:#e2d8ff;border:2px solid #171717;border-radius:12px"></div>
        </div>"##)).unwrap();
    assert_eq!(result.report.converted, 2);
    assert_eq!(result.elements[0]["type"], "rect");
    assert_eq!(result.elements[0]["cornerRadius"], 12.);
    let text = &result.elements[1];
    assert_eq!(text["text"], "Edited text");
    assert!((text["rotation"].as_f64().unwrap() - 90.).abs() < 0.0001);
    assert!((text["x"].as_f64().unwrap() - 8.).abs() < 0.0001);
    assert!((text["y"].as_f64().unwrap() - 40.).abs() < 0.0001);
}

#[test]
fn base64_capture_spans_preserve_utf16_and_line_breaks() {
    let payload = json!({"capture":{"pages":[{"width":640,"height":360,"elements":[
        {"type":"text","text":"A😀\n中","runs":[{"startUtf16":1,"endUtf16":3,"bold":true},{"start":4,"end":5,"italic":true}]}
    ]}]}});
    let encoded = URL_SAFE_NO_PAD.encode(payload.to_string());
    let request = html(&format!("<!-- canva:{encoded} --><p>fallback</p>"));
    let (scene, _) = parse(&request).unwrap();
    let LayerContent::Text { runs, .. } = &scene.pages[0].layers[0].content else {
        panic!("Expected editable text");
    };
    assert_eq!(
        (
            runs[1].start_utf16,
            runs[1].end_utf16,
            runs[1].text.as_str()
        ),
        (1, 3, "😀")
    );
    assert_eq!(
        (
            runs[2].start_utf16,
            runs[2].end_utf16,
            runs[2].text.as_str()
        ),
        (3, 4, "\n")
    );
    let result = convert(&request).unwrap();
    assert_eq!(result.elements[0]["text"], "A😀\n中");
    assert_eq!(result.elements[0]["spans"][3]["italic"], true);
}

#[test]
fn inline_svg_projects_viewbox_rectangles_polygons_and_arrows() {
    let result = convert(&html(
        r##"<svg width="200" height="100" viewBox="0 0 100 50">
      <rect x="5" y="6" width="20" height="12" rx="2" fill="#ff0000"/>
      <line x1="10" y1="10" x2="25" y2="10" stroke="navy" marker-end="url(#end)"/>
      <polygon points="10,10 20,20 30,10" fill="teal"/>
    </svg>"##,
    ))
    .unwrap();
    assert_eq!(result.elements[0]["x"], 10.);
    assert_eq!(result.elements[0]["cornerRadius"], 4.);
    assert_eq!(result.elements[1]["width"], 30.);
    assert_eq!(result.elements[1]["arrowEnd"], true);
    assert_eq!(result.elements[2]["type"], "path");
}

#[test]
fn records_font_fallback_and_keeps_lists_and_simple_tables_editable() {
    let result=convert(&html(r#"<ol><li style="font-family:Imaginary Font">Item<br>continued</li></ol>
      <table style="width:200px;height:54px"><tr><th>One</th><th>Two</th></tr><tr><td>A</td><td>B</td></tr></table>"#)).unwrap();
    assert_eq!(result.elements[0]["text"], "Item\ncontinued");
    assert_eq!(result.elements[0]["listStyle"], "number");
    assert_eq!(result.report.font_fallbacks.len(), 1);
    assert_eq!(result.elements[1]["cells"][3]["text"], "B");
}

#[test]
fn external_or_unsafe_images_are_placeholders_with_no_fetchable_source() {
    let req=capture(json!({"elements":[
        {"type":"image","src":"https://example.test/photo","crop":{"x":1},"sha256":"a".repeat(64)},
        {"type":"image","src":"data:image/svg+xml;base64,PHN2Zy8+"},
        {"type":"image","src":"/api/media/cvx_sample-1"}
    ]}).to_string());
    let result = convert(&req).unwrap();
    assert_eq!(result.elements[0]["type"], "frame");
    assert_eq!(result.elements[0]["src"], "");
    assert_eq!(result.elements[1]["src"], "");
    assert_eq!(result.elements[2]["src"], "/api/media/cvx_sample-1");
    assert!(result.report.unsupported_count >= 3);
}

#[test]
fn retained_data_url_has_content_hash_in_scene() {
    let url = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
    let req = html(&format!("<img src=\"{url}\" width=\"20\" height=\"20\">"));
    let scene = serde_json::to_value(parse(&req).unwrap().0).unwrap();
    let embedded = &scene["pages"][0]["layers"][0]["content"]["asset"];
    assert_eq!(embedded["data_url"], url);
    assert_eq!(embedded["sha256"].as_str().unwrap().len(), 64);
    assert_eq!(convert(&req).unwrap().elements[0]["src"], url);
}

#[test]
fn metadata_fallback_skips_scripts_and_reports_unrepresentable_shear() {
    let mut req = html(
        r#"<div data-canva="unrecognised">
      <script>document.body.append('Never run')</script>
      <div style="position:absolute;width:20px;height:20px;background:red;transform:skewX(10deg)"></div>
      <p>Fallback is editable</p>
    </div>"#,
    );
    req.allow_raster_fallback = true;
    let result = convert(&req).unwrap();
    assert_eq!(result.elements.len(), 1);
    assert_eq!(result.elements[0]["text"], "Fallback is editable");
    assert!(result.report.unsupported_count >= 3);
    assert!(result.report.raster_warning.is_some());
}

#[test]
fn rejects_malformed_json_oversize_and_node_depth() {
    assert_eq!(
        convert(&capture("{broken".into())).unwrap_err().code,
        "invalid"
    );
    let large = " ".repeat(canvix_canva_bridge::MAX_INPUT_BYTES + 1);
    assert_eq!(convert(&html(&large)).unwrap_err().code, "limit");
    let deeply_nested = format!("{}<p>Deep</p>{}", "<div>".repeat(40), "</div>".repeat(40));
    assert_eq!(convert(&html(&deeply_nested)).unwrap_err().code, "limit");
    let too_many = "<b>x</b>".repeat(2_100);
    assert_eq!(convert(&html(&too_many)).unwrap_err().code, "limit");
}
