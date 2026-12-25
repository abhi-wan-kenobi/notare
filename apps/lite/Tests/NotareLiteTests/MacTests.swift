import AVFoundation
import AppKit
import Carbon.HIToolbox
import SwiftUI
import XCTest

@testable import NotareLite

final class MacTests: XCTestCase {
  func testParakeetDownloadColdRestartAndLongDictation() async throws {
    guard let fixture = ProcessInfo.processInfo.environment["LITE_AUDIO_FIXTURE"] else {
      throw XCTSkip("Supply LITE_AUDIO_FIXTURE for on-device model integration")
    }
    let file = try AVAudioFile(forReading: URL(fileURLWithPath: fixture))
    let mic = try MicBuffer(source: file.processingFormat)
    let block = try XCTUnwrap(
      AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 2048))
    var audio: [Float] = []
    while file.framePosition < file.length && audio.count < 61 * 16000 {
      try file.read(into: block, frameCount: 2048)
      mic.receive(block)
      let input = mic.drain(stop: false)
      XCTAssertFalse(input.failed)
      audio += input.audio
    }
    XCTAssertGreaterThanOrEqual(audio.count, 60 * 16000)
    let engine = Speech()
    try await engine.load(download: true) { _ in }
    let preview = try await engine.transcribe(Array(audio.prefix(4 * 16000)))
    XCTAssertFalse(preview.isEmpty)
    if let folder = ProcessInfo.processInfo.environment["LITE_SCREENSHOTS"] {
      try await MainActor.run {
        _ = NSApplication.shared
        let image = ImageRenderer(
          content: OrbFace(
            phase: .listening, message: "Listening", words: preview,
            heights: [0.18, 0.42, 0.83, 0.52, 0.26, 0.72, 0.98, 0.57, 0.26, 0.1], stop: {}))
        image.scale = 2
        let bitmap = NSBitmapImageRep(cgImage: try XCTUnwrap(image.cgImage))
        let png = try XCTUnwrap(bitmap.representation(using: .png, properties: [:]))
        try png.write(to: URL(fileURLWithPath: folder).appendingPathComponent("orb.png"))
      }
    }
    let restored = Speech()
    try await restored.load(download: false) { _ in }
    var queue = Phrases()
    queue.append(audio)
    var covered = 0
    var words = 0
    var lastVoicedEnd = 0
    let start = Date()
    while let count = queue.nextFinal(stopping: true) {
      if queue.hasSpeech(in: count) {
        let result = try await restored.transcribe(Array(queue.samples.prefix(count)))
        words += result.split(separator: " ").count
        if !result.isEmpty { lastVoicedEnd = covered + count }
      }
      covered += count
      queue.consume(count)
    }
    XCTAssertEqual(covered, audio.count)
    XCTAssertGreaterThan(lastVoicedEnd, 50 * 16000)
    XCTAssertGreaterThan(words, 45)
    print(
      "Lite Core ML: \(words) words in \(Date().timeIntervalSince(start))s for \(Double(covered)/16000)s input"
    )
  }

  func testProviderKeysCanRotateAndDeleteIndependently() async throws {
    let store = CleanupKeys(service: "be.abhishek.notare.lite.test." + UUID().uuidString)
    let first = UUID().uuidString
    let second = UUID().uuidString
    do {
      try await store.save(first, for: .openRouter)
      try await store.save(first, for: .ollama)
      try await store.save(second, for: .openRouter)
      let rotated = try await store.read(.openRouter)
      let separate = try await store.read(.ollama)
      XCTAssertTrue(rotated == second)
      XCTAssertTrue(separate == first)
      try await store.delete(.openRouter)
      do {
        _ = try await store.read(.openRouter)
        XCTFail("Deleted credentials must not be readable")
      } catch CleanupError.credentials {}
      try await store.delete(.ollama)
    } catch {
      try? await store.delete(.openRouter)
      try? await store.delete(.ollama)
      throw error
    }
  }

  @MainActor func testPreferencesAndCorrectionsPersistWithoutRawText() async throws {
    _ = NSApplication.shared
    let name = UUID().uuidString
    let defaults = UserDefaults(suiteName: name)!
    defer { defaults.removePersistentDomain(forName: name) }
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(name)
    defer { try? FileManager.default.removeItem(at: directory) }
    let model = Dictation(defaults: defaults, historyDirectory: directory)
    XCTAssertEqual(model.cleanup.provider, .off)
    model.shortcut = 3
    model.setCleanup(CleanupConfig(provider: .apple))
    XCTAssertFalse(model.learn)
    model.suggest(original: "Try Notary today", edited: "Try Notare today")
    XCTAssertTrue(model.rules.isEmpty)
    let rule = Correction(from: "Notary", to: "Notare")
    model.save(rule)
    let restarted = Dictation(defaults: defaults, historyDirectory: directory)
    XCTAssertEqual(HotKey.chord(restarted.shortcut).key, UInt32(kVK_ANSI_Z))
    XCTAssertEqual(HotKey.chord(restarted.shortcut).modifiers, UInt32(optionKey))
    XCTAssertEqual(restarted.cleanup.provider, .apple)
    XCTAssertEqual(Corrections.apply(restarted.rules, to: "Use Notary"), "Use Notare")
    XCTAssertTrue(restarted.lastText.isEmpty)
    XCTAssertTrue(restarted.proposals.isEmpty)
    restarted.remove(restarted.rules[0])
    XCTAssertTrue(Dictation(defaults: defaults, historyDirectory: directory).rules.isEmpty)
    guard let folder = ProcessInfo.processInfo.environment["LITE_SCREENSHOTS"] else { return }
    try await capture(
      Preferences(model: restarted), size: CGSize(width: 520, height: 820), name: "preferences",
      folder: folder)
    restarted.setCleanup(
      CleanupConfig(provider: .bedrock, model: CleanupProvider.bedrock.exampleModel))
    try await capture(
      CleanupSettings(model: restarted), size: CGSize(width: 470, height: 540), name: "cleanup",
      folder: folder)
    restarted.setCleanup(
      CleanupConfig(provider: .localOllama, model: "llama3.2", context: .automatic))
    try await capture(
      CleanupSettings(model: restarted), size: CGSize(width: 470, height: 510),
      name: "local-ollama",
      folder: folder)
    restarted.history.record(
      original: "um draft a reply asking for a meeting on friday",
      text: "Draft a reply asking for a meeting on Friday.")
    try await capture(
      HistoryView(history: restarted.history), size: CGSize(width: 600, height: 500),
      name: "history", folder: folder)
  }

  @MainActor func testUnrecognizedSpeechIsDeliveredWithoutBlockingTheNextDictation() async throws {
    _ = NSApplication.shared
    let name = UUID().uuidString
    let defaults = UserDefaults(suiteName: name)!
    defer { defaults.removePersistentDomain(forName: name) }
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(name)
    defer { try? FileManager.default.removeItem(at: directory) }
    let model = Dictation(defaults: defaults, historyDirectory: directory)
    model.paste = false
    var openedSettings = false
    model.showSettings = { openedSettings = true }
    func dictation(_ parts: [String]) throws -> TranscriptBuffer {
      var queue = TranscriptBuffer()
      for part in parts {
        queue.append([Float](repeating: 0.12, count: Phrases.rate * 4))
        queue.append([Float](repeating: 0, count: Phrases.rate / 2))
        let request = try XCTUnwrap(queue.next(stopping: false, previews: false))
        queue.resolve(request, text: part)
      }
      return queue
    }
    func settle() async throws {
      for _ in 0..<200 where model.phase != .ready {
        try await Task.sleep(nanoseconds: 10_000_000)
      }
      XCTAssertEqual(model.phase, .ready)
    }

    model.finish(try dictation(["first", "", "third"]))
    try await settle()
    XCTAssertEqual(model.lastText, "first third")
    XCTAssertEqual(NSPasteboard.general.string(forType: .string), "first third")
    XCTAssertNotNil(model.missed)

    // No model is loaded, so this retry cannot recover anything.
    model.retryMissed()
    try await settle()
    XCTAssertEqual(model.lastText, "first third")
    XCTAssertEqual(model.history.records.count, 1)
    XCTAssertNotNil(model.missed)

    // A clean dictation neither depends on nor drops the earlier audio.
    model.finish(try dictation(["next"]))
    XCTAssertNotNil(model.missed)
    for _ in 0..<200 where model.lastText != "next" {
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    XCTAssertEqual(model.lastText, "next")
    model.discardMissed()
    XCTAssertNil(model.missed)
    XCTAssertFalse(openedSettings)
  }

  @MainActor private func capture<V: View>(_ content: V, size: CGSize, name: String, folder: String)
    async throws
  {
    let view = NSHostingView(
      rootView: content.frame(width: size.width, height: size.height)
        .background(Color(nsColor: .windowBackgroundColor)))
    view.frame = NSRect(origin: .zero, size: size)
    let window = NSWindow(
      contentRect: view.bounds, styleMask: [.borderless], backing: .buffered, defer: false)
    window.contentView = view
    window.orderFrontRegardless()
    try await Task.sleep(nanoseconds: 400_000_000)
    let rep = try XCTUnwrap(view.bitmapImageRepForCachingDisplay(in: view.bounds))
    view.cacheDisplay(in: view.bounds, to: rep)
    let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
    try png.write(to: URL(fileURLWithPath: folder).appendingPathComponent(name + ".png"))
    window.orderOut(nil)
  }
}
