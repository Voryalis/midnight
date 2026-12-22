#![forbid(unsafe_code)]
#[cfg(target_arch = "wasm32")]
mod browser;
pub mod plan;
pub mod slider;
