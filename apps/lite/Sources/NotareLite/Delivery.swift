// Delivery.swift
//
// Text delivery for Notare Lite: copy the dictated text, or paste it into the
// application that was frontmost when dictation started.
//
// Provenance: adapted from OpenWhispr 1.12.7 `resources/macos-fast-paste.swift`
// and the AX probes in `resources/macos-text-monitor.swift` (MIT License; see
// the repository LICENSE). Upstream spawns a helper binary that reads stdin and
// falls back to AppleScript; this version runs in-process and keeps the guards:
// same-PID keystrokes, plain-layout requirement, Chromium typing fallback, and
// a transient pasteboard item whose data is produced only on read.
//
// Split into a pure core (ranges, guards, typing plan, edit tracking) that tests
// exercise without a GUI, and the AppKit execution layer below it.

import AppKit
import ApplicationServices
import Carbon.HIToolbox
import Darwin
import Foundation

// MARK: - Pure core

/// UTF-16 text range, as used by `AXSelectedTextRange` and `CFRange`.
struct TextRange: Equatable {
  let location: Int
  let length: Int

  var end: Int { location + length }
  var isEmpty: Bool { length == 0 }
}

/// The range a paste inserted, from the selection before and after it. Returns
/// nil unless the shape can only be an insertion, so the caller fails closed.
enum RangeDelta {
  static let maximumInsertionLength = 4096

  static func insertedRange(
    before: TextRange,
    after: TextRange,
    limit: Int = RangeDelta.maximumInsertionLength
  ) -> TextRange? {
    guard before.location >= 0, before.length >= 0,
      after.location >= 0, after.length >= 0
    else { return nil }

    if after.length > 0 {
      // Some apps leave the insertion selected; only trustworthy when
      // nothing was selected beforehand.
      guard before.isEmpty,
        after.location == before.location,
        after.length <= limit
      else { return nil }
      return TextRange(location: after.location, length: after.length)
    }

    guard after.location > before.location else { return nil }
    let inserted = after.location - before.location
    guard inserted <= limit else { return nil }
    return TextRange(location: before.location, length: inserted)
  }
}

/// Whether a read-back string can be attributed to the dictated text.
/// Normalization and a trailing newline are tolerated; wording changes are not.
enum EditConfidence {
  static func matches(inserted: String, dictated: String) -> Bool {
    guard !dictated.isEmpty, !inserted.isEmpty else { return false }
    if inserted == dictated { return true }
    if inserted == dictated + "\n" { return true }
    return inserted.precomposedStringWithCanonicalMapping
      == dictated.precomposedStringWithCanonicalMapping
  }
}

struct TargetIdentity: Equatable {
  let pid: Int32
  let bundleIdentifier: String?
}

/// Keystrokes go only to the captured application, never to the delivery app
/// itself, and never once a third application has taken focus.
enum FocusGuard {
  static func allowsInjection(
    captured: TargetIdentity?,
    current: TargetIdentity?,
    ownBundleIdentifier: String?,
    ownPid: Int32
  ) -> Bool {
    guard let captured, let current else { return false }
    guard captured.pid != ownPid else { return false }
    if let own = ownBundleIdentifier, captured.bundleIdentifier == own { return false }

    if current.pid == ownPid
      || (ownBundleIdentifier != nil && current.bundleIdentifier == ownBundleIdentifier)
    {
      return true
    }
    guard current.pid == captured.pid else { return false }
    if let capturedBundle = captured.bundleIdentifier,
      let currentBundle = current.bundleIdentifier,
      capturedBundle != currentBundle
    {
      return false
    }
    return true
  }
}

/// A preserved clipboard may be restored only when nothing else was copied
/// since our own write; the change count proves it.
enum ClipboardGuard {
  static func mayRestore(originalChangeCount: Int, currentChangeCount: Int) -> Bool {
    originalChangeCount == currentChangeCount
  }
}

/// Typing fallback. Chromium browsers drop synthetic ⌘V at random, while typed
/// Unicode events never drop; a plan exists only when typing inserts exactly
/// what ⌘V would.
enum TypingPlan {
  static let maximumUTF16Length = 2000
  static let maximumChunkUTF16Length = 20

  static let typedBrowserBundleIdentifiers: Set<String> = [
    "com.google.Chrome", "org.chromium.Chromium", "com.brave.Browser", "com.microsoft.edgemac",
    "company.thebrowser.Browser", "company.thebrowser.dia", "com.vivaldi.Vivaldi",
    "com.operasoftware.Opera", "ai.perplexity.comet",
  ]

  /// Channels and installed web apps run as `com.google.Chrome.<suffix>`.
  static func isTypedBrowser(_ bundleIdentifier: String) -> Bool {
    typedBrowserBundleIdentifiers.contains(bundleIdentifier)
      || typedBrowserBundleIdentifiers.contains { bundleIdentifier.hasPrefix($0 + ".") }
  }

  /// Chunks of whole characters, at most 20 UTF-16 units unless a single
  /// character is longer; a lone trailing character joins the chunk before
  /// it. Nil when typing is not equivalent to a paste: a line break or
  /// control character would arrive as a key press, and a single character
  /// would be a plain key press that may trigger a shortcut.
  static func chunks(for text: String) -> [[UInt16]]? {
    guard text.count > 1,
      text.utf16.count <= maximumUTF16Length,
      !text.contains(where: \.isNewline),
      !text.unicodeScalars.contains(where: { $0.properties.generalCategory == .control })
    else { return nil }

    var chunks: [[Character]] = []
    var chunkLength = 0
    for character in text {
      if chunks.isEmpty || chunkLength + character.utf16.count > maximumChunkUTF16Length {
        chunks.append([])
        chunkLength = 0
      }
      chunks[chunks.count - 1].append(character)
      chunkLength += character.utf16.count
    }
    if chunks.count > 1, chunks[chunks.count - 1].count == 1, chunks[chunks.count - 2].count > 1 {
      chunks[chunks.count - 1].insert(chunks[chunks.count - 2].removeLast(), at: 0)
    }
    return chunks.map { Array(String($0).utf16) }
  }
}

/// Short, transcript-free result for the orb.
enum DeliveryOutcome: Equatable {
  case copied
  case pasted
  /// `textOnClipboard` is true when the dictated text was left on the
  /// clipboard for recovery, false when a later user copy was preserved.
  case pasteUnconfirmed(textOnClipboard: Bool)
  case failed(DeliveryFailure)

  var message: String {
    switch self {
    case .copied:
      return "Copied"
    case .pasted:
      return "Pasted"
    case .pasteUnconfirmed(textOnClipboard: true):
      return "Paste may not have landed — text left on clipboard"
    case .pasteUnconfirmed(textOnClipboard: false):
      return "Paste may not have landed — clipboard unchanged"
    case .failed(let failure):
      return failure.message
    }
  }
}

enum DeliveryFailure: Equatable {
  case noText
  case noTarget
  case targetChanged
  case secureInput
  case notEditable
  case permissions
  case keyboardLayout
  case eventPost
  case clipboard

  var message: String {
    switch self {
    case .noText:
      return "Nothing to deliver"
    case .noTarget:
      return "Paste blocked — no target app"
    case .targetChanged:
      return "Paste blocked — focus changed"
    case .secureInput:
      return "Paste blocked — secure field"
    case .notEditable:
      return "Paste blocked — field not editable"
    case .permissions:
      return "Paste blocked — Accessibility permission missing"
    case .keyboardLayout:
      return "Paste blocked — keyboard layout unsupported"
    case .eventPost:
      return "Paste failed"
    case .clipboard:
      return "Copy failed"
    }
  }
}

/// Follows the inserted span after a paste. The span starts at the pre-paste
/// caret and its length is measured against the field's own character count, so
/// reads never reach unrelated field contents. It stops as soon as the caret
/// leaves the span, and reports an edited string only once it reads the same
/// twice.
struct EditTracker {
  enum RangeStep: Equatable {
    case waiting
    case observing(TextRange)
    case invalid
  }

  /// Corrections are small; larger growth is unrelated typing, not an edit of
  /// the insertion.
  static let maximumGrowth = 64

  let dictated: String
  let anchor: TextRange

  private(set) var insertedRange: TextRange?
  private var baseLength = 0
  private let prePasteCount: Int?
  private(set) var confirmed = false
  private var baseline = ""
  private var pending: String?

  /// `prePasteCount` is the field's character count taken before injection.
  /// Without it the span never resizes.
  init(dictated: String, anchor: TextRange, prePasteCount: Int? = nil) {
    self.dictated = dictated
    self.anchor = anchor
    self.prePasteCount = prePasteCount
  }

  /// `.waiting`: no insertion yet. `.invalid`: the caret left the span, stop.
  mutating func rangeStep(caret: TextRange, characterCount: Int? = nil) -> RangeStep {
    guard insertedRange != nil else {
      guard let range = RangeDelta.insertedRange(before: anchor, after: caret) else {
        return .waiting
      }
      // A moved cursor alone is not evidence that these bytes belong
      // to us. Check the exact UTF-16 delta before asking AX for text.
      let expected = dictated.utf16.count
      guard range.length == expected || range.length == expected + 1 else { return .waiting }
      if let prePasteCount, let characterCount {
        guard characterCount == prePasteCount - anchor.length + range.length else {
          return .waiting
        }
      }
      insertedRange = range
      baseLength = range.length
      return .observing(range)
    }

    var length = baseLength
    if let prePasteCount, let characterCount, characterCount >= 0 {
      length = max(0, characterCount - prePasteCount + anchor.length)
      guard length > 0, length <= baseLength + Self.maximumGrowth else { return .invalid }
    }
    length = min(length, RangeDelta.maximumInsertionLength)
    let range = TextRange(location: anchor.location, length: length)

    // After a verified insertion users can move back to fix a word in
    // the middle. Without field length information, only trust the end.
    let editingInside =
      confirmed && characterCount != nil && prePasteCount != nil
      && caret.location >= range.location && caret.end <= range.end
    guard editingInside || (caret.isEmpty && caret.location == range.end) || caret == range else {
      return .invalid
    }

    insertedRange = range
    return .observing(range)
  }

  /// Returns the edited string once an edit is stable, otherwise nil. Reads
  /// whose length disagrees with the span are ignored: the field shifted.
  mutating func feed(text: String) -> String? {
    guard let range = insertedRange,
      !text.isEmpty,
      text.utf16.count == range.length
    else { return nil }

    if !confirmed {
      if EditConfidence.matches(inserted: text, dictated: dictated) {
        confirmed = true
        baseline = text
        pending = nil
      }
      return nil
    }

    guard text != baseline else {
      pending = nil
      return nil
    }
    if pending == text { return text }
    pending = text
    return nil
  }
}

// MARK: - Execution

/// A pasteboard item whose string is produced only when the target reads it,
/// so a preserved clipboard is restored after the paste lands instead of on a
/// timer. Marked transient so clipboard managers skip it.
private final class PastePromise: NSObject, NSPasteboardItemDataProvider, @unchecked Sendable {
  enum Status: Equatable {
    case pending
    case read
    case replaced
  }

  static let transientType = NSPasteboard.PasteboardType("org.nspasteboard.TransientType")

  private let transcript: String
  private let pasteboard: NSPasteboard
  private let item = NSPasteboardItem()
  private let lock = NSLock()
  private var wasRead = false
  private var recordedChangeCount = 0

  init(transcript: String, pasteboard: NSPasteboard) {
    self.transcript = transcript
    self.pasteboard = pasteboard
  }

  func write() -> Bool {
    _ = pasteboard.prepareForNewContents(with: .currentHostOnly)
    item.setData(Data(), forType: Self.transientType)
    item.setDataProvider(self, forTypes: [.string])
    let written = pasteboard.writeObjects([item])
    recordedChangeCount = pasteboard.changeCount
    return written
  }

  func pasteboard(
    _ pasteboard: NSPasteboard?,
    item: NSPasteboardItem,
    provideDataForType type: NSPasteboard.PasteboardType
  ) {
    item.setString(transcript, forType: type)
    lock.lock()
    wasRead = true
    lock.unlock()
  }

  var status: Status {
    lock.lock()
    let read = wasRead
    lock.unlock()
    if pasteboard.changeCount != recordedChangeCount { return .replaced }
    if read { return .read }
    return .pending
  }

  func wait(timeout: TimeInterval) async -> Status {
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
      let current = status
      if current != .pending { return current }
      try? await Task.sleep(nanoseconds: 15_000_000)
    }
    return status
  }

  /// Leaves the transcript on the clipboard when nothing read the promise.
  func materialize() {
    item.setString(transcript, forType: .string)
  }
}

private struct EditObservation {
  let anchor: TextRange
  let prePasteCount: Int?
}

private struct ClipboardSnapshot {
  let items: [[NSPasteboard.PasteboardType: Data]]
}

@MainActor
final class Delivery {
  private let pasteboard = NSPasteboard.general
  private let ownBundleIdentifier: String?
  private let ownProcessIdentifier: pid_t
  private var capturedTarget: TargetIdentity?
  private var capturedElement: AXUIElement?
  private var learnGeneration = 0

  init() {
    ownBundleIdentifier = Bundle.main.bundleIdentifier
    ownProcessIdentifier = ProcessInfo.processInfo.processIdentifier
  }

  /// Captures the frontmost external application and its focused editable
  /// element. Call before the recording UI takes focus. Also stops any
  /// observation left over from the previous dictation.
  func captureTarget(_ app: NSRunningApplication?) {
    learnGeneration &+= 1
    capturedTarget = nil
    capturedElement = nil

    guard let app, !app.isTerminated else { return }
    let identity = TargetIdentity(
      pid: app.processIdentifier, bundleIdentifier: app.bundleIdentifier)
    guard identity.pid != ownProcessIdentifier else { return }
    if let ownBundleIdentifier, identity.bundleIdentifier == ownBundleIdentifier { return }
    capturedTarget = identity

    // A dormant AX tree (Chromium before it wakes) reports the bare window;
    // treat that as "no element" so the paste is still attempted.
    guard AXIsProcessTrusted(),
      let element = focusedElement(pid: identity.pid),
      let role = attribute(element, kAXRoleAttribute) as? String,
      role != "AXWindow"
    else { return }
    capturedElement = element
  }

  /// Abandons the captured target and any running observation.
  func cancel() {
    learnGeneration &+= 1
    capturedTarget = nil
    capturedElement = nil
  }

  /// Returns a short English result for the orb; the dictated text is never
  /// part of it. Edit learning, when requested, continues in the background
  /// and never delays this result.
  func deliver(
    _ text: String,
    paste: Bool,
    restore: Bool,
    learn: Bool,
    onEdit: @escaping (String, String) -> Void
  ) async -> DeliveryOutcome {
    guard !text.isEmpty else { return .failed(.noText) }

    guard paste else {
      pasteboard.clearContents()
      guard pasteboard.setString(text, forType: .string) else {
        return .failed(.clipboard)
      }
      return .copied
    }

    guard let target = capturedTarget else { return .failed(.noTarget) }
    guard canPostEvents() else { return .failed(.permissions) }
    guard
      FocusGuard.allowsInjection(
        captured: target,
        current: frontmostIdentity(),
        ownBundleIdentifier: ownBundleIdentifier,
        ownPid: ownProcessIdentifier
      )
    else { return .failed(.targetChanged) }

    // Secure input is a session-wide flag covering password fields that a
    // dormant AX tree hides, so it is checked whether or not an element was
    // captured.
    guard !IsSecureEventInputEnabled() else {
      return .failed(.secureInput)
    }

    // A different focused element is a different field: never paste there.
    // When no element resolves, the application identity has already
    // matched, so the keystroke still goes to the captured PID.
    let currentElement = focusedElement(pid: target.pid)
    if let captured = capturedElement {
      guard let currentElement, sameElement(captured, currentElement) else {
        return .failed(.targetChanged)
      }
    }
    var learnElement: AXUIElement?
    let candidate = capturedElement ?? currentElement
    let isWindow = (candidate.flatMap { attribute($0, kAXRoleAttribute) as? String }) == "AXWindow"
    if let element = candidate, !isWindow {
      if isSecure(element) {
        return .failed(.secureInput)
      }
      if isNonTextControl(element) {
        return .failed(.notEditable)
      }
      if isEditable(element) {
        learnElement = element
      }
    }

    // Read before injecting, so the span is measured against the field as it
    // was.
    var observation: EditObservation?
    if learn, let element = learnElement, let anchor = selectedRange(of: element) {
      observation = EditObservation(anchor: anchor, prePasteCount: characterCount(of: element))
    }

    let outcome = await inject(text, restore: restore, target: target)
    if let element = learnElement, let observation, outcome == .pasted {
      observeInBackground(
        dictated: text,
        element: element,
        target: target,
        observation: observation,
        onEdit: onEdit
      )
    }
    return outcome
  }

  /// Types into Chromium-family browsers when typing equals a paste, and posts
  /// ⌘V to the captured PID otherwise.
  private func inject(
    _ text: String, restore: Bool, target: TargetIdentity
  ) async -> DeliveryOutcome {
    if let bundle = target.bundleIdentifier,
      TypingPlan.isTypedBrowser(bundle),
      keyboardIsPlainLayout(),
      let chunks = TypingPlan.chunks(for: text)
    {
      guard await type(chunks, into: target.pid) else {
        return .failed(.eventPost)
      }
      return .pasted
    }

    // Never guess a key code: on a non-QWERTY layout the fallback can invoke
    // a different shortcut while still reporting success.
    guard let keyCode = virtualKey(for: "v") else {
      return .failed(.keyboardLayout)
    }

    let snapshot = restore ? snapshotClipboard() : nil
    let promise = PastePromise(transcript: text, pasteboard: pasteboard)
    guard promise.write() else {
      if let snapshot { _ = restoreClipboard(snapshot) }
      return .failed(.clipboard)
    }
    let changeCount = pasteboard.changeCount
    guard postCommandV(keyCode, to: target.pid) else {
      if let snapshot,
        ClipboardGuard.mayRestore(
          originalChangeCount: changeCount,
          currentChangeCount: pasteboard.changeCount
        )
      {
        _ = restoreClipboard(snapshot)
      }
      return .failed(.eventPost)
    }

    switch await promise.wait(timeout: 0.6) {
    case .read:
      // Clipboard managers can read the promise before the target handles ⌘V.
      // Give it a turn, then recheck ownership before restoring anything.
      try? await Task.sleep(nanoseconds: 160_000_000)
      guard promise.status != .replaced else { return .pasteUnconfirmed(textOnClipboard: false) }
      if let snapshot,
        ClipboardGuard.mayRestore(
          originalChangeCount: changeCount,
          currentChangeCount: pasteboard.changeCount
        )
      {
        _ = restoreClipboard(snapshot)
      }
      return .pasted
    case .replaced:
      // A later copy took the pasteboard; leave it alone.
      return .pasteUnconfirmed(textOnClipboard: false)
    case .pending:
      promise.materialize()
      return .pasteUnconfirmed(textOnClipboard: true)
    }
  }

  // MARK: Edit observation

  /// Runs detached from the delivery result. Stops on a new capture or cancel,
  /// on focus change, on secure input, or after 12 s.
  private func observeInBackground(
    dictated: String,
    element: AXUIElement,
    target: TargetIdentity,
    observation: EditObservation,
    onEdit: @escaping (String, String) -> Void
  ) {
    let generation = learnGeneration
    Task { @MainActor [weak self] in
      await self?.observeEdit(
        generation: generation,
        dictated: dictated,
        element: element,
        target: target,
        observation: observation,
        onEdit: onEdit
      )
    }
  }

  /// Reads only the inserted span of the same focused element. Nothing else in
  /// the field is ever read, and no keystroke is logged.
  private func observeEdit(
    generation: Int,
    dictated: String,
    element: AXUIElement,
    target: TargetIdentity,
    observation: EditObservation,
    onEdit: @escaping (String, String) -> Void
  ) async {
    var tracker = EditTracker(
      dictated: dictated,
      anchor: observation.anchor,
      prePasteCount: observation.prePasteCount
    )
    let deadline = Date().addingTimeInterval(12)

    while Date() < deadline {
      // Cheap while the paste settles; patient once it is confirmed.
      try? await Task.sleep(nanoseconds: tracker.confirmed ? 250_000_000 : 100_000_000)
      guard generation == learnGeneration else { return }
      guard !IsSecureEventInputEnabled() else { return }
      guard
        FocusGuard.allowsInjection(
          captured: target,
          current: frontmostIdentity(),
          ownBundleIdentifier: ownBundleIdentifier,
          ownPid: ownProcessIdentifier
        )
      else { return }
      guard let current = focusedElement(pid: target.pid),
        sameElement(current, element),
        let caret = selectedRange(of: element)
      else { return }

      switch tracker.rangeStep(caret: caret, characterCount: characterCount(of: element)) {
      case .waiting:
        continue
      case .invalid:
        return
      case .observing(let range):
        guard let observed = string(in: range, of: element) else { return }
        if let edited = tracker.feed(text: observed) {
          onEdit(dictated, edited)
          return
        }
      }
    }
  }

  // MARK: Pasteboard

  private func snapshotClipboard() -> ClipboardSnapshot {
    let items = (pasteboard.pasteboardItems ?? []).map { item in
      var contents: [NSPasteboard.PasteboardType: Data] = [:]
      for type in item.types {
        if let data = item.data(forType: type) { contents[type] = data }
      }
      return contents
    }
    return ClipboardSnapshot(items: items)
  }

  @discardableResult
  private func restoreClipboard(_ snapshot: ClipboardSnapshot) -> Bool {
    pasteboard.clearContents()
    guard !snapshot.items.isEmpty else { return true }
    let items = snapshot.items.map { contents -> NSPasteboardItem in
      let item = NSPasteboardItem()
      for (type, data) in contents { item.setData(data, forType: type) }
      return item
    }
    return pasteboard.writeObjects(items)
  }

  // MARK: Keyboard events

  private func canPostEvents() -> Bool {
    AXIsProcessTrusted()
  }

  /// Posts ⌘V to the captured application, so our own panel being frontmost
  /// cannot receive it.
  private func postCommandV(_ keyCode: CGKeyCode, to pid: pid_t) -> Bool {
    guard let keyDown = CGEvent(keyboardEventSource: nil, virtualKey: keyCode, keyDown: true),
      let keyUp = CGEvent(keyboardEventSource: nil, virtualKey: keyCode, keyDown: false)
    else { return false }
    keyDown.flags = .maskCommand
    keyUp.flags = .maskCommand
    keyDown.postToPid(pid)
    usleep(8_000)
    keyUp.postToPid(pid)
    return true
  }

  /// Types chunks as Unicode events sent to the browser process; never touches
  /// the pasteboard and never logs characters.
  private func type(_ chunks: [[UInt16]], into pid: pid_t) async -> Bool {
    for chunk in chunks {
      guard !IsSecureEventInputEnabled(), frontmostIdentity()?.pid == pid else { return false }
      if let capturedElement {
        guard let current = focusedElement(pid: pid), sameElement(current, capturedElement),
          !isSecure(current)
        else { return false }
      }
      for keyDown in [true, false] {
        guard
          let event = CGEvent(
            keyboardEventSource: nil, virtualKey: 0, keyDown: keyDown
          )
        else { return false }
        event.flags = []
        chunk.withUnsafeBufferPointer { buffer in
          if let base = buffer.baseAddress {
            event.keyboardSetUnicodeString(
              stringLength: buffer.count, unicodeString: base
            )
          }
        }
        event.postToPid(pid)
      }
      try? await Task.sleep(nanoseconds: 2_000_000)
    }
    return true
  }

  /// An input method (Pinyin, Kotoeri, Korean, Telex) composes keystrokes, so
  /// typing needs a plain keyboard layout.
  private func keyboardIsPlainLayout() -> Bool {
    guard let source = TISCopyCurrentKeyboardInputSource()?.takeRetainedValue(),
      let type = TISGetInputSourceProperty(source, kTISPropertyInputSourceType)
    else { return false }
    return Unmanaged<CFString>.fromOpaque(type).takeUnretainedValue() == kTISTypeKeyboardLayout
  }

  private func keyboardLayoutData(from source: TISInputSource?) -> Data? {
    guard let source,
      let pointer = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData)
    else { return nil }
    return Unmanaged<CFData>.fromOpaque(pointer).takeUnretainedValue() as Data
  }

  /// Finds the physical key producing `character` under the Command layout.
  /// Nil rather than a US-ANSI guess when the layout cannot be read.
  private func virtualKey(for character: String) -> CGKeyCode? {
    guard
      let layoutData = keyboardLayoutData(
        from: TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue()
      )
    else { return nil }

    let commandModifierState = UInt32(cmdKey) >> 8
    return layoutData.withUnsafeBytes { raw -> CGKeyCode? in
      guard let base = raw.baseAddress else { return nil }
      let layout = base.assumingMemoryBound(to: UCKeyboardLayout.self)
      var deadKeyState: UInt32 = 0
      var actualLength = 0
      var units = [UniChar](repeating: 0, count: 4)

      for keyCode in 0..<128 {
        deadKeyState = 0
        let status = UCKeyTranslate(
          layout,
          UInt16(keyCode),
          UInt16(kUCKeyActionDisplay),
          commandModifierState,
          UInt32(LMGetKbdType()),
          OptionBits(kUCKeyTranslateNoDeadKeysBit),
          &deadKeyState,
          units.count,
          &actualLength,
          &units
        )
        if status == noErr,
          String(utf16CodeUnits: units, count: actualLength) == character
        {
          return CGKeyCode(keyCode)
        }
      }
      return nil
    }
  }

  // MARK: Accessibility

  private func frontmostIdentity() -> TargetIdentity? {
    guard let app = NSWorkspace.shared.frontmostApplication else { return nil }
    return TargetIdentity(pid: app.processIdentifier, bundleIdentifier: app.bundleIdentifier)
  }

  private func sameElement(_ lhs: AXUIElement, _ rhs: AXUIElement) -> Bool {
    CFEqual(lhs as CFTypeRef, rhs as CFTypeRef)
  }

  private func attribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
    var value: AnyObject?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else {
      return nil
    }
    return value
  }

  private func focusedElement(pid: pid_t) -> AXUIElement? {
    let application = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(application, 0.25)
    guard let raw = attribute(application, kAXFocusedUIElementAttribute) else { return nil }
    guard CFGetTypeID(raw) == AXUIElementGetTypeID() else { return nil }
    let element = raw as! AXUIElement
    AXUIElementSetMessagingTimeout(element, 0.25)
    return element
  }

  /// Secure text fields never receive dictated text, and secure input covers
  /// password fields that a dormant AX tree hides from the subrole check.
  private func isSecure(_ element: AXUIElement) -> Bool {
    if IsSecureEventInputEnabled() { return true }
    return (attribute(element, kAXSubroleAttribute) as? String) == "AXSecureTextField"
  }

  /// A control that cannot accept typed text. Container roles (web areas,
  /// groups) are deliberately absent: they resolve as the focused element in
  /// apps whose text field sits below them, and ⌘V still reaches the field.
  private func isNonTextControl(_ element: AXUIElement) -> Bool {
    guard let role = attribute(element, kAXRoleAttribute) as? String else { return false }
    return [
      "AXButton", "AXCheckBox", "AXRadioButton", "AXPopUpButton",
      "AXMenu", "AXMenuItem", "AXSlider", "AXStaticText",
    ].contains(role)
  }

  /// Editable, enabled text control. Selected text is never read here;
  /// selection state is inspected through ranges only.
  private func isEditable(_ element: AXUIElement) -> Bool {
    if let enabled = attribute(element, kAXEnabledAttribute) as? NSNumber, !enabled.boolValue {
      return false
    }
    guard let role = attribute(element, kAXRoleAttribute) as? String,
      ["AXTextField", "AXTextArea", "AXComboBox"].contains(role)
    else {
      return false
    }

    var settable = DarwinBoolean(false)
    if AXUIElementIsAttributeSettable(element, kAXValueAttribute as CFString, &settable)
      == .success,
      settable.boolValue
    {
      return true
    }
    settable = DarwinBoolean(false)
    return AXUIElementIsAttributeSettable(
      element, kAXSelectedTextAttribute as CFString, &settable
    ) == .success && settable.boolValue
  }

  /// Used only to size the insertion span; never reported.
  private func characterCount(of element: AXUIElement) -> Int? {
    guard let number = attribute(element, kAXNumberOfCharactersAttribute) as? NSNumber else {
      return nil
    }
    let count = number.intValue
    return count >= 0 ? count : nil
  }

  private func selectedRange(of element: AXUIElement) -> TextRange? {
    guard let raw = attribute(element, kAXSelectedTextRangeAttribute),
      CFGetTypeID(raw) == AXValueGetTypeID()
    else { return nil }
    let value = raw as! AXValue
    var range = CFRange()
    guard AXValueGetValue(value, .cfRange, &range),
      range.location >= 0, range.length >= 0
    else { return nil }
    return TextRange(location: range.location, length: range.length)
  }

  /// Reads exactly `range`. Apps without parameterized string ranges stop the
  /// observation rather than falling back to reading the whole field.
  private func string(in range: TextRange, of element: AXUIElement) -> String? {
    var cfRange = CFRange(location: range.location, length: range.length)
    guard let rangeValue = AXValueCreate(.cfRange, &cfRange) else { return nil }
    var value: AnyObject?
    guard
      AXUIElementCopyParameterizedAttributeValue(
        element,
        kAXStringForRangeParameterizedAttribute as CFString,
        rangeValue,
        &value
      ) == .success
    else { return nil }
    return value as? String
  }
}
