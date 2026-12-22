# Fontremover (Rust/WASM)

1. git clone https://github.com/sunbird-tools/sunbird
2. Copy this `fontremover` folder into `sunbird/plugins/`.
3. Add "fontremover" to `members` in `sunbird/plugins/Cargo.toml`.
4. With Node, rustup and binaryen (wasm-opt) installed, run in `sunbird/`:
   node web/tools/bundle-plugins.ts --out dist fontremover

The shipped .wasm was built with stable Rust 1.100.1 and opt-level 3 for this crate.
Tests: cargo test -p fontremover --target <your host triple>
