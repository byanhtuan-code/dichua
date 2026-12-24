//! Serves the game and introduces players to each other.
//!
//!     instar-server [--port 8790] [--lan] [--bind 0.0.0.0] [--root web] [--tls build/tls]
//!
//! Static files, plus a WebSocket at `/signal` that hands out room codes and
//! relays WebRTC offers and answers. No game traffic passes through here:
//! once two browsers are connected the server may as well be switched off.
//! With `--lan` the same port also speaks https for others on the network.

mod signal;
mod tls;
mod ws;

use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

fn main() {
    let mut port = 8790u16;
    let mut lan = false;
    let mut root = PathBuf::from("web");
    let mut keys = None;
    let mut bind = None;
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--port" => port = args.next().and_then(|v| v.parse().ok()).unwrap_or(port),
            "--lan" => lan = true,
            "--bind" => bind = args.next(),
            "--root" => root = args.next().map(PathBuf::from).unwrap_or(root),
            "--tls" => keys = args.next().map(PathBuf::from),
            _ => {
                println!("usage: instar-server [--port 8790] [--lan] [--bind 0.0.0.0] [--root web] [--tls build/tls]");
                return;
            }
        }
    }
    if let Ok(p) = std::env::var("PORT") {
        port = p.parse().unwrap_or(port);
    }
    let Some(root) = locate(&root) else {
        eprintln!("There is no game in \"{}\". Build it with tools/build.sh, or say where it is with --root.", root.display());
        std::process::exit(1);
    };
    let keys = keys.unwrap_or_else(|| root.parent().unwrap_or(Path::new("")).join("build/tls"));
    let host = bind.unwrap_or(if lan { "0.0.0.0" } else { "127.0.0.1" }.to_string());
    let listener = match TcpListener::bind((host.as_str(), port)) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("cannot listen on {host}:{port}: {e}");
            std::process::exit(1);
        }
    };
    println!("INSTAR is at http://localhost:{port}/");
    let mut at = None;
    let mut secure = None;
    if lan {
        let ip = tls::lan_ip().map(|i| i.to_string());
        let names: Vec<String> = ["localhost".to_string()].into_iter().chain(ip.clone()).collect();
        match tls::config(&keys, &names) {
            Ok(c) => {
                at = ip.map(|i| format!("https://{i}:{port}/"));
                secure = Some(c);
                if let Some(a) = &at {
                    println!("Others on this network open {a}");
                    println!("Their browser warns once, because the certificate was made on this computer:");
                    println!("choose \"Advanced\" and go on to the page.");
                }
            }
            Err(e) => eprintln!("no https for the network: {e}"),
        }
    }
    let site = Arc::new(Site { root, hub: Arc::new(signal::Hub::new(at)), secure: secure.is_some() });
    for s in listener.incoming().flatten() {
        let (site, secure) = (site.clone(), secure.clone());
        std::thread::spawn(move || {
            let _ = s.set_read_timeout(Some(Duration::from_secs(30)));
            match secure {
                Some(c) if tls::greets(&s) => {
                    let _ = s.set_read_timeout(None);
                    let _ = s.set_nodelay(true);
                    let _ = tls::relay(s, c, port);
                }
                _ => {
                    let _ = serve(s, &site);
                }
            }
        });
    }
}

/// The folder with the game, from where we were started or from where this program lies.
fn locate(root: &Path) -> Option<PathBuf> {
    let here = [PathBuf::new()].into_iter();
    let ours = std::env::current_exe().ok();
    here.chain(ours.iter().flat_map(|e| e.ancestors().skip(1)).map(PathBuf::from))
        .map(|d| d.join(root))
        .find(|d| d.join("index.html").is_file() && d.join("pkg/instar_bg.wasm").is_file())
}

struct Site {
    root: PathBuf,
    hub: Arc<signal::Hub>,
    /// Whether strangers can be sent to https.
    secure: bool,
}

fn serve(stream: TcpStream, site: &Site) -> std::io::Result<()> {
    stream.set_nodelay(true)?;
    stream.set_read_timeout(Some(Duration::from_secs(30)))?;
    // What came in over https arrives here from ourselves.
    let bare = site.secure && !stream.peer_addr()?.ip().is_loopback();
    let mut rd = BufReader::new(stream.try_clone()?);
    // Keep-alive: one request after another.
    loop {
        let mut line = String::new();
        if rd.by_ref().take(8192).read_line(&mut line)? == 0 {
            return Ok(());
        }
        let mut parts = line.split_whitespace();
        let (method, target) = (parts.next().unwrap_or("").to_string(), parts.next().unwrap_or("/").to_string());
        let (mut key, mut gzip, mut body, mut host, mut direct) = (None, false, 0usize, String::new(), true);
        for _ in 0..100 {
            let mut h = String::new();
            if rd.by_ref().take(8192).read_line(&mut h)? == 0 {
                return Ok(());
            }
            let h = h.trim_end();
            if h.is_empty() {
                break;
            }
            if let Some((k, v)) = h.split_once(':') {
                match k.to_ascii_lowercase().as_str() {
                    "sec-websocket-key" => key = Some(v.trim().to_string()),
                    "host" => host = v.trim().to_string(),
                    "accept-encoding" => gzip = v.contains("gzip"),
                    "content-length" => body = v.trim().parse().unwrap_or(0),
                    "x-forwarded-for" | "forwarded" => direct = false,
                    _ => {}
                }
            }
        }
        if body > 0 {
            std::io::copy(&mut rd.by_ref().take(body as u64), &mut std::io::sink())?;
        }
        let path = target.split(['?', '#']).next().unwrap_or("/");
        if path == "/signal" {
            let Some(key) = key else {
                return reply(&stream, "426 Upgrade Required", "text/plain", b"WebSocket only", &[]);
            };
            ws::accept(&stream, &key)?;
            stream.set_read_timeout(Some(Duration::from_secs(75)))?;
            return site.hub.talk(stream, rd, direct);
        }
        if method != "GET" && method != "HEAD" {
            reply(&stream, "405 Method Not Allowed", "text/plain", b"", &[])?;
            continue;
        }
        if bare && host.bytes().all(|b| b.is_ascii_alphanumeric() || b".-:[]".contains(&b)) {
            let to = format!("Location: https://{host}/");
            reply(&stream, "307 Temporary Redirect", "text/plain", b"This way, please.", &[&to])?;
            continue;
        }
        match find(&site.root, path) {
            Some(f) => {
                let kind = mime(&f);
                let packed = PathBuf::from(format!("{}.gz", f.display()));
                let (data, enc) = match gzip.then(|| fs::read(&packed)).and_then(Result::ok) {
                    // A stale .gz must never win over a fresh build.
                    Some(d) if newer(&packed, &f) => (d, true),
                    _ => (fs::read(&f)?, false),
                };
                let mut extra: Vec<&str> = Vec::new();
                if enc { extra.push("Content-Encoding: gzip"); }
                if path.starts_with("/assets/") { extra.push("Cache-Control: public, max-age=604800"); }
                reply(&stream, "200 OK", kind, if method == "HEAD" { b"" } else { &data }, &extra)?;
            }
            None => reply(&stream, "404 Not Found", "text/plain", b"Nothing under this leaf.", &[])?,
        }
    }
}

fn newer(a: &Path, b: &Path) -> bool {
    let t = |p: &Path| fs::metadata(p).and_then(|m| m.modified()).ok();
    t(a) >= t(b)
}

fn reply(mut s: &TcpStream, status: &str, kind: &str, body: &[u8], extra: &[&str]) -> std::io::Result<()> {
    let cache = if extra.iter().any(|e| e.starts_with("Cache-Control:")) { "" } else { "Cache-Control: no-store, no-cache, must-revalidate\r\n" };
    let mut h = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\n{cache}X-Content-Type-Options: nosniff\r\n",
        body.len()
    );
    for e in extra {
        h.push_str(e);
        h.push_str("\r\n");
    }
    h.push_str("\r\n");
    s.write_all(h.as_bytes())?;
    s.write_all(body)
}

/// Resolve a URL path strictly inside the root.
fn find(root: &Path, url: &str) -> Option<PathBuf> {
    let clean = percent(url.trim_start_matches('/'))?;
    let rel = Path::new(&clean);
    if rel.components().any(|c| !matches!(c, Component::Normal(_))) {
        return None;
    }
    let mut p = root.join(rel);
    if p.is_dir() {
        p.push("index.html");
    }
    p.is_file().then_some(p)
}

fn percent(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            out.push(u8::from_str_radix(s.get(i + 1..i + 3)?, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok().filter(|s| !s.contains('\0') && !s.contains('\\') && !s.contains(':'))
}

fn mime(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "wasm" => "application/wasm",
        "avif" => "image/avif",
        "webp" => "image/webp",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "ogg" | "opus" => "audio/ogg",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "txt" | "md" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_stay_inside_the_root() {
        let r = Path::new(env!("CARGO_MANIFEST_DIR"));
        assert!(find(r, "/Cargo.toml").is_some());
        for bad in ["/../net/Cargo.toml", "/%2e%2e/net/Cargo.toml", "/..%5cnet%5cCargo.toml", "/C:/Windows/win.ini", "/src/../../net/Cargo.toml", "//etc/passwd"] {
            assert!(find(r, bad).is_none(), "{bad}");
        }
    }
}
