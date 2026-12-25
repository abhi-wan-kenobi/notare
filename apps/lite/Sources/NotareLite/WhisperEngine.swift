import CryptoKit
import FluidAudio
import Foundation
import whisper

enum SpeechModel: String, CaseIterable, Identifiable, Sendable {
  case parakeet, whisper
  var id: String { rawValue }
  var name: String { self == .parakeet ? "Parakeet TDT v3" : "Whisper Large v3 Turbo" }
  var size: String { self == .parakeet ? "510 MB" : "874 MB" }
  var installed: Bool {
    switch self {
    case .parakeet:
      return AsrModels.modelsExist(at: AsrModels.defaultCacheDirectory(for: .v3), version: .v3)
    case .whisper:
      return (try? WhisperEngine.file.resourceValues(forKeys: [.fileSizeKey]).fileSize)
        == WhisperEngine.fileSize
    }
  }
}

// One delegate per download. Only the serial task delegate queue installs
// the observation; a progress callback may run on any thread.
private final class ModelProgress: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
  private let report: @Sendable (Double) -> Void
  private var observation: NSKeyValueObservation?

  init(report: @escaping @Sendable (Double) -> Void) { self.report = report }

  func urlSession(_ session: URLSession, didCreateTask task: URLSessionTask) {
    observation = task.progress.observe(\.completedUnitCount, options: [.old, .new]) {
      [report] _, change in
      let percent = WhisperEngine.fileSize / 100
      let completed = Int(change.newValue ?? 0)
      guard completed / percent > Int(change.oldValue ?? 0) / percent else { return }
      report(min(0.99, Double(completed) / Double(WhisperEngine.fileSize)))
    }
  }
}

// Owned exclusively by the Speech actor. Never share a whisper context
// between a preview and a final decode, or carry prompts across dictations.
final class WhisperEngine {
  static let fileSize = 874_188_075
  static let file = URL.applicationSupportDirectory.appending(
    path: "NotareLite/Models/ggml-large-v3-turbo-q8_0.bin")
  private static let source = URL(
    string:
      "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v3-turbo-q8_0.bin"
  )!
  private static let expected = "317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1"
  private let context: OpaquePointer

  static func verify(_ url: URL) throws {
    let handle = try FileHandle(forReadingFrom: url)
    defer { try? handle.close() }
    guard try handle.seekToEnd() == UInt64(fileSize) else { throw SpeechFailure.notReady }
    try handle.seek(toOffset: 0)
    var hash = SHA256()
    while let data = try handle.read(upToCount: 1024 * 1024), !data.isEmpty {
      try Task.checkCancellation()
      hash.update(data: data)
    }
    let digest = hash.finalize().map { String(format: "%02x", $0) }.joined()
    guard digest == expected else { throw SpeechFailure.notReady }
  }

  static func prepare(download: Bool, progress: @escaping @Sendable (Double) -> Void) async throws
    -> URL
  {
    if !download {
      try verify(file)
      return file
    }
    let manager = FileManager.default
    let directory = file.deletingLastPathComponent()
    try manager.createDirectory(at: directory, withIntermediateDirectories: true)
    // Download to a temporary file. Only a verified model replaces a known
    // good install, even if an interrupted download returned HTTP 200.
    let (temporary, response) = try await URLSession.shared.download(
      from: source, delegate: ModelProgress(report: progress))
    defer { try? manager.removeItem(at: temporary) }
    guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw SpeechFailure.notReady }
    try verify(temporary)
    progress(1)
    if manager.fileExists(atPath: file.path) {
      _ = try manager.replaceItemAt(file, withItemAt: temporary)
    } else {
      try manager.moveItem(at: temporary, to: file)
    }
    return file
  }

  init(url: URL) throws {
    var params = whisper_context_default_params()
    params.use_gpu = true
    guard let loaded = whisper_init_from_file_with_params(url.path, params) else {
      throw SpeechFailure.notReady
    }
    context = loaded
  }

  deinit { whisper_free(context) }

  func transcribe(_ samples: [Float]) throws -> String {
    guard !samples.isEmpty else { return "" }
    var params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY)
    params.n_threads = Int32(min(6, max(1, ProcessInfo.processInfo.activeProcessorCount - 1)))
    params.no_context = true
    params.translate = false
    params.no_timestamps = true
    params.print_progress = false
    params.print_realtime = false
    params.print_special = false
    params.print_timestamps = false
    params.temperature_inc = 0
    params.greedy.best_of = 1
    let status = "auto".withCString { language in
      params.language = language
      return samples.withUnsafeBufferPointer { audio in
        whisper_full(context, params, audio.baseAddress, Int32(audio.count))
      }
    }
    guard status == 0 else { throw SpeechFailure.notReady }
    var result = ""
    for i in 0..<whisper_full_n_segments(context) {
      if let text = whisper_full_get_segment_text(context, i) { result += String(cString: text) }
    }
    return result.trimmingCharacters(in: .whitespacesAndNewlines)
  }
}
