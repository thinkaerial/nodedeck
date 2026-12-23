/// Decodes a byte stream arriving in arbitrary chunks: a multi-byte character
/// split across two reads is held back until the rest arrives.
#[derive(Default)]
pub struct Utf8Stream(Vec<u8>);

impl Utf8Stream {
    pub fn push(&mut self, bytes: &[u8]) -> String {
        self.0.extend_from_slice(bytes);
        let keep = match std::str::from_utf8(&self.0) {
            Ok(_) => 0,
            Err(_) => incomplete_tail(&self.0),
        };
        let split = self.0.len() - keep;
        let text = String::from_utf8_lossy(&self.0[..split]).into_owned();
        self.0.drain(..split);
        text
    }
}

fn incomplete_tail(bytes: &[u8]) -> usize {
    for back in 1..=bytes.len().min(3) {
        let b = bytes[bytes.len() - back];
        if b & 0xC0 == 0x80 {
            continue;
        }
        let need = match b {
            0xC0..=0xDF => 2,
            0xE0..=0xEF => 3,
            0xF0..=0xF7 => 4,
            _ => 1,
        };
        return if need > back { back } else { 0 };
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joins_a_character_split_across_chunks() {
        let bytes = "a─b".as_bytes();
        let mut s = Utf8Stream::default();
        assert_eq!(s.push(&bytes[..2]), "a");
        assert_eq!(s.push(&bytes[2..]), "─b");
    }

    #[test]
    fn does_not_hold_back_invalid_bytes() {
        let mut s = Utf8Stream::default();
        assert_eq!(s.push(&[0xFF, b'x']), "\u{FFFD}x");
    }
}
