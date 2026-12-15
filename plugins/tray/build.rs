const COMMANDS: &[&str] = &["set_tray_icon_visible", "set_dictation_mode"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
