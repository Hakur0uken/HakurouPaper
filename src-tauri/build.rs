fn main() {
    if std::env::var_os("CARGO_CFG_WINDOWS").is_some()
        && std::env::var_os("CARGO_FEATURE_WPS_PANEL").is_some()
    {
        println!("cargo:rerun-if-changed=../scripts/companion-payload.cjs");
        let script =
            std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("companion.cjs");
        let status = std::process::Command::new("node")
            .arg("../scripts/companion-payload.cjs")
            .arg(script)
            .status()
            .expect("Node.js is required to package companion updates");
        assert!(status.success(), "Companion packaging failed");
    }
    tauri_build::build()
}
