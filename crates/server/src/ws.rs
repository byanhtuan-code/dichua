//! Just enough of RFC 6455: handshake, text frames, ping and close.

use std::io::{BufReader, Error, ErrorKind, Read, Write};
use std::net::TcpStream;

pub const MAX_FRAME: usize = 256 * 1024;

pub fn accept(mut s: &TcpStream, key: &str) -> std::io::Result<()> {
    let token = base64(&sha1(format!("{key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11").as_bytes()));
    s.write_all(
        format!("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {token}\r\n\r\n")
            .as_bytes(),
    )
}

pub fn send(mut s: &TcpStream, op: u8, data: &[u8]) -> std::io::Result<()> {
    let mut f = vec![0x80 | op];
    match data.len() {
        n if n < 126 => f.push(n as u8),
        n if n < 65536 => {
            f.push(126);
            f.extend_from_slice(&(n as u16).to_be_bytes());
        }
        n => {
            f.push(127);
            f.extend_from_slice(&(n as u64).to_be_bytes());
        }
    }
    f.extend_from_slice(data);
    s.write_all(&f)
}

/// Next whole text message; None when the peer closes.
pub fn read(s: &TcpStream, rd: &mut BufReader<TcpStream>) -> std::io::Result<Option<String>> {
    let mut msg: Vec<u8> = vec![];
    loop {
        let mut h = [0u8; 2];
        rd.read_exact(&mut h)?;
        let (fin, op, masked) = (h[0] & 0x80 != 0, h[0] & 15, h[1] & 0x80 != 0);
        let mut n = (h[1] & 127) as usize;
        if n == 126 {
            let mut b = [0u8; 2];
            rd.read_exact(&mut b)?;
            n = u16::from_be_bytes(b) as usize;
        } else if n == 127 {
            let mut b = [0u8; 8];
            rd.read_exact(&mut b)?;
            n = u64::from_be_bytes(b) as usize;
        }
        if !masked || n > MAX_FRAME || msg.len() + n > MAX_FRAME {
            return Err(Error::new(ErrorKind::InvalidData, "bad frame"));
        }
        let mut mask = [0u8; 4];
        rd.read_exact(&mut mask)?;
        let mut data = vec![0u8; n];
        rd.read_exact(&mut data)?;
        data.iter_mut().enumerate().for_each(|(i, b)| *b ^= mask[i & 3]);
        match op {
            0 | 1 => {
                msg.extend_from_slice(&data);
                if fin {
                    return String::from_utf8(msg).map(Some).map_err(|_| Error::new(ErrorKind::InvalidData, "not text"));
                }
            }
            8 => {
                let _ = send(s, 8, &[]);
                return Ok(None);
            }
            9 => send(s, 10, &data)?,
            10 => {}
            _ => return Err(Error::new(ErrorKind::InvalidData, "binary not expected")),
        }
    }
}

fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h: [u32; 5] = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0];
    let mut m = data.to_vec();
    m.push(0x80);
    while m.len() % 64 != 56 {
        m.push(0);
    }
    m.extend_from_slice(&((data.len() as u64) * 8).to_be_bytes());
    for c in m.chunks(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes(c[i * 4..i * 4 + 4].try_into().unwrap());
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let [mut a, mut b, mut cc, mut d, mut e] = h;
        for (i, wi) in w.iter().enumerate() {
            let (f, k) = match i / 20 {
                0 => ((b & cc) | (!b & d), 0x5A827999),
                1 => (b ^ cc ^ d, 0x6ED9EBA1),
                2 => ((b & cc) | (b & d) | (cc & d), 0x8F1BBCDC),
                _ => (b ^ cc ^ d, 0xCA62C1D6u32),
            };
            let t = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(*wi);
            (e, d, cc, b, a) = (d, cc, b.rotate_left(30), a, t);
        }
        for (x, y) in h.iter_mut().zip([a, b, cc, d, e]) {
            *x = x.wrapping_add(y);
        }
    }
    let mut out = [0; 20];
    for (i, v) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&v.to_be_bytes());
    }
    out
}

fn base64(d: &[u8]) -> String {
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::new();
    for c in d.chunks(3) {
        let v = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            s.push(if i <= c.len() { T[(v >> (18 - 6 * i)) as usize & 63] as char } else { '=' });
        }
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn handshake_token_matches_the_rfc_example() {
        let t = base64(&sha1(b"dGhlIHNhbXBsZSBub25jZQ==258EAFA5-E914-47DA-95CA-C5AB0DC85B11"));
        assert_eq!(t, "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
    }
}
