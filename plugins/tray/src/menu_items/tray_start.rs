use tauri::{
    AppHandle, Emitter, Result,
    menu::{MenuItem, MenuItemKind},
};

use super::MenuItemHandler;

/// Global event the main-window dictation host treats like an orb click.
pub const DICTATION_TOGGLE_EVENT: &str = "tray-dictation-toggle";

pub struct TrayStart;

impl TrayStart {
    fn label() -> &'static str {
        if crate::is_dictation_mode() {
            "Start or stop dictation"
        } else {
            "Start a new meeting"
        }
    }
}

impl MenuItemHandler for TrayStart {
    const ID: &'static str = "hypr_tray_start";

    fn build(app: &AppHandle<tauri::Wry>) -> Result<MenuItemKind<tauri::Wry>> {
        Ok(MenuItemKind::MenuItem(Self::build_with_disabled(
            app, false,
        )?))
    }

    fn handle(app: &AppHandle<tauri::Wry>) {
        use tauri_plugin_windows::{AppWindow, OpenTab, SessionsState, TabInput, WindowsPluginExt};
        use tauri_specta::Event;

        if crate::is_dictation_mode() {
            if let Err(error) = app.emit_to("main", DICTATION_TOGGLE_EVENT, ()) {
                tracing::warn!("failed_emit_dictation_toggle: {error}");
            }
            return;
        }

        if app.windows().show(AppWindow::Main).is_ok() {
            let event = OpenTab {
                tab: TabInput::Sessions {
                    id: "new".to_string(),
                    state: Some(SessionsState {
                        view: Default::default(),
                        auto_start: Some(true),
                    }),
                },
            };
            let _ = event.emit(app);
        }
    }
}

impl TrayStart {
    pub fn build_with_disabled(
        app: &AppHandle<tauri::Wry>,
        disabled: bool,
    ) -> Result<MenuItem<tauri::Wry>> {
        // A running meeting disables "start a meeting", never dictation.
        let enabled = !disabled || crate::is_dictation_mode();
        MenuItem::with_id(app, Self::ID, Self::label(), enabled, None::<&str>)
    }
}
