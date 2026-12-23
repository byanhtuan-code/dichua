//! Data channels dislike large messages, so big ones travel in pieces.

pub const PIECE: usize = 15_000;
const MOST: usize = 24 * 1024 * 1024;

const WHOLE: u8 = 0;
const MORE: u8 = 1;
const LAST: u8 = 2;

pub fn split(msg: &[u8]) -> Vec<Vec<u8>> {
    if msg.len() <= PIECE {
        let mut v = Vec::with_capacity(msg.len() + 1);
        v.push(WHOLE);
        v.extend_from_slice(msg);
        return vec![v];
    }
    let n = msg.len().div_ceil(PIECE);
    msg.chunks(PIECE)
        .enumerate()
        .map(|(i, c)| {
            let mut v = Vec::with_capacity(c.len() + 1);
            v.push(if i + 1 == n { LAST } else { MORE });
            v.extend_from_slice(c);
            v
        })
        .collect()
}

#[derive(Default)]
pub struct Joiner {
    buf: Vec<u8>,
}
impl Joiner {
    /// The complete message, once its last piece is in.
    pub fn feed(&mut self, piece: &[u8]) -> Result<Option<Vec<u8>>, ()> {
        let (tag, body) = piece.split_first().ok_or(())?;
        match *tag {
            WHOLE => Ok(Some(body.to_vec())),
            MORE | LAST => {
                if self.buf.len() + body.len() > MOST {
                    self.buf.clear();
                    return Err(());
                }
                self.buf.extend_from_slice(body);
                Ok((*tag == LAST).then(|| std::mem::take(&mut self.buf)))
            }
            _ => Err(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        for n in [0, 1, PIECE, PIECE + 1, PIECE * 3, 100_001] {
            let msg: Vec<u8> = (0..n).map(|i| (i * 7) as u8).collect();
            let mut j = Joiner::default();
            let mut got = None;
            for p in split(&msg) {
                assert!(got.is_none());
                got = j.feed(&p).unwrap();
            }
            assert_eq!(got.unwrap(), msg);
        }
        assert!(Joiner::default().feed(&[]).is_err());
        assert!(Joiner::default().feed(&[9, 1]).is_err());
    }
}
