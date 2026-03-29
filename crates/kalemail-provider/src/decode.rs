/// Decode RFC 2047 MIME encoded-words in a string.
/// Handles both `=?charset?Q?...?=` (quoted-printable) and `=?charset?B?...?=` (base64).
pub fn decode_rfc2047(input: &str) -> String {
    let mut result = String::new();
    let mut remaining = input;

    while let Some(start) = remaining.find("=?") {
        // Add any text before the encoded word
        result.push_str(&remaining[..start]);

        let after_start = &remaining[start + 2..];

        // Find charset?encoding?text?=
        if let Some((decoded, consumed)) = try_decode_word(after_start) {
            result.push_str(&decoded);
            remaining = &remaining[start + 2 + consumed..];

            // Skip whitespace between adjacent encoded words (RFC 2047 section 6.2)
            let trimmed = remaining.trim_start_matches(|c: char| c == ' ' || c == '\t' || c == '\r' || c == '\n');
            if trimmed.starts_with("=?") {
                remaining = trimmed;
            }
        } else {
            // Not a valid encoded word, keep the =? literally
            result.push_str("=?");
            remaining = after_start;
        }
    }

    result.push_str(remaining);
    result
}

fn try_decode_word(s: &str) -> Option<(String, usize)> {
    // Format: charset?encoding?encoded_text?=
    let q1 = s.find('?')?;
    let charset = &s[..q1];

    let rest = &s[q1 + 1..];
    let q2 = rest.find('?')?;
    let encoding = &rest[..q2];

    let rest = &rest[q2 + 1..];
    let end = rest.find("?=")?;
    let encoded_text = &rest[..end];

    let total_consumed = q1 + 1 + q2 + 1 + end + 2; // up to and including ?=

    let bytes = match encoding.to_ascii_uppercase().as_str() {
        "Q" => decode_q(encoded_text),
        "B" => decode_b(encoded_text)?,
        _ => return None,
    };

    let decoded = decode_charset(charset, &bytes);
    Some((decoded, total_consumed))
}

fn decode_q(input: &str) -> Vec<u8> {
    let mut result = Vec::new();
    let bytes = input.as_bytes();
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'=' && i + 2 < bytes.len() {
            if let Ok(byte) = u8::from_str_radix(
                &input[i + 1..i + 3],
                16,
            ) {
                result.push(byte);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'_' {
            result.push(b' ');
        } else {
            result.push(bytes[i]);
        }
        i += 1;
    }

    result
}

fn decode_b(input: &str) -> Option<Vec<u8>> {
    // Simple base64 decode
    let input = input.trim();
    let mut result = Vec::new();

    let chars: Vec<u8> = input.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    let mut i = 0;

    while i < chars.len() {
        let chunk_end = (i + 4).min(chars.len());
        let chunk = &chars[i..chunk_end];
        if chunk.len() < 2 {
            break;
        }

        let mut sextet = [0u8; 4];
        let mut count = 0;
        for &c in chunk {
            if c == b'=' {
                break;
            }
            sextet[count] = b64_val(c)?;
            count += 1;
        }

        if count >= 2 {
            result.push((sextet[0] << 2) | (sextet[1] >> 4));
        }
        if count >= 3 {
            result.push((sextet[1] << 4) | (sextet[2] >> 2));
        }
        if count >= 4 {
            result.push((sextet[2] << 6) | sextet[3]);
        }

        i += 4;
    }

    Some(result)
}

fn b64_val(c: u8) -> Option<u8> {
    match c {
        b'A'..=b'Z' => Some(c - b'A'),
        b'a'..=b'z' => Some(c - b'a' + 26),
        b'0'..=b'9' => Some(c - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

fn decode_charset(charset: &str, bytes: &[u8]) -> String {
    match charset.to_lowercase().as_str() {
        "utf-8" | "utf8" => String::from_utf8_lossy(bytes).to_string(),
        "iso-8859-1" | "latin1" => bytes.iter().map(|&b| b as char).collect(),
        "us-ascii" | "ascii" => String::from_utf8_lossy(bytes).to_string(),
        _ => {
            // Try UTF-8 as fallback
            String::from_utf8_lossy(bytes).to_string()
        }
    }
}

/// Decode MIME quoted-printable body content (Content-Transfer-Encoding: quoted-printable).
/// Handles `=XX` hex encoding, `=\r\n` and `=\n` soft line breaks, and `=3D` for `=`.
pub fn decode_quoted_printable(input: &str) -> String {
    let mut bytes = Vec::new();
    let raw = input.as_bytes();
    let mut i = 0;

    while i < raw.len() {
        if raw[i] == b'=' {
            if i + 2 < raw.len() {
                // Soft line break: =\r\n or =\n
                if raw[i + 1] == b'\r' && i + 2 < raw.len() && raw[i + 2] == b'\n' {
                    i += 3;
                    continue;
                }
                if raw[i + 1] == b'\n' {
                    i += 2;
                    continue;
                }
                // Hex encoded byte
                let hex = &input[i + 1..i + 3];
                if let Ok(byte) = u8::from_str_radix(hex, 16) {
                    bytes.push(byte);
                    i += 3;
                    continue;
                }
            }
            // Trailing = at end of input (soft break with no newline)
            if i + 1 == raw.len() {
                i += 1;
                continue;
            }
            bytes.push(raw[i]);
            i += 1;
        } else {
            bytes.push(raw[i]);
            i += 1;
        }
    }

    String::from_utf8_lossy(&bytes).to_string()
}

/// Strip HTML tags and decode common entities, returning plain text.
pub fn strip_html(input: &str) -> String {
    let mut result = String::new();
    let mut in_tag = false;
    let mut chars = input.chars().peekable();

    while let Some(c) = chars.next() {
        if c == '<' {
            in_tag = true;
        } else if c == '>' {
            in_tag = false;
        } else if !in_tag {
            if c == '&' {
                // Collect entity
                let mut entity = String::new();
                for ec in chars.by_ref() {
                    if ec == ';' {
                        break;
                    }
                    entity.push(ec);
                    if entity.len() > 8 {
                        break;
                    }
                }
                match entity.as_str() {
                    "amp" => result.push('&'),
                    "lt" => result.push('<'),
                    "gt" => result.push('>'),
                    "quot" => result.push('"'),
                    "apos" => result.push('\''),
                    "nbsp" => result.push(' '),
                    _ => {
                        result.push('&');
                        result.push_str(&entity);
                    }
                }
            } else {
                result.push(c);
            }
        }
    }

    // Collapse whitespace
    let mut collapsed = String::new();
    let mut last_was_space = false;
    for c in result.chars() {
        if c.is_whitespace() {
            if !last_was_space {
                collapsed.push(' ');
                last_was_space = true;
            }
        } else {
            collapsed.push(c);
            last_was_space = false;
        }
    }

    collapsed.trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_q_encoding() {
        assert_eq!(
            decode_rfc2047("=?utf-8?q?=F0=9F=8D=8F_Groceries_budget_update?="),
            "\u{1F34F} Groceries budget update"
        );
    }

    #[test]
    fn decode_b_encoding() {
        assert_eq!(
            decode_rfc2047("=?utf-8?B?SGVsbG8gV29ybGQ=?="),
            "Hello World"
        );
    }

    #[test]
    fn passthrough_plain() {
        assert_eq!(decode_rfc2047("Hello World"), "Hello World");
    }

    #[test]
    fn mixed_encoded_and_plain() {
        assert_eq!(
            decode_rfc2047("Re: =?utf-8?q?Hello?="),
            "Re: Hello"
        );
    }

    #[test]
    fn decode_qp_body() {
        assert_eq!(
            decode_quoted_printable("Hi, I=E2=80=99ll be there"),
            "Hi, I\u{2019}ll be there"
        );
    }

    #[test]
    fn decode_qp_soft_break() {
        assert_eq!(
            decode_quoted_printable("hello=\r\nworld"),
            "helloworld"
        );
    }

    #[test]
    fn strip_html_basic() {
        assert_eq!(
            strip_html("<html><body><p>Hello</p></body></html>"),
            "Hello"
        );
    }

    #[test]
    fn strip_html_entities() {
        assert_eq!(strip_html("A &amp; B"), "A & B");
    }
}
