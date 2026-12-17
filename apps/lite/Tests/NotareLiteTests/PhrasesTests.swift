import XCTest

@testable import NotareLite

final class PhrasesTests: XCTestCase {
  func testStopDuringPreviewIncludesTrailingAudioExactlyOnce() {
    var queue = Phrases()
    let first = [Float](repeating: 0.3, count: Phrases.rate)
    let tail = [Float](repeating: 0.2, count: 8000)
    queue.append(first)
    XCTAssertNil(queue.nextFinal(stopping: false))
    XCTAssertEqual(queue.preview(), first)
    queue.append(tail)
    let count = queue.nextFinal(stopping: true)!
    XCTAssertEqual(Array(queue.samples.prefix(count)), first + tail)
    queue.consume(count)
    XCTAssertNil(queue.nextFinal(stopping: true))
  }

  func testLongInputRespectsPauseAndNeverDropsQueuedSpeech() {
    var queue = Phrases()
    let first = [Float](repeating: 0.2, count: 7 * Phrases.rate)
    let pause = [Float](repeating: 0, count: Phrases.rate / 2)
    let rest = (0..<(70 * Phrases.rate)).map { Float($0 % 1600) / 1600 }
    let input = first + pause + rest
    queue.append(input)
    var decoded = [Float]()
    while let n = queue.nextFinal(stopping: true) {
      if decoded.isEmpty { XCTAssertTrue((first.count..<(first.count + pause.count)).contains(n)) }
      XCTAssertGreaterThan(n, 0)
      XCTAssertLessThanOrEqual(n, Phrases.maximum)
      decoded.append(contentsOf: queue.samples.prefix(n))
      queue.consume(n)
    }
    XCTAssertEqual(decoded, input)
  }

  func testQueuedVoiceDoesNotMakeAnEarlierSilenceDecodable() throws {
    var queue = Phrases()
    queue.append([Float](repeating: 0, count: Phrases.rate * 5))
    queue.append([Float](repeating: 0.1, count: Phrases.rate))
    let silence = try XCTUnwrap(queue.nextFinal(stopping: true))
    XCTAssertFalse(queue.hasSpeech(in: silence))
    queue.consume(silence)
    XCTAssertTrue(queue.hasSpeech(in: queue.samples.count))
  }

  func testNoWordsOfferedForSilence() {
    var queue = Phrases()
    queue.append([Float](repeating: 0, count: 16000))
    XCTAssertEqual(queue.nextFinal(stopping: true), 16000)
    XCTAssertFalse(queue.hasSpeech(in: 16000))
    XCTAssertNil(queue.preview())
  }
}
