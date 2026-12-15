use crate::TrayPluginExt;

#[tauri::command]
#[specta::specta]
pub async fn set_tray_icon_visible(
    app: tauri::AppHandle<tauri::Wry>,
    visible: bool,
) -> Result<(), String> {
    // In dictation-only mode the main window starts hidden; hiding the tray
    // too would leave no way back in.
    let visible = visible || crate::is_dictation_mode();
    app.tray().set_visible(visible).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn set_dictation_mode(
    app: tauri::AppHandle<tauri::Wry>,
    enabled: bool,
) -> Result<(), String> {
    app.tray()
        .set_dictation_mode(enabled)
        .map_err(|e| e.to_string())
}
