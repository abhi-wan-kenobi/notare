use tauri::{
    AppHandle, Emitter, Result,
    menu::{MenuItem, MenuItemKind},
};

use super::MenuItemHandler;

/// Global event the main window turns into an `app_mode` setting change.
/// The setting lives in the app database, so the webview owns the write.
pub const APP_MODE_REQUESTED_EVENT: &str = "tray-app-mode-requested";

pub struct TrayMode;

impl TrayMode {
    fn label() -> &'static str {
        if crate::is_dictation_mode() {
            "Use full Notare"
        } else {
            "Use dictation only"
        }
    }
}

impl MenuItemHandler for TrayMode {
    const ID: &'static str = "hypr_tray_mode";

    fn build(app: &AppHandle<tauri::Wry>) -> Result<MenuItemKind<tauri::Wry>> {
        let item = MenuItem::with_id(app, Self::ID, Self::label(), true, None::<&str>)?;
        Ok(MenuItemKind::MenuItem(item))
    }

    fn handle(app: &AppHandle<tauri::Wry>) {
        use tauri_plugin_windows::{AppWindow, WindowsPluginExt};

        let target = if crate::is_dictation_mode() {
            "full"
        } else {
            "dictation"
        };
        // Leaving dictation-only should land the user in the app they asked
        // for; the hidden main window renders the full shell once it applies.
        if target == "full" {
            let _ = app.windows().show(AppWindow::Main);
        }
        if let Err(error) = app.emit_to("main", APP_MODE_REQUESTED_EVENT, target) {
            tracing::warn!("failed_emit_app_mode_request: {error}");
        }
    }
}
