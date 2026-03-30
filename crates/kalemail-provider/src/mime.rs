use base64::{engine::general_purpose::STANDARD, Engine};
use mail_parser::{MessageParser, MimeHeaders};

/// Extract an inline attachment by Content-ID from raw MIME bytes.
/// Returns a data URI string like `data:image/png;base64,...`
pub fn extract_cid_data(raw_mime: &[u8], content_id: &str) -> Option<String> {
    let parsed = MessageParser::default().parse(raw_mime)?;

    // Normalize: strip angle brackets if present
    let cid = content_id
        .trim_start_matches('<')
        .trim_end_matches('>');

    for part in parsed.parts.iter() {
        let part_cid = part.content_id();
        if let Some(part_cid) = part_cid {
            let normalized = part_cid
                .trim_start_matches('<')
                .trim_end_matches('>');
            if normalized == cid {
                let content_type = part
                    .content_type()
                    .map(|ct| {
                        if let Some(sub) = ct.subtype() {
                            format!("{}/{}", ct.ctype(), sub)
                        } else {
                            ct.ctype().to_string()
                        }
                    })
                    .unwrap_or_else(|| "application/octet-stream".to_string());

                let body = part.contents();
                if body.is_empty() {
                    continue;
                }
                let b64 = STANDARD.encode(body);
                return Some(format!("data:{};base64,{}", content_type, b64));
            }
        }
    }

    None
}
