//! HTTPS on the same port. Browsers allow WebGPU only on https and localhost,
//! so without it nobody else on the network could open the game. The
//! certificate is made here on first use; browsers point that out once.

use rcgen::{CertificateParams, DnType, ExtendedKeyUsagePurpose, KeyPair};
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use rustls::{ServerConfig, ServerConnection};
use std::collections::BTreeMap;
use std::error::Error;
use std::fs;
use std::io::{self, ErrorKind, Read, Write};
use std::net::{IpAddr, Shutdown, TcpStream, UdpSocket};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

/// Our address on the local network. Nothing is sent to find it out.
pub fn lan_ip() -> Option<IpAddr> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:9").ok()?;
    s.local_addr().ok().map(|a| a.ip()).filter(|i| !i.is_unspecified() && !i.is_loopback())
}

/// Uses `cert.pem` and `key.pem` in `dir`. Without a `names.txt` beside them
/// they are somebody's own and stay untouched.
pub fn config(dir: &Path, names: &[String]) -> Result<Arc<ServerConfig>, Box<dyn Error>> {
    let (cert, key, known) = (dir.join("cert.pem"), dir.join("key.pem"), dir.join("names.txt"));
    let list = names.join("\n");
    let own = cert.is_file() && key.is_file() && !known.exists();
    let days = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs() as i64 / 86_400;
    let fresh = || {
        let age = fs::metadata(&cert).and_then(|m| m.modified()).ok()?.elapsed().ok()?;
        (fs::read_to_string(&known).ok()? == list && key.is_file() && age.as_secs() < 300 * 86_400).then_some(())
    };
    if !own && fresh().is_none() {
        fs::create_dir_all(dir)?;
        let mut p = CertificateParams::new(names.to_vec())?;
        p.distinguished_name.push(DnType::CommonName, "INSTAR");
        p.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];
        let (from, to) = (date(days - 1), date(days + 365));
        p.not_before = rcgen::date_time_ymd(from.0, from.1, from.2);
        p.not_after = rcgen::date_time_ymd(to.0, to.1, to.2);
        let pair = KeyPair::generate()?;
        fs::write(&cert, p.self_signed(&pair)?.pem())?;
        fs::write(&key, pair.serialize_pem())?;
        fs::write(&known, list)?;
    }
    // No post-quantum key exchange in there; a game at home can do without.
    #[allow(deprecated)]
    let maths = rustls::crypto::ring::default_provider();
    let chain = CertificateDer::pem_file_iter(&cert)?.collect::<Result<Vec<_>, _>>()?;
    let c = ServerConfig::builder_with_provider(Arc::new(maths))
        .with_safe_default_protocol_versions()?
        .with_no_client_auth()
        .with_single_cert(chain, PrivateKeyDer::from_pem_file(&key)?)?;
    Ok(Arc::new(c))
}

/// Year, month and day of a day counted from 1970.
fn date(days: i64) -> (i32, u8, u8) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (d, m) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    ((yoe + era * 400 + (m <= 2) as i64) as i32, m as u8, d as u8)
}

/// Who is behind the connections that `relay` passes on to ourselves, by its port.
static BEHIND: Mutex<BTreeMap<u16, IpAddr>> = Mutex::new(BTreeMap::new());

/// The address at the other end, also of what came in over https.
pub fn whose(s: &TcpStream) -> Option<IpAddr> {
    let a = s.peer_addr().ok()?;
    let behind = BEHIND.lock().ok()?.get(&a.port()).copied();
    Some(behind.filter(|_| a.ip().is_loopback()).unwrap_or(a.ip()))
}

/// Is the first thing said here a TLS greeting?
pub fn greets(s: &TcpStream) -> bool {
    let mut b = [0u8; 1];
    matches!(s.peek(&mut b), Ok(1)) && b[0] == 0x16
}

/// Unwrap a secure connection and pass it on to our own plain port.
pub fn relay(mut tcp: TcpStream, conf: Arc<ServerConfig>, port: u16) -> io::Result<()> {
    let bad = |e: rustls::Error| io::Error::new(ErrorKind::InvalidData, e);
    let conn = Arc::new(Mutex::new(ServerConnection::new(conf).map_err(bad)?));
    let mut plain = TcpStream::connect(("127.0.0.1", port))?;
    plain.set_nodelay(true)?;
    let ours = plain.local_addr()?.port();
    BEHIND.lock().unwrap().insert(ours, tcp.peer_addr()?.ip());
    let (c2, mut from, mut to) = (conn.clone(), plain.try_clone()?, tcp.try_clone()?);
    let back = std::thread::spawn(move || {
        let mut buf = vec![0u8; 32 * 1024];
        loop {
            let n = from.read(&mut buf).unwrap_or(0);
            let Ok(mut c) = c2.lock() else { break };
            if n == 0 {
                c.send_close_notify();
            } else if c.writer().write_all(&buf[..n]).is_err() {
                break;
            }
            let sent = flush(&mut c, &mut to);
            if n == 0 || sent.is_err() {
                break;
            }
        }
        let _ = to.shutdown(Shutdown::Both);
    });
    let mut raw = vec![0u8; 32 * 1024];
    let mut clear = vec![];
    let done = loop {
        let n = match tcp.read(&mut raw) {
            Ok(0) => break Ok(()),
            Ok(n) => n,
            Err(e) => break Err(e),
        };
        clear.clear();
        let read = (|| {
            let mut c = conn.lock().map_err(|_| io::Error::from(ErrorKind::Other))?;
            let mut part = &raw[..n];
            while !part.is_empty() {
                c.read_tls(&mut part)?;
                let state = c.process_new_packets();
                if let Err(e) = state {
                    let _ = flush(&mut c, &mut tcp);
                    return Err(bad(e));
                }
                match c.reader().read_to_end(&mut clear) {
                    Err(e) if e.kind() != ErrorKind::WouldBlock => return Err(e),
                    _ => {}
                }
            }
            flush(&mut c, &mut tcp)
        })();
        if let Err(e) = read.and_then(|_| plain.write_all(&clear)) {
            break Err(e);
        }
    };
    let _ = plain.shutdown(Shutdown::Both);
    let _ = tcp.shutdown(Shutdown::Both);
    let _ = back.join();
    BEHIND.lock().unwrap().remove(&ours);
    done
}

fn flush(c: &mut ServerConnection, to: &mut TcpStream) -> io::Result<()> {
    while c.wants_write() {
        c.write_tls(to)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn days_become_dates() {
        assert_eq!(date(0), (1970, 1, 1));
        assert_eq!(date(11_016), (2000, 2, 29));
        assert_eq!(date(20_809), (2026, 12, 22));
    }

    #[test]
    fn makes_a_certificate_once() {
        let dir = std::env::temp_dir().join(format!("instar-tls-{}", std::process::id()));
        let names = ["localhost".to_string(), "192.168.1.5".to_string()];
        config(&dir, &names).unwrap();
        let first = fs::read(dir.join("cert.pem")).unwrap();
        config(&dir, &names).unwrap();
        assert_eq!(first, fs::read(dir.join("cert.pem")).unwrap());
        config(&dir, &names[..1]).unwrap();
        assert_ne!(first, fs::read(dir.join("cert.pem")).unwrap());
        fs::remove_dir_all(&dir).unwrap();
    }
}
