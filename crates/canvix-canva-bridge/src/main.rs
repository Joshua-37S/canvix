use canvix_canva_bridge::{ImportRequest, MAX_WIRE_BYTES, convert};
use serde_json::json;
use std::io::{self, Read};

fn main() -> io::Result<()> {
    let mut bytes = Vec::new();
    io::stdin()
        .take((MAX_WIRE_BYTES + 1) as u64)
        .read_to_end(&mut bytes)?;
    let reply = if bytes.len() > MAX_WIRE_BYTES {
        json!({"error": {"code": "limit", "message": "Clipboard request is too large."}})
    } else if let Ok(input) = serde_json::from_slice::<ImportRequest>(&bytes) {
        match convert(&input) {
            Ok(output) => json!({"output": output}),
            Err(error) => json!({"error": error}),
        }
    } else {
        json!({"error": {"code": "invalid", "message": "Invalid clipboard request."}})
    };
    serde_json::to_writer(io::stdout().lock(), &reply).map_err(io::Error::other)
}
