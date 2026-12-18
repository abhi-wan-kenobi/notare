import Foundation

/// Single-consumer audio queue. While a decode runs the microphone may append
/// more samples or stop. Only a final result advances the committed transcript.
struct TranscriptBuffer {
  struct Request {
    fileprivate enum Kind {
      case preview(whole: Bool)
      case final
      case retry(Int)
    }
    fileprivate let kind: Kind
    let samples: [Float]
  }
  private enum Part {
    case text(String)
    case missing([Float])
  }
  private var parts: [Part] = []
  private var phrases = Phrases()
  private var preview: (count: Int, text: String)?
  private var retryIndex = 0
  private var retainedSamples = 0
  private(set) var decoding = false
  private(set) var caption = ""
  var needsRetry: Bool { retainedSamples > 0 }
  var bufferedSamples: Int { phrases.samples.count + retainedSamples }
  var transcript: String {
    parts.compactMap { part in
      if case .text(let text) = part { return text }
      return nil
    }.joined(separator: " ")
  }

  mutating func append(_ audio: [Float]) { phrases.append(audio) }
  mutating func retry() { retryIndex = 0 }

  mutating func next(stopping: Bool, previews: Bool, previewInterval: Int = 12800) -> Request? {
    guard !decoding else { return nil }
    while let count = phrases.nextFinal(stopping: stopping) {
      defer {
        phrases.consume(count)
        preview = nil
      }
      guard phrases.hasSpeech(in: count) else { continue }
      // A suffix-only preview can never stand in for the whole phrase.
      // Reuse a complete decode only if nothing audible followed it.
      if stopping, let preview, count >= preview.count,
        !phrases.hasSpeech(in: count, from: preview.count)
      {
        parts.append(.text(preview.text))
        continue
      }
      decoding = true
      return Request(kind: .final, samples: Array(phrases.samples.prefix(count)))
    }
    if stopping {
      // Retry holes after draining the tail, in order. Never stop recording
      // because one phrase failed, and never retry a successful phrase.
      if needsRetry {
        while retryIndex < parts.count {
          let index = retryIndex
          retryIndex += 1
          if case .missing(let audio) = parts[index] {
            decoding = true
            return Request(kind: .retry(index), samples: audio)
          }
        }
      }
    } else if previews, let audio = phrases.preview(interval: previewInterval) {
      decoding = true
      return Request(kind: .preview(whole: audio.count == phrases.samples.count), samples: audio)
    }
    return nil
  }

  mutating func resolve(_ request: Request, text: String?) {
    decoding = false
    let words = text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    switch request.kind {
    case .preview(let whole):
      if whole && !words.isEmpty { preview = (request.samples.count, words) }
    case .final:
      if words.isEmpty {
        retainedSamples += request.samples.count
        parts.append(.missing(request.samples))
      } else {
        parts.append(.text(words))
      }
    case .retry(let index):
      guard !words.isEmpty else { return }
      parts[index] = .text(words)
      retainedSamples -= request.samples.count
    }
    if !words.isEmpty { caption = String(words.suffix(96)) }
  }
}
