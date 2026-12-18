import FluidAudio
import Foundation

// Adapted from OpenWhispr 1.12.7, resources/macos-parakeet-coreml
// (MIT, OpenWhispr Team). Keep the Core ML model in process: there is no
// socket or second service that can lose the last audio when Stop arrives.
actor Speech {
  private var manager: AsrManager?
  private var whisper: WhisperEngine?

  func load(
    model: SpeechModel = .parakeet, download: Bool, progress: @escaping @Sendable (Double) -> Void
  ) async throws {
    // Release the previous runtime before allocating the other model.
    manager = nil
    whisper = nil
    if model == .whisper {
      let url = try await WhisperEngine.prepare(download: download, progress: progress)
      whisper = try WhisperEngine(url: url)
      return
    }
    let models: AsrModels
    if download {
      models = try await AsrModels.downloadAndLoad(version: .v3, encoderPrecision: .int8) { state in
        progress(state.fractionCompleted)
      }
    } else {
      models = try AsrModels.loadLocal(
        from: AsrModels.defaultCacheDirectory(for: .v3), version: .v3)
    }
    let blank = max(AsrModelVersion.v3.blankId, (models.vocabulary.keys.max() ?? -1) + 1)
    let recognizer = AsrManager(config: ASRConfig(tdtConfig: TdtConfig(blankId: blank)))
    try await recognizer.loadModels(models)
    manager = recognizer
  }

  func transcribe(_ samples: [Float]) async throws -> String {
    if let whisper { return try whisper.transcribe(samples) }
    guard let manager else { throw SpeechFailure.notReady }
    // Short utterances need enough frames for the acoustic front end.
    var audio = samples
    if audio.count < 16000 { audio += repeatElement(0, count: 16000 - audio.count) }
    var state = try TdtDecoderState()
    try Task.checkCancellation()
    let result = try await manager.transcribe(audio, decoderState: &state)
    return result.text.trimmingCharacters(in: .whitespacesAndNewlines)
  }
}

enum SpeechFailure: Error { case notReady, microphone }
