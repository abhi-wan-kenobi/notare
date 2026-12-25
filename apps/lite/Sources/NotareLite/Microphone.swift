import AVFoundation
import Foundation

// The engine's tap is not on the main actor. All conversion belongs to the
// tap, and a single synchronous drain fences Stop against an in-flight tap.
final class MicBuffer: @unchecked Sendable {
  private let lock = NSLock()
  private var queue: [Float] = []
  private var accepting = true
  private var failed = false
  private var level: Float = 0
  private let converter: AVAudioConverter
  private let output: AVAudioFormat

  init(source: AVAudioFormat) throws {
    guard source.sampleRate > 0, source.channelCount > 0,
      let dest = AVAudioFormat(
        commonFormat: .pcmFormatFloat32, sampleRate: 16000, channels: 1, interleaved: false),
      let converter = AVAudioConverter(from: source, to: dest)
    else { throw SpeechFailure.microphone }
    self.converter = converter
    output = dest
  }

  func receive(_ buffer: AVAudioPCMBuffer) {
    lock.lock()
    defer { lock.unlock() }
    guard accepting, !failed else { return }
    // Bound memory if a Core ML call becomes unresponsive.
    guard queue.count < Phrases.rate * 120, buffer.format == converter.inputFormat else {
      failed = true
      return
    }
    let count = ceil(Double(buffer.frameLength) * output.sampleRate / buffer.format.sampleRate)
    guard
      let converted = AVAudioPCMBuffer(
        pcmFormat: output, frameCapacity: AVAudioFrameCount(count) + 32)
    else {
      failed = true
      return
    }
    var supplied = false
    var error: NSError?
    let status = converter.convert(to: converted, error: &error) { _, flag in
      if supplied {
        flag.pointee = .noDataNow
        return nil
      }
      supplied = true
      flag.pointee = .haveData
      return buffer
    }
    guard status != .error, let channel = converted.floatChannelData?[0] else {
      failed = true
      return
    }
    let data = UnsafeBufferPointer(start: channel, count: Int(converted.frameLength))
    if data.isEmpty { return }
    queue.append(contentsOf: data)
    let rms = sqrt(data.reduce(Float(0)) { $0 + $1 * $1 } / Float(data.count))
    level = min(1, max(rms * 12, level * 0.7))
  }

  func install(on input: AVAudioInputNode, format: AVAudioFormat) {
    input.installTap(onBus: 0, bufferSize: 2048, format: format) { [self] data, _ in
      receive(data)
    }
  }

  func drain(stop: Bool) -> (audio: [Float], level: Float, failed: Bool) {
    lock.lock()
    defer { lock.unlock() }
    if stop { accepting = false }
    let batch = queue
    queue = []
    return (batch, level, failed)
  }
}

/// Serialize graph work off the UI thread. Keep the graph, never a live tap,
/// between hotkey presses. Rebuild it on route changes or startup failures.
actor Microphone {
  private var idle: AVAudioEngine?
  private var active: AVAudioEngine?

  func start() throws -> MicBuffer {
    guard active == nil else { throw SpeechFailure.microphone }
    let engine = idle ?? AVAudioEngine()
    idle = nil
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    let sink = try MicBuffer(source: format)
    sink.install(on: input, format: format)
    engine.prepare()
    do { try engine.start() } catch {
      input.removeTap(onBus: 0)
      throw error
    }
    active = engine
    return sink
  }

  func stop() {
    guard let engine = active else { return }
    active = nil
    if engine.isRunning { idle = engine }
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    engine.reset()
  }
}
