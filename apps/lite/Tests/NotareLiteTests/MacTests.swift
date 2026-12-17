import AVFoundation
import AppKit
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

  @MainActor func testPreferencesAndCorrectionsPersistWithoutRawText() async throws {
    _ = NSApplication.shared
    let name = UUID().uuidString
    let defaults = UserDefaults(suiteName: name)!
    defer { defaults.removePersistentDomain(forName: name) }
    let model = Dictation(defaults: defaults)
    XCTAssertFalse(model.learn)
    model.suggest(original: "Try Notary today", edited: "Try Notare today")
    XCTAssertTrue(model.rules.isEmpty)
    let rule = Correction(from: "Notary", to: "Notare")
    model.save(rule)
    let restarted = Dictation(defaults: defaults)
    XCTAssertEqual(Corrections.apply(restarted.rules, to: "Use Notary"), "Use Notare")
    XCTAssertTrue(restarted.lastText.isEmpty)
    XCTAssertTrue(restarted.proposals.isEmpty)
    restarted.remove(restarted.rules[0])
    XCTAssertTrue(Dictation(defaults: defaults).rules.isEmpty)
    guard let folder = ProcessInfo.processInfo.environment["LITE_SCREENSHOTS"] else { return }
    let view = NSHostingView(
      rootView: Preferences(model: restarted).frame(width: 520, height: 660)
        .background(Color(nsColor: .windowBackgroundColor)))
    view.frame = NSRect(x: 0, y: 0, width: 520, height: 660)
    let window = NSWindow(
      contentRect: view.bounds, styleMask: [.borderless], backing: .buffered, defer: false)
    window.contentView = view
    window.orderFrontRegardless()
    try await Task.sleep(nanoseconds: 400_000_000)
    let rep = try XCTUnwrap(view.bitmapImageRepForCachingDisplay(in: view.bounds))
    view.cacheDisplay(in: view.bounds, to: rep)
    let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
    try png.write(to: URL(fileURLWithPath: folder).appendingPathComponent("preferences.png"))
    window.orderOut(nil)
  }
}
