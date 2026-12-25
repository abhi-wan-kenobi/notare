import AppKit
import Carbon.HIToolbox
import Combine
import SwiftUI

// Register just the selected chord. No event tap or input monitoring.
@MainActor
final class HotKey {
  static let labels = ["⌃⌥D", "⌃⌥Space", "⌃⇧Space", "⌥Z · Option–Z"]
  static func chord(_ index: Int) -> (key: UInt32, modifiers: UInt32) {
    switch index {
    case 1: return (UInt32(kVK_Space), UInt32(controlKey | optionKey))
    case 2: return (UInt32(kVK_Space), UInt32(controlKey | shiftKey))
    case 3: return (UInt32(kVK_ANSI_Z), UInt32(optionKey))
    default: return (UInt32(kVK_ANSI_D), UInt32(controlKey | optionKey))
    }
  }
  private var reference: EventHotKeyRef?
  private var handler: EventHandlerRef?
  private let action: () -> Void

  init(action: @escaping () -> Void) {
    self.action = action
    var spec = EventTypeSpec(
      eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    InstallEventHandler(
      GetApplicationEventTarget(),
      { _, event, context in
        guard let context, let event else { return OSStatus(eventNotHandledErr) }
        var key = EventHotKeyID()
        guard
          GetEventParameter(
            event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
            MemoryLayout<EventHotKeyID>.size, nil, &key) == noErr,
          key.signature == 0x4E4C_6974
        else { return OSStatus(eventNotHandledErr) }
        let hotkey = Unmanaged<HotKey>.fromOpaque(context).takeUnretainedValue()
        Task { @MainActor in hotkey.action() }
        return noErr
      }, 1, &spec, Unmanaged.passUnretained(self).toOpaque(), &handler)
  }

  func register(_ index: Int) -> Bool {
    if let reference { UnregisterEventHotKey(reference) }
    reference = nil
    guard handler != nil else { return false }
    let chord = Self.chord(index)
    return RegisterEventHotKey(
      chord.key, chord.modifiers,
      EventHotKeyID(signature: 0x4E4C_6974, id: 1), GetApplicationEventTarget(), 0, &reference)
      == noErr
  }

  deinit {
    if let reference { UnregisterEventHotKey(reference) }
    if let handler { RemoveEventHandler(handler) }
  }
}

@main
@MainActor
final class LiteApp: NSObject, NSApplicationDelegate {
  private let model = Dictation()
  private lazy var hotKey = HotKey { [weak self] in self?.model.toggle() }
  private lazy var orb = OrbPanel(model: model)
  private lazy var updates = Updates()
  private var settings: NSWindow?
  private var historyWindow: NSWindow?
  private var statusItem: NSStatusItem!
  private var subscriptions = Set<AnyCancellable>()

  static func main() {
    let app = NSApplication.shared
    let delegate = LiteApp()
    app.setActivationPolicy(.accessory)
    app.delegate = delegate
    withExtendedLifetime(delegate) { app.run() }
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    let menu = NSMenu()
    let toggle = menu.addItem(
      withTitle: "Start dictation", action: #selector(toggleCapture), keyEquivalent: "")
    toggle.target = self
    let retry = menu.addItem(
      withTitle: "Retry missing speech", action: #selector(retryMissed), keyEquivalent: "")
    retry.target = self
    let copy = menu.addItem(
      withTitle: "Copy last dictation", action: #selector(copyLast), keyEquivalent: "")
    copy.target = self
    let history = menu.addItem(
      withTitle: "Dictation History…", action: #selector(openHistory), keyEquivalent: "")
    history.target = self
    menu.addItem(.separator())
    let preferences = menu.addItem(
      withTitle: "Notare Lite Settings…", action: #selector(openSettings), keyEquivalent: ",")
    preferences.target = self
    let update = menu.addItem(
      withTitle: "Check for Updates…", action: #selector(checkForUpdates), keyEquivalent: "")
    update.target = self
    menu.addItem(
      withTitle: "Quit Notare Lite", action: #selector(NSApplication.terminate(_:)),
      keyEquivalent: "q")
    menu.autoenablesItems = false
    statusItem.menu = menu
    let main = NSMenu()
    let edit = NSMenu(title: "Edit")
    for (title, key, action) in [
      ("Cut", "x", #selector(NSText.cut(_:))), ("Copy", "c", #selector(NSText.copy(_:))),
      ("Paste", "v", #selector(NSText.paste(_:))),
      ("Select All", "a", #selector(NSText.selectAll(_:))),
    ] { edit.addItem(withTitle: title, action: action, keyEquivalent: key) }
    main.addItem(withTitle: "Edit", action: nil, keyEquivalent: "").submenu = edit
    NSApp.mainMenu = main
    model.$phase.sink { [weak self] phase in
      guard let self else { return }
      orb.update(for: phase)
      toggle.title =
        phase == .listening
        ? "Stop dictation"
        : phase == .starting ? "Cancel start" : "Start dictation"
      toggle.isEnabled = phase != .loading && phase != .finishing
      statusItem.button?.image = NSImage(
        systemSymbolName: phase == .listening ? "stop.circle.fill" : "waveform",
        accessibilityDescription: "Notare Lite")
    }.store(in: &subscriptions)
    model.$missed.combineLatest(model.$phase).sink { missed, phase in
      retry.isHidden = missed == nil
      retry.isEnabled = phase == .ready
    }.store(in: &subscriptions)
    updates.$available.sink { version in
      update.title = version.map { "Update to \($0)…" } ?? "Check for Updates…"
    }.store(in: &subscriptions)
    model.$lastText.sink { copy.isEnabled = !$0.isEmpty }.store(in: &subscriptions)
    model.$proposals.sink { values in
      preferences.title =
        values.isEmpty ? "Notare Lite Settings…" : "Review corrections (\(values.count))…"
    }.store(in: &subscriptions)
    model.showSettings = { [weak self] in self?.openSettings() }
    model.showHistory = { [weak self] in self?.openHistory() }
    model.registerShortcut = { [weak self] in
      guard let self else { return }
      model.shortcutError = !hotKey.register(model.shortcut)
    }
    model.registerShortcut?()
    if model.installed { model.prepare(download: false) }
    if model.phase == .setup || model.shortcutError
      || !UserDefaults.standard.bool(forKey: "introduced")
    {
      openSettings()
      UserDefaults.standard.set(true, forKey: "introduced")
    }
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool
  {
    openSettings()
    return true
  }

  @objc private func toggleCapture() { model.toggle() }
  @objc private func retryMissed() { model.retryMissed() }
  @objc private func checkForUpdates() { updates.check() }
  @objc private func copyLast() { model.copy(model.lastText) }
  @objc private func openHistory() {
    if historyWindow == nil {
      let window = NSWindow(
        contentViewController: NSHostingController(rootView: HistoryView(history: model.history)))
      window.title = "Dictation History"
      window.setContentSize(NSSize(width: 600, height: 560))
      window.isReleasedWhenClosed = false
      window.center()
      historyWindow = window
    }
    NSApp.activate(ignoringOtherApps: true)
    historyWindow?.makeKeyAndOrderFront(nil)
  }
  @objc private func openSettings() {
    if settings == nil {
      let window = NSWindow(
        contentViewController: NSHostingController(
          rootView: Preferences(model: model, updates: updates)))
      window.title = "Notare Lite"
      window.setContentSize(NSSize(width: 520, height: 650))
      window.isReleasedWhenClosed = false
      window.center()
      settings = window
    }
    NSApp.activate(ignoringOtherApps: true)
    settings?.makeKeyAndOrderFront(nil)
  }
}
