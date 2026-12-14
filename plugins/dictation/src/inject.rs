//! Text injection into the currently focused application (Windows/Linux/
//! macOS).
//!
//! How text reaches the focused app depends on the [`InjectionStrategy`],
//! resolved once per process:
//!
//! - **Enigo**: native Unicode input on Windows/macOS. On X11 prefer a
//!   single paste: XTest remaps keys per character and can silently lose
//!   Unicode text. Preserve an existing non-text clipboard by typing directly.
//! - **Wtype** (Linux/Wayland with the `wtype` binary on `PATH`): Wayland
//!   compositors don't implement XTEST, so enigo either errors or silently
//!   no-ops there. `wtype` speaks the `zwp_virtual_keyboard_v1` protocol and
//!   can both type text and send the Ctrl+V paste chord.
//! - **ClipboardOnly** (Linux/Wayland without `wtype`): synthetic input is
//!   impossible; every "injection" degrades to copying the text to the
//!   clipboard so the user can paste it themselves. The session copies once
//!   at the end, not once per phrase.

use std::time::Duration;

use enigo::{Direction, Enigo, Key, Keyboard, Settings};

use crate::error::Error;

/// How long the clipboard fallback waits between setting the clipboard and
/// sending Ctrl+V (lets the clipboard write settle), and between the paste and
/// restoring the previous contents (lets the target app read the clipboard).
const PRE_PASTE_DELAY: Duration = Duration::from_millis(20);
const POST_PASTE_DELAY: Duration = Duration::from_millis(300);

// Serialize the entire save/paste/restore operation with all other deliveries.
// Keep a handle alive on Linux: dropping the last X11 owner loses the copy.
static DELIVERY: std::sync::Mutex<()> = std::sync::Mutex::new(());
#[cfg(target_os = "linux")]
static OWNER: std::sync::OnceLock<arboard::Clipboard> = std::sync::OnceLock::new();

fn open_clipboard() -> Result<arboard::Clipboard, String> {
    let clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    #[cfg(target_os = "linux")]
    if OWNER.get().is_none()
        && let Ok(owner) = arboard::Clipboard::new()
    {
        let _ = OWNER.set(owner);
    }
    Ok(clipboard)
}

/// How dictated text reaches the focused app on this system.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InjectionStrategy {
    /// Synthetic input via enigo (Windows `SendInput` / macOS `CGEvent` /
    /// Linux X11 XTEST).
    Enigo,
    /// Wayland session with the `wtype` virtual-keyboard tool on `PATH`.
    Wtype,
    /// Wayland session without `wtype`: no synthetic input is possible, text
    /// can only be copied to the clipboard.
    ClipboardOnly,
}

impl InjectionStrategy {
    pub fn is_clipboard_only(self) -> bool {
        self == Self::ClipboardOnly
    }
}

/// The process-wide injection strategy, resolved on first use and cached
/// (session type and `PATH` don't change mid-run).
pub fn strategy() -> InjectionStrategy {
    #[cfg(not(target_os = "linux"))]
    {
        InjectionStrategy::Enigo
    }
    #[cfg(target_os = "linux")]
    {
        static STRATEGY: std::sync::OnceLock<InjectionStrategy> = std::sync::OnceLock::new();
        *STRATEGY.get_or_init(|| {
            let resolved = resolve_strategy(|key| std::env::var(key).ok(), wtype_on_path());
            tracing::info!(strategy = ?resolved, "resolved text-injection strategy");
            resolved
        })
    }
}

/// Pure strategy resolution, separated from process env / `PATH` lookup so it
/// is unit-testable. `env` returns the value of an environment variable,
/// `wtype_available` whether a `wtype` binary was found on `PATH`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn resolve_strategy(
    env: impl Fn(&str) -> Option<String>,
    wtype_available: bool,
) -> InjectionStrategy {
    if !is_wayland_session(&env) {
        return InjectionStrategy::Enigo;
    }
    if wtype_available {
        InjectionStrategy::Wtype
    } else {
        InjectionStrategy::ClipboardOnly
    }
}

/// Wayland detection: an explicit `XDG_SESSION_TYPE` wins; otherwise a set
/// `WAYLAND_DISPLAY` with no X11 `DISPLAY` to fall back on counts as Wayland.
/// (With both set - XWayland - enigo's XTEST path still works for the X11
/// server, so an explicit `XDG_SESSION_TYPE=wayland` is required to switch.)
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn is_wayland_session(env: &impl Fn(&str) -> Option<String>) -> bool {
    match env("XDG_SESSION_TYPE").as_deref() {
        Some(session_type) if session_type.eq_ignore_ascii_case("wayland") => true,
        Some(session_type) if session_type.eq_ignore_ascii_case("x11") => false,
        _ => {
            let wayland = env("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty());
            let x11 = env("DISPLAY").is_some_and(|v| !v.is_empty());
            wayland && !x11
        }
    }
}

/// Whether a `wtype` binary exists in any `PATH` directory.
#[cfg(target_os = "linux")]
fn wtype_on_path() -> bool {
    let Some(path) = std::env::var_os("PATH") else {
        return false;
    };
    std::env::split_paths(&path).any(|dir| dir.join("wtype").is_file())
}

/// Blocking: call from a blocking-safe context (`spawn_blocking` in the
/// session loop; commands go through the same path).
///
/// Under the `ClipboardOnly` strategy nothing can be typed - the text is
/// copied to the clipboard instead and `Ok` is returned; callers that need to
/// distinguish should check [`strategy()`] up front (the dictation session
/// does, and skips per-segment injection entirely).
pub fn type_text(text: &str) -> Result<(), Error> {
    if text.is_empty() {
        return Ok(());
    }

    match strategy() {
        InjectionStrategy::Enigo => {
            let _guard = DELIVERY.lock().unwrap_or_else(|e| e.into_inner());
            if cfg!(target_os = "linux") || text.contains(['\n', '\r', '\t']) {
                return paste_via_clipboard(text, true).map_err(Error::Inject);
            }
            // Never replay the entire phrase after a partial SendInput/CGEvent
            // failure. Only setup errors are safe to retry as a paste.
            match Enigo::new(&Settings::default()) {
                Ok(mut enigo) => enigo.text(text).map_err(|e| Error::Inject(e.to_string())),
                Err(_) => paste_via_clipboard(text, true).map_err(Error::Inject),
            }
        }
        InjectionStrategy::Wtype => wtype_text(text).map_err(|wtype_error| {
            // A failing wtype means the chord path would fail too; preserve
            // the text on the clipboard so nothing is lost, but report the
            // injection failure to the caller.
            tracing::warn!(error = %wtype_error, "wtype injection failed; copying to clipboard instead");
            if let Err(copy_error) = copy_text(text) {
                tracing::warn!(error = %copy_error, "clipboard copy after wtype failure also failed");
            }
            Error::Inject(format!("wtype injection failed ({wtype_error})"))
        }),
        InjectionStrategy::ClipboardOnly => {
            tracing::debug!("clipboard-only strategy: copying text instead of typing");
            copy_text(text)
        }
    }
}

/// Batch-paste delivery: put `text` on the clipboard and synthesize Ctrl+V.
/// Unlike the type-mode fallback, the previous clipboard contents are NOT
/// restored - the dictated text intentionally stays available for repeated
/// pastes. Blocking, like [`type_text`].
///
/// Under the `ClipboardOnly` strategy the paste chord cannot be synthesized;
/// this degrades to copy-only.
pub fn paste_text(text: &str) -> Result<(), Error> {
    if text.is_empty() {
        return Ok(());
    }
    if strategy().is_clipboard_only() {
        tracing::info!("clipboard-only strategy: copying without synthesizing a paste");
        return copy_text(text);
    }
    let _guard = DELIVERY.lock().unwrap_or_else(|e| e.into_inner());
    paste_via_clipboard(text, false).map_err(Error::Inject)
}

/// Put `text` on the clipboard without pasting (used to preserve a batch
/// transcript when the session died before a clean stop, and as the terminal
/// fallback under Wayland).
pub fn copy_text(text: &str) -> Result<(), Error> {
    if text.is_empty() {
        return Ok(());
    }
    let _guard = DELIVERY.lock().unwrap_or_else(|e| e.into_inner());
    open_clipboard()
        .map_err(Error::Inject)?
        .set_text(text)
        .map_err(|e| Error::Inject(e.to_string()))
}

fn type_direct(text: &str) -> Result<(), String> {
    if (cfg!(target_os = "linux") && !text.is_ascii()) || text.contains(['\n', '\r', '\t']) {
        return Err("cannot safely type over a non-text clipboard".into());
    }
    let mut enigo = Enigo::new(&Settings::default()).map_err(|e| e.to_string())?;
    enigo.text(text).map_err(|e| e.to_string())
}

/// Type `text` with `wtype`, feeding it through stdin (`wtype -`) so text
/// starting with `-` or containing anything argv-hostile is passed verbatim.
fn wtype_text(text: &str) -> Result<(), String> {
    use std::io::Write;
    use std::process::{Command, Stdio};

    let mut child = Command::new("wtype")
        .arg("-")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("failed to spawn wtype: {e}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(text.as_bytes())
            .map_err(|e| format!("failed to write text to wtype stdin: {e}"))?;
        // Drop closes the pipe so wtype sees EOF.
    }

    let output = child
        .wait_with_output()
        .map_err(|e| format!("failed to wait for wtype: {e}"))?;
    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!(
            "wtype exited with {}: {}",
            output.status,
            stderr.trim()
        ))
    }
}

/// Send the Ctrl+V chord with `wtype` (Wayland).
fn wtype_paste_chord() -> Result<(), String> {
    use std::process::Command;

    let output = Command::new("wtype")
        .args(["-M", "ctrl", "-k", "v", "-m", "ctrl"])
        .output()
        .map_err(|e| format!("failed to run wtype paste chord: {e}"))?;
    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!(
            "wtype paste chord exited with {}: {}",
            output.status,
            stderr.trim()
        ))
    }
}

#[cfg(target_os = "linux")]
fn x11_target() -> Result<(u32, bool, u32), String> {
    use x11rb::protocol::xproto::{AtomEnum, ConnectionExt};
    let (conn, _) = x11rb::connect(None).map_err(|e| e.to_string())?;
    let request = || -> Result<_, Box<dyn std::error::Error>> {
        let focus = conn.get_input_focus()?.reply()?.focus;
        if focus <= 1 {
            return Err("no focused X11 window".into());
        }
        let atom = conn.intern_atom(false, b"CLIPBOARD")?.reply()?.atom;
        let owner = conn.get_selection_owner(atom)?.reply()?.owner;
        let mut window = focus;
        for _ in 0..8 {
            let class = conn
                .get_property(false, window, AtomEnum::WM_CLASS, AtomEnum::STRING, 0, 256)?
                .reply()?;
            if !class.value.is_empty() {
                let terminal = class.value.split(|b| *b == 0).any(|s| {
                    matches!(
                        String::from_utf8_lossy(s).to_ascii_lowercase().as_str(),
                        "gnome-terminal-server"
                            | "gnome-terminal"
                            | "konsole"
                            | "alacritty"
                            | "kitty"
                            | "xfce4-terminal"
                            | "org.wezfurlong.wezterm"
                            | "org.gnome.console"
                            | "com.mitchellh.ghostty"
                            | "tilix"
                            | "terminator"
                            | "mate-terminal"
                    )
                });
                return Ok((focus, terminal, owner));
            }
            let tree = conn.query_tree(window)?.reply()?;
            if tree.parent == tree.root || tree.parent == 0 {
                break;
            }
            window = tree.parent;
        }
        Ok((focus, false, owner))
    };
    request().map_err(|e| e.to_string())
}

type SavedText = Option<(String, Option<String>)>;

fn restore_text(clipboard: &mut arboard::Clipboard, saved: SavedText) {
    let result = match saved {
        Some((previous, Some(html))) => clipboard.set_html(html, Some(previous)),
        Some((previous, None)) => clipboard.set_text(previous),
        None => clipboard.clear(),
    };
    if let Err(error) = result {
        tracing::warn!(%error, "failed to restore clipboard");
    }
}

// X11 Ctrl+V is asynchronous. Keep the selection until the destination has
// requested the bytes, not just TARGETS. A fixed delay can let a busy editor
// read the *next* phrase twice. Serve just the focused client, not history
// managers; its hidden request window shares the focused window's XID base.
#[cfg(target_os = "linux")]
fn paste_x11(
    text: &str,
    (focus, terminal, previous_owner): (u32, bool, u32),
    clipboard: &mut arboard::Clipboard,
    saved: SavedText,
) -> Result<(), Box<dyn std::error::Error>> {
    use x11rb::connection::Connection;
    use x11rb::protocol::{Event, xproto::*};
    use x11rb::wrapper::ConnectionExt as _;
    let (conn, screen) = x11rb::connect(None)?;
    let root = conn.setup().roots[screen].root;
    let owner = conn.generate_id()?;
    conn.create_window(
        0,
        owner,
        root,
        0,
        0,
        1,
        1,
        0,
        WindowClass::INPUT_ONLY,
        0,
        &CreateWindowAux::new(),
    )?
    .check()?;
    let atom = |name: &[u8]| -> Result<u32, Box<dyn std::error::Error>> {
        Ok(conn.intern_atom(false, name)?.reply()?.atom)
    };
    let selection = atom(b"CLIPBOARD")?;
    let targets = atom(b"TARGETS")?;
    let formats = [
        atom(b"UTF8_STRING")?,
        atom(b"text/plain;charset=utf-8")?,
        atom(b"text/plain")?,
        AtomEnum::STRING.into(),
    ];
    // ICCCM STRING is Latin-1, not UTF-8. Only advertise it for the common
    // ASCII subset; Unicode targets always receive the original UTF-8 bytes.
    let formats = if text.is_ascii() {
        &formats[..]
    } else {
        &formats[..3]
    };
    let current_owner = || -> Result<u32, Box<dyn std::error::Error>> {
        Ok(conn.get_selection_owner(selection)?.reply()?.owner)
    };
    if current_owner()? != previous_owner {
        return Err("clipboard changed before paste".into());
    }
    conn.set_selection_owner(owner, selection, x11rb::CURRENT_TIME)?
        .check()?;
    let deliver = || -> Result<(), Box<dyn std::error::Error>> {
        if current_owner()? != owner || conn.get_input_focus()?.reply()?.focus != focus {
            return Err("focus or clipboard changed before paste".into());
        }
        send_paste_chord(terminal)?;
        let limit = std::time::Instant::now() + Duration::from_secs(3);
        let mut deadline = limit;
        let mut reads = 0;
        while std::time::Instant::now() < deadline {
            let request = match conn.poll_for_event()? {
                Some(Event::SelectionRequest(request)) => request,
                Some(Event::SelectionClear(_)) if reads > 0 => return Ok(()),
                Some(Event::SelectionClear(_)) => {
                    return Err("clipboard replaced during paste".into());
                }
                Some(_) => continue,
                None => {
                    std::thread::sleep(Duration::from_millis(5));
                    continue;
                }
            };
            let mut property = if request.property == 0 {
                request.target
            } else {
                request.property
            };
            let same_client = (request.requestor ^ focus) & !conn.setup().resource_id_mask == 0;
            let read = same_client && formats.contains(&request.target);
            if read {
                conn.change_property8(
                    PropMode::REPLACE,
                    request.requestor,
                    property,
                    request.target,
                    text.as_bytes(),
                )?
                .check()?;
            } else if same_client && request.target == targets {
                conn.change_property32(
                    PropMode::REPLACE,
                    request.requestor,
                    property,
                    AtomEnum::ATOM,
                    formats,
                )?
                .check()?;
            } else {
                property = 0;
            }
            conn.send_event(
                false,
                request.requestor,
                EventMask::NO_EVENT,
                SelectionNotifyEvent {
                    response_type: SELECTION_NOTIFY_EVENT,
                    sequence: 0,
                    time: request.time,
                    requestor: request.requestor,
                    selection,
                    target: request.target,
                    property,
                },
            )?
            .check()?;
            // Chromium probes text for the paste event, requests several
            // target lists, then reads again for the actual edit.
            if read {
                reads += 1;
            }
            if reads > 0 && same_client {
                let quiet_ms = if reads == 1 { 750 } else { 100 };
                deadline = limit.min(std::time::Instant::now() + Duration::from_millis(quiet_ms));
            }
        }
        if reads > 0 {
            Ok(())
        } else {
            Err("target did not read dictated text".into())
        }
    };
    let result = deliver();
    if current_owner()? == owner {
        restore_text(clipboard, saved);
    }
    result
}

fn paste_via_clipboard(text: &str, restore: bool) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    let target = (strategy() == InjectionStrategy::Enigo)
        .then(x11_target)
        .transpose()?;
    let mut clipboard = open_clipboard()?;
    let saved = if restore {
        #[cfg(target_os = "linux")]
        let empty = target.is_some_and(|(_, _, owner)| owner == 0);
        #[cfg(not(target_os = "linux"))]
        let empty = false;
        if empty {
            None
        } else {
            // Don't replace images or file lists with a text-only snapshot.
            let Ok(saved) = clipboard.get_text() else {
                return type_direct(text);
            };
            if clipboard.get().file_list().is_ok() {
                return type_direct(text);
            }
            Some((saved, clipboard.get().html().ok()))
        }
    } else {
        None
    };

    #[cfg(target_os = "linux")]
    if restore && let Some(target) = target {
        return paste_x11(text, target, &mut clipboard, saved).map_err(|e| e.to_string());
    }
    clipboard.set_text(text).map_err(|e| e.to_string())?;
    std::thread::sleep(PRE_PASTE_DELAY);

    let paste_result = (|| {
        if !clipboard.get_text().is_ok_and(|current| current == text) {
            return Err("clipboard changed before paste".to_string());
        }
        #[cfg(target_os = "linux")]
        if let Some((focus, terminal, _)) = target {
            if x11_target()?.0 != focus {
                return Err("focus changed before paste".to_string());
            }
            return send_paste_chord(terminal);
        }
        send_paste_chord(false)
    })();

    if restore {
        std::thread::sleep(POST_PASTE_DELAY);
        // A copy made while the target was processing Ctrl+V belongs to the user.
        if clipboard.get_text().is_ok_and(|current| current == text) {
            restore_text(&mut clipboard, saved);
        }
    }
    paste_result
}

fn send_paste_chord(terminal: bool) -> Result<(), String> {
    if strategy() == InjectionStrategy::Wtype {
        return wtype_paste_chord();
    }

    let mut enigo = Enigo::new(&Settings::default()).map_err(|e| e.to_string())?;

    // Use a raw virtual-key code where possible so the chord is keyboard-layout
    // independent - and, on macOS, so enigo does NOT resolve the key through the
    // Text Input Source Manager. `Key::Unicode` -> `get_layoutdependent_keycode`
    // calls `TSMGetInputSourceProperty`, a HIToolbox API that asserts it runs on
    // the main dispatch queue; because the paste chord runs on a tokio blocking
    // worker (see `type_text`/`paste_text` callers), that assertion traps with
    // SIGTRAP and crashes the app. `Key::Other` maps straight to the CGKeyCode
    // with no TSM lookup. Windows `V` = 0x56, macOS `kVK_ANSI_V` = 0x09.
    #[cfg(windows)]
    let v_key = Key::Other(0x56);
    #[cfg(target_os = "macos")]
    let v_key = Key::Other(0x09);
    #[cfg(not(any(windows, target_os = "macos")))]
    let v_key = Key::Unicode('v');

    // The paste chord's modifier: macOS pastes with Cmd+V (enigo's `Meta`,
    // not `Control` - the literal Control key is a different, unmapped
    // shortcut in virtually every macOS app). Everywhere else it's Ctrl+V.
    #[cfg(target_os = "macos")]
    let modifier = Key::Meta;
    #[cfg(not(target_os = "macos"))]
    let modifier = Key::Control;

    enigo
        .key(modifier, Direction::Press)
        .map_err(|e| e.to_string())?;
    let click = (|| {
        if terminal {
            enigo.key(Key::Shift, Direction::Press)?;
        }
        let click = enigo.key(v_key, Direction::Click);
        if terminal {
            enigo.key(Key::Shift, Direction::Release)?;
        }
        click
    })()
    .map_err(|e| e.to_string());
    // Always release the modifier, even if the paste click failed.
    let release = enigo
        .key(modifier, Direction::Release)
        .map_err(|e| e.to_string());

    click.and(release)
}

#[cfg(test)]
mod tests {
    use super::{InjectionStrategy, resolve_strategy};
    use std::collections::HashMap;

    fn env_fn(vars: &[(&'static str, &'static str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<&'static str, &'static str> = vars.iter().copied().collect();
        move |key: &str| map.get(key).map(|v| v.to_string())
    }

    #[test]
    fn x11_session_uses_enigo() {
        let env = env_fn(&[("XDG_SESSION_TYPE", "x11"), ("DISPLAY", ":0")]);
        assert_eq!(resolve_strategy(&env, true), InjectionStrategy::Enigo);
        assert_eq!(resolve_strategy(&env, false), InjectionStrategy::Enigo);
    }

    #[test]
    fn no_session_hints_uses_enigo() {
        let env = env_fn(&[]);
        assert_eq!(resolve_strategy(&env, true), InjectionStrategy::Enigo);
    }

    #[test]
    fn explicit_wayland_session_prefers_wtype() {
        let env = env_fn(&[
            ("XDG_SESSION_TYPE", "wayland"),
            ("WAYLAND_DISPLAY", "wayland-0"),
        ]);
        assert_eq!(resolve_strategy(&env, true), InjectionStrategy::Wtype);
    }

    #[test]
    fn explicit_wayland_session_without_wtype_is_clipboard_only() {
        let env = env_fn(&[("XDG_SESSION_TYPE", "wayland")]);
        assert_eq!(
            resolve_strategy(&env, false),
            InjectionStrategy::ClipboardOnly
        );
    }

    #[test]
    fn explicit_wayland_wins_over_xwayland_display() {
        // XDG_SESSION_TYPE=wayland with DISPLAY set (XWayland) is still a
        // Wayland session: XTEST only reaches X11 apps there.
        let env = env_fn(&[
            ("XDG_SESSION_TYPE", "wayland"),
            ("WAYLAND_DISPLAY", "wayland-0"),
            ("DISPLAY", ":0"),
        ]);
        assert_eq!(resolve_strategy(&env, true), InjectionStrategy::Wtype);
    }

    #[test]
    fn wayland_display_without_x11_fallback_counts_as_wayland() {
        let env = env_fn(&[("WAYLAND_DISPLAY", "wayland-0")]);
        assert_eq!(
            resolve_strategy(&env, false),
            InjectionStrategy::ClipboardOnly
        );
        assert_eq!(resolve_strategy(&env, true), InjectionStrategy::Wtype);
    }

    #[test]
    fn wayland_display_with_x11_fallback_stays_on_enigo() {
        // No explicit session type but an X11 DISPLAY exists: enigo can
        // reach the X server, keep the direct path.
        let env = env_fn(&[("WAYLAND_DISPLAY", "wayland-0"), ("DISPLAY", ":0")]);
        assert_eq!(resolve_strategy(&env, true), InjectionStrategy::Enigo);
    }

    #[test]
    fn explicit_x11_session_type_overrides_wayland_display() {
        let env = env_fn(&[
            ("XDG_SESSION_TYPE", "x11"),
            ("WAYLAND_DISPLAY", "wayland-0"),
        ]);
        assert_eq!(resolve_strategy(&env, false), InjectionStrategy::Enigo);
    }

    #[test]
    fn empty_env_values_are_ignored() {
        let env = env_fn(&[("WAYLAND_DISPLAY", ""), ("DISPLAY", "")]);
        assert_eq!(resolve_strategy(&env, false), InjectionStrategy::Enigo);
    }
}
