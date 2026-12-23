//! Parses and validates every shader natively, so a typo never reaches a browser.
use instar_client::shaders;

#[test]
fn all_shaders_validate() {
    let mut bad = 0;
    for (name, src) in shaders::all() {
        let module = match naga::front::wgsl::parse_str(&src) {
            Ok(m) => m,
            Err(e) => {
                eprintln!("--- {name}\n{}", e.emit_to_string(&src));
                bad += 1;
                continue;
            }
        };
        let mut v = naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        );
        if let Err(e) = v.validate(&module) {
            eprintln!("--- {name}\n{}", e.emit_to_string(&src));
            bad += 1;
        }
    }
    assert_eq!(bad, 0, "{bad} shader(s) failed");
}
