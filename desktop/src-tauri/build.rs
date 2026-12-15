fn main() {
    // Rebuild when the shared scraper, prompt or console list change (they're compiled in with include_str!).
    println!("cargo:rerun-if-changed=../../shared/runtime");
    tauri_build::build()
}
