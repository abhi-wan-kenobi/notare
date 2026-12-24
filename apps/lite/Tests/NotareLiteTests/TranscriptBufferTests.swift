import XCTest

@testable import NotareLite

final class TranscriptBufferTests: XCTestCase {
  private let speech = [Float](repeating: 0.12, count: Phrases.rate)
  private let silence = [Float](repeating: 0, count: Phrases.rate / 2)

  func testStopReusesWholePreviewIfOnlySilenceFollows() throws {
    var queue = TranscriptBuffer()
    queue.append(speech)
    let preview = try XCTUnwrap(queue.next(stopping: false, previews: true))
    queue.append(silence)
    XCTAssertNil(queue.next(stopping: true, previews: true))
    queue.resolve(preview, text: "please send it")
    XCTAssertNil(queue.next(stopping: true, previews: true))
    XCTAssertEqual(queue.transcript, "please send it")
    XCTAssertEqual(queue.bufferedSamples, 0)
  }

  func testLateSpeechOrSuffixPreviewMustDecodeTheWholePhrase() throws {
    for seconds in [1, 7] {
      var queue = TranscriptBuffer()
      for _ in 0..<seconds { queue.append(speech) }
      let probe = try XCTUnwrap(queue.next(stopping: false, previews: true))
      if seconds == 1 { queue.append(speech) }
      queue.resolve(probe, text: "partial")
      let final = try XCTUnwrap(queue.next(stopping: true, previews: true))
      XCTAssertEqual(final.samples.count, max(2, seconds) * Phrases.rate)
      queue.resolve(final, text: "complete sentence")
      XCTAssertNil(queue.next(stopping: true, previews: true))
      XCTAssertEqual(queue.transcript, "complete sentence")
    }
  }

  func testMissingMiddleDoesNotEndRecordingOrLoseTheTail() throws {
    var queue = TranscriptBuffer()
    for part in ["first", nil, "third"] {
      for _ in 0..<4 { queue.append(speech) }
      queue.append(silence)
      let segment = try XCTUnwrap(queue.next(stopping: false, previews: false))
      queue.resolve(segment, text: part)
    }
    queue.append(speech)
    let tail = try XCTUnwrap(queue.next(stopping: true, previews: false))
    queue.resolve(tail, text: "last")
    let gap = try XCTUnwrap(queue.next(stopping: true, previews: false))
    queue.resolve(gap, text: nil)
    XCTAssertNil(queue.next(stopping: true, previews: false))
    XCTAssertTrue(queue.needsRetry)
    XCTAssertEqual(queue.transcript, "first third last")
    queue.retry()
    let retry = try XCTUnwrap(queue.next(stopping: true, previews: false))
    XCTAssertEqual(gap.samples, retry.samples)
    queue.resolve(retry, text: "second")
    XCTAssertNil(queue.next(stopping: true, previews: false))
    XCTAssertEqual(queue.transcript, "first second third last")
    XCTAssertEqual(queue.bufferedSamples, 0)
    XCTAssertFalse(queue.needsRetry)
  }

  func testStopDoesNotDecodeWordlessAudioAgainUntilAskedTo() throws {
    var queue = TranscriptBuffer()
    queue.append(speech)
    let noise = try XCTUnwrap(queue.next(stopping: true, previews: false))
    queue.resolve(noise, text: "")
    XCTAssertNil(queue.next(stopping: true, previews: false))
    XCTAssertTrue(queue.needsRetry)
    XCTAssertEqual(queue.pendingSamples, 0)
    queue.retry()
    let again = try XCTUnwrap(queue.next(stopping: true, previews: false))
    XCTAssertEqual(again.samples, noise.samples)
    queue.resolve(again, text: "quiet words")
    XCTAssertEqual(queue.transcript, "quiet words")
    XCTAssertFalse(queue.needsRetry)
  }

  func testThirtyMinutesOfContinuousSpeechUsesBoundedAudioAndPreservesSamples() throws {
    var queue = TranscriptBuffer()
    var received = 0
    var submitted = 0
    for second in 1...1800 {
      queue.append(speech)
      received += speech.count
      if let request = queue.next(stopping: false, previews: false) {
        submitted += request.samples.count
        queue.resolve(request, text: "part \(second)")
      }
      XCTAssertLessThan(queue.bufferedSamples, Phrases.maximum)
      XCTAssertEqual(submitted + queue.bufferedSamples, received)
    }
    let last = try XCTUnwrap(queue.next(stopping: true, previews: false))
    submitted += last.samples.count
    queue.resolve(last, text: "end marker")
    XCTAssertEqual(submitted, 1800 * Phrases.rate)
    XCTAssertTrue(queue.transcript.hasSuffix("end marker"))
  }
}
