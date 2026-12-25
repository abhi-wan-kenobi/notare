import Foundation

/// Audio still awaiting a *final* decode. Previews never advance the cursor.
/// Only one decode runs at a time; while it runs, new audio goes to MicBuffer.
struct Phrases {
  static let rate = 16000
  static let maximum = 14 * rate
  private(set) var samples: [Float] = []
  private var previewed = 0
  private var inspected = 0
  private var quiet = 0
  private var speech = false
  private var pause: Int?

  mutating func append(_ audio: [Float]) {
    samples.append(contentsOf: audio)
  }

  mutating func nextFinal(stopping: Bool) -> Int? {
    // Scan each complete 20 ms frame once. Prefer a pause after 4s;
    // continuous speech falls back to the lowest energy near the limit.
    let step = Self.rate / 50
    let limit = min(Self.maximum, samples.count)
    while inspected + step <= limit {
      let end = inspected + step
      let energy = samples[inspected..<end].reduce(Float.zero) { $0 + $1 * $1 }
      inspected = end
      if energy < Float(step) * 0.000009 {
        quiet += step
        if quiet >= Self.rate / 3 && inspected >= Self.rate * 4 {
          pause = inspected - Self.rate / 8
          break
        }
      } else {
        quiet = 0
        speech = true
      }
    }
    if let pause { return pause }
    if samples.count >= Self.maximum {
      var best = Self.maximum
      var minimum = Float.infinity
      for end in stride(from: Self.maximum, through: Self.maximum - 2 * Self.rate, by: -step) {
        let power = samples[(end - step)..<end].reduce(Float.zero) { $0 + $1 * $1 }
        if power < minimum {
          minimum = power
          best = end - step / 2
        }
      }
      return best
    }
    return stopping && !samples.isEmpty ? samples.count : nil
  }

  func hasSpeech(in count: Int, from offset: Int = 0) -> Bool {
    let step = Self.rate / 50
    for start in stride(from: offset, to: count, by: step) {
      let frame = samples[start..<min(start + step, count)]
      if frame.reduce(Float.zero, { $0 + $1 * $1 }) >= Float(frame.count) * 0.000009 {
        return true
      }
    }
    return false
  }

  mutating func preview(interval: Int = Self.rate * 4 / 5) -> [Float]? {
    guard speech, samples.count - previewed >= interval else { return nil }
    previewed = samples.count
    return Array(samples.suffix(6 * Self.rate))
  }

  mutating func consume(_ count: Int) {
    samples.removeFirst(count)
    previewed = 0
    inspected = 0
    quiet = 0
    speech = false
    pause = nil
  }
}
