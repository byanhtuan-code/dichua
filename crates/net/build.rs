//! Players may only meet when they run exactly the same rules, so the rules'
//! source is fingerprinted into the handshake.

use std::path::Path;

fn main() {
    let dir = Path::new("../sim/src");
    println!("cargo:rerun-if-changed=../sim/src");
    let mut files: Vec<_> = std::fs::read_dir(dir).expect("sim sources").flatten().map(|e| e.path()).collect();
    files.sort();
    let mut h: u64 = 0xcbf29ce484222325;
    for f in files.iter().filter(|f| f.extension().is_some_and(|e| e == "rs")) {
        let text = std::fs::read(f).expect("readable source");
        // Line endings differ between checkouts and mean nothing.
        for b in text.iter().filter(|b| **b != b'\r') {
            h = (h ^ *b as u64).wrapping_mul(0x100000001b3);
        }
    }
    println!("cargo:rustc-env=INSTAR_RULES={h}");
}
