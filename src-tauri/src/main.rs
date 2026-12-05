// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Err(err) = shunyadb_app_lib::run() {
        tracing::error!(error = %err, "ShunyaDB terminated with error");
        std::process::exit(1);
    }
}
