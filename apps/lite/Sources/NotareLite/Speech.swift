import FluidAudio
import Foundation

// Adapted from OpenWhispr 1.12.7, resources/macos-parakeet-coreml
// (MIT, OpenWhispr Team). Keep the Core ML model in process: there is no
// socket or second service that can lose the last audio when Stop arrives.
actor Speech {
  private var manager: AsrManager?

  func load(download: Bool, progress: @escaping @Sendable (Double) -> Void) async throws {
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
    guard let manager else { throw SpeechFailure.notReady }
    // Short utterances need enough frames for the acoustic front end.
    var audio = samples
    if audio.count < 16000 { audio += repeatElement(0, count: 16000 - audio.count) }
    var state = try TdtDecoderState()
    let result = try await manager.transcribe(audio, decoderState: &state)
    return result.text.trimmingCharacters(in: .whitespacesAndNewlines)
  }
}

enum SpeechFailure: Error { case notReady, microphone, empty }
