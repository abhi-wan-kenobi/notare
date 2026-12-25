import AVFoundation
import XCTest

@testable import NotareLite

final class LongSpeechTests: XCTestCase {
  // Use the same input converter as the microphone. CI feeds public repository
  // fixtures at accelerated speed, without retaining an entire half-hour file.
  private func audio(_ folder: String, seconds: Int) throws -> [Float] {
    guard let path = ProcessInfo.processInfo.environment["LITE_AUDIO_FIXTURE"] else {
      throw XCTSkip("LITE_AUDIO_FIXTURE is required for native audio integration")
    }
    let source = URL(fileURLWithPath: path).deletingLastPathComponent().deletingLastPathComponent()
    let file = try AVAudioFile(forReading: source.appending(path: "\(folder)/audio.wav"))
    let mic = try MicBuffer(source: file.processingFormat)
    let block = try XCTUnwrap(
      AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 2048))
    var result: [Float] = []
    while file.framePosition < file.length && result.count < seconds * Phrases.rate {
      try file.read(into: block, frameCount: 2048)
      mic.receive(block)
      let batch = mic.drain(stop: false)
      XCTAssertFalse(batch.failed)
      result.append(contentsOf: batch.audio)
    }
    guard result.count >= seconds * Phrases.rate else { throw SpeechFailure.microphone }
    return Array(result.prefix(seconds * Phrases.rate))
  }

  func testWhisperDownloadKoreanAndOfflineEnglish() async throws {
    let korean = try audio("korean_1", seconds: 12)
    let english = try audio("english_2", seconds: 18)
    let engine = Speech()
    try await engine.load(model: .whisper, download: true) { _ in }
    let local = try await engine.transcribe(korean)
    XCTAssertGreaterThan(
      local.unicodeScalars.filter { (0xAC00...0xD7A3).contains($0.value) }.count, 8)
    try await engine.load(model: .whisper, download: false) { _ in }
    let result = try await engine.transcribe(Array(english.suffix(7 * Phrases.rate)))
    XCTAssertTrue(result.localizedCaseInsensitiveContains("Jersey"))
    print("Whisper Large v3 Turbo: Korean speech and offline English decoded")
  }

  func testParakeetStopsAtTenTwentyAndThirtyMinutes() async throws {
    let rate = Phrases.rate
    let speech = try audio("english_1", seconds: 54)
    let closing = try audio("english_2", seconds: 18).suffix(5 * rate + rate / 2)
    let minute = speech + [Float](repeating: 0, count: rate / 2) + Array(closing)
    XCTAssertEqual(minute.count, rate * 60)
    let engine = Speech()
    try await engine.load(download: !SpeechModel.parakeet.installed) { _ in }
    for minutes in [10, 20, 30] {
      var queue = TranscriptBuffer()
      let start = Date()
      var peak = 0
      for _ in 0..<minutes {
        for offset in stride(from: 0, to: minute.count, by: 1280) {
          queue.append(Array(minute[offset..<min(offset + 1280, minute.count)]))
          peak = max(peak, queue.bufferedSamples)
          if let request = queue.next(stopping: false, previews: false) {
            let segment = try await engine.transcribe(request.samples)
            queue.resolve(request, text: segment)
          }
        }
      }
      let stop = Date()
      while let request = queue.next(stopping: true, previews: false) {
        let segment = try await engine.transcribe(request.samples)
        queue.resolve(request, text: segment)
      }
      let elapsed = Date().timeIntervalSince(stop)
      let text = queue.transcript.lowercased()
      let count = text.split(whereSeparator: { $0.isWhitespace }).count
      XCTAssertFalse(queue.needsRetry)
      XCTAssertEqual(queue.bufferedSamples, 0)
      XCTAssertGreaterThan(count, minutes * 90)
      XCTAssertTrue(text.suffix(160).contains("jersey"), "last spoken marker was lost")
      XCTAssertEqual(text.components(separatedBy: "jersey").count - 1, minutes)
      XCTAssertLessThanOrEqual(peak, Phrases.maximum + 1280)
      print(
        "Long speech: \(minutes) min; \(count) words; peak buffered \(Double(peak) / Double(rate))s; stop drain \(elapsed)s; total \(Date().timeIntervalSince(start))s"
      )
    }
  }
}
