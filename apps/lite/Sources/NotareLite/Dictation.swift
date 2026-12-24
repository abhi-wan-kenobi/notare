import AVFoundation
import AppKit
import Combine

@MainActor
final class Dictation: ObservableObject {
  enum Phase: Equatable { case setup, loading, ready, starting, listening, finishing }
  @Published private(set) var speechModel: SpeechModel
  @Published private(set) var phase: Phase = .setup
  @Published private(set) var message = "Download Parakeet to start"
  @Published private(set) var preview = ""
  @Published private(set) var level: Float = 0
  @Published private(set) var lastText = ""
  /// The latest dictation with unrecognized speech. Retrying it is optional and
  /// never blocks the next recording. Held in memory only.
  @Published private(set) var missed: TranscriptBuffer?
  /// Words already delivered from the dictation being retried.
  private var retrying: String?
  @Published private(set) var cleanup: CleanupConfig
  private var captureCleanup = CleanupConfig()
  private var captureContext = CleanupContext.general
  private var lastWarmup: (model: String, time: ContinuousClock.Instant)?
  private var learning = CorrectionLearning()
  private var lastRecording = UUID()
  let history: DictationHistory
  var showHistory: (() -> Void)?
  @Published private(set) var proposals: [Correction] = []
  @Published private(set) var rules: [Correction]
  @Published var shortcutError = false
  @Published var paste: Bool { didSet { defaults.set(paste, forKey: "paste") } }
  @Published var restore: Bool { didSet { defaults.set(restore, forKey: "restore") } }
  @Published var learn: Bool {
    didSet {
      defaults.set(learn, forKey: "learn")
      if !learn {
        learning = CorrectionLearning()
        proposals.removeAll()
        delivery.cancel()
      }
    }
  }
  @Published var showWords: Bool { didSet { defaults.set(showWords, forKey: "showWords") } }
  @Published var shortcut: Int {
    didSet {
      defaults.set(shortcut, forKey: "shortcut")
      registerShortcut?()
    }
  }
  var registerShortcut: (() -> Void)?
  var showSettings: (() -> Void)?
  private let defaults: UserDefaults
  private let delivery = Delivery()
  private let speech = Speech()
  private let microphone = Microphone()
  private var mic: MicBuffer?
  private var pulse: Task<Void, Never>?
  private var interrupted = false
  private var transcript = TranscriptBuffer()
  private var lastInput = ContinuousClock.now
  private var cancelStart = false

  init(defaults: UserDefaults = .standard, historyDirectory: URL? = nil) {
    self.defaults = defaults
    let selectedModel =
      SpeechModel(rawValue: defaults.string(forKey: "speechModel") ?? "") ?? .parakeet
    speechModel = selectedModel
    message = "Download \(selectedModel.name) to start"
    history = DictationHistory(defaults: defaults, directory: historyDirectory)
    cleanup =
      defaults.data(forKey: "cleanup").flatMap {
        try? JSONDecoder().decode(CleanupConfig.self, from: $0)
      } ?? CleanupConfig()
    defaults.register(defaults: ["paste": true, "restore": true, "learn": false, "showWords": true])
    paste = defaults.bool(forKey: "paste")
    restore = defaults.bool(forKey: "restore")
    learn = defaults.bool(forKey: "learn")
    showWords = defaults.bool(forKey: "showWords")
    let selected = defaults.integer(forKey: "shortcut")
    shortcut = HotKey.labels.indices.contains(selected) ? selected : 0
    rules =
      (try? JSONDecoder().decode([Correction].self, from: defaults.data(forKey: "rules") ?? Data()))
      ?? []
  }

  func setCleanup(_ config: CleanupConfig) {
    cleanup = config
    defaults.set(try? JSONEncoder().encode(config), forKey: "cleanup")
  }

  var busy: Bool { phase == .listening || phase == .finishing || phase == .starting }
  var installed: Bool { speechModel.installed }

  func selectModel(_ model: SpeechModel) {
    guard !busy, phase != .loading, model != speechModel else { return }
    speechModel = model
    defaults.set(model.rawValue, forKey: "speechModel")
    phase = .setup
    message = "Download \(model.name) to start"
    if installed { prepare(download: false) }
  }

  func prepare(download: Bool) {
    guard phase == .setup else { return }
    phase = .loading
    let model = speechModel
    message = download ? "Downloading \(model.name)…" : "Opening \(model.name)…"
    Task {
      do {
        try await speech.load(model: model, download: download) { [weak self] value in
          Task { @MainActor in
            guard self?.phase == .loading else { return }
            self?.message =
              value >= 1 ? "Preparing \(model.name)…" : "Downloading · \(Int(value * 100))%"
          }
        }
        message = "Ready"
        phase = .ready
      } catch {
        message = "Model unavailable. Check your connection and free space, then retry."
        phase = .setup
        showSettings?()
      }
    }
  }

  func toggle() {
    switch phase {
    case .listening: stop()
    case .starting:
      cancelStart = true
      message = "Cancelling…"
    case .ready:
      phase = .starting
      message = "Starting…"
      cancelStart = false
      captureCleanup = cleanup
      let target = NSWorkspace.shared.frontmostApplication
      captureContext = cleanup.context.resolved(for: target?.bundleIdentifier)
      let authorized = AVCaptureDevice.authorizationStatus(for: .audio) == .authorized
      if !authorized && paste { delivery.captureTarget(target) }
      Task {
        if !authorized {
          let allowed = await AVCaptureDevice.requestAccess(for: .audio)
          guard allowed, !cancelStart else {
            delivery.cancel()
            phase = .ready
            message = allowed ? "Cancelled" : "Allow microphone access in System Settings."
            if !allowed { showSettings?() }
            return
          }
        }
        guard !cancelStart else {
          delivery.cancel()
          phase = .ready
          message = "Cancelled"
          return
        }
        // Open the device in parallel with the potentially slow AX focus lookup.
        async let opening = microphone.start()
        if !paste { delivery.cancel() } else if authorized { delivery.captureTarget(target) }
        do { mic = try await opening } catch {
          message = "Microphone unavailable. Check your input device."
          delivery.cancel()
          phase = .ready
          showSettings?()
          return
        }
        if cancelStart {
          await microphone.stop()
          mic = nil
          delivery.cancel()
          phase = .ready
          message = "Cancelled"
          return
        }
        interrupted = false
        preview = ""
        transcript = TranscriptBuffer()
        lastInput = .now
        message = "Listening"
        phase = .listening
        let config = captureCleanup
        if config.provider == .localOllama,
          lastWarmup?.model != config.model
            || (lastWarmup?.time.duration(to: .now) ?? .zero) > .seconds(180)
        {
          lastWarmup = (config.model, .now)
          Task { try? await CleanupAPI.warmLocal(config) }
        }
        pulse = Task { [weak self] in
          while !Task.isCancelled {
            try? await Task.sleep(nanoseconds: 80_000_000)
            guard !Task.isCancelled, let self else { return }
            self.tick()
          }
        }
      }
    case .setup, .loading: showSettings?()
    case .finishing: break
    }
  }

  func retryMissed() {
    guard phase == .ready, let buffer = missed else { return }
    missed = nil
    transcript = buffer
    transcript.retry()
    retrying = buffer.transcript
    // Focus may have changed since the recording. Never auto-paste a retry.
    interrupted = true
    phase = .finishing
    message = "Retrying…"
    pump()
  }

  private func tick() {
    guard let mic, phase == .listening else { return }
    let chunk = mic.drain(stop: false)
    if !chunk.audio.isEmpty { lastInput = .now }
    transcript.append(chunk.audio)
    level = chunk.level
    if chunk.failed || lastInput.duration(to: .now) > .seconds(4)
      || transcript.pendingSamples > 120 * Phrases.rate
      || transcript.retainedSamples > 1800 * Phrases.rate
    {
      interrupted = true
      stop()
    } else {
      pump()
    }
  }

  private func stop() {
    guard let mic else { return }
    pulse?.cancel()
    pulse = nil
    level = 0
    message = "Finishing…"
    phase = .finishing
    Task {
      await microphone.stop()
      let tail = mic.drain(stop: true)
      self.mic = nil
      interrupted = interrupted || tail.failed
      transcript.append(tail.audio)
      pump()
    }
  }

  private func pump() {
    // An in-flight preview can finish while the input tap is still draining.
    // Wait for both owners, then consume the tail exactly once.
    let stopping = phase == .finishing
    guard !transcript.decoding, !stopping || mic == nil else { return }
    guard
      let request = transcript.next(
        stopping: stopping, previews: showWords,
        previewInterval: speechModel == .whisper ? 32000 : 12800)
    else {
      if stopping { finish(transcript) }
      return
    }
    Task {
      let text = try? await speech.transcribe(request.samples)
      transcript.resolve(request, text: text)
      if phase == .listening {
        preview = transcript.caption
      } else if phase == .finishing {
        pump()
      }
    }
  }

  func finish(_ captured: TranscriptBuffer) {
    preview = ""
    transcript = TranscriptBuffer()
    let original = captured.transcript
    let incomplete = captured.needsRetry
    if incomplete { missed = captured }
    // Both describe this recording only. The next one starts clean.
    let interrupted = self.interrupted
    self.interrupted = false
    let delivered = retrying
    retrying = nil
    if delivered == original {
      message = "Still couldn’t recognize the missing speech"
      phase = .ready
      return
    }
    guard !original.isEmpty else {
      delivery.cancel()
      message =
        interrupted
        ? "Microphone interrupted"
        : incomplete ? "Couldn’t recognize speech · retry from the menu bar" : "No speech detected"
      phase = .ready
      if interrupted { showSettings?() }
      return
    }
    lastRecording = UUID()
    let corrected = Corrections.apply(rules, to: original)
    // A settings change during capture never opts an existing recording into
    // remote processing. Interrupted or retried speech is always kept local.
    var config = !interrupted && cleanup == captureCleanup ? cleanup : CleanupConfig()
    if config.provider != .off { config.context = captureContext }
    if config.provider != .off { message = "Cleaning up…" }
    Task {
      let cleaned = await Cleanup.run(corrected, config: config) { config, text in
        try await CleanupAPI.generate(config, text: text)
      }
      lastText = cleaned.text
      if interrupted {
        message = "Saved in Last dictation · review before copying"
        delivery.cancel()
        showSettings?()
      } else {
        let result = await delivery.deliver(
          cleaned.text, paste: paste, restore: restore, learn: learn
        ) {
          [weak self] original, edited in
          guard let self, self.learn else { return }
          self.suggest(original: original, edited: edited)
        }
        if result != .copied && result != .pasted {
          message = result.message
          showSettings?()
        } else if let failure = cleaned.failure {
          message = "\(result.message) original · \(failure.message)"
        } else {
          message = result.message
        }
      }
      if incomplete { message += " · some speech wasn’t recognized" }
      history.record(original: original, text: cleaned.text)
      phase = .ready
    }
  }

  func discardMissed() { missed = nil }

  func clearLast() {
    guard !busy else { return }
    delivery.cancel()
    learning = CorrectionLearning()
    proposals = []
    lastText = ""
    message = "Cleared"
  }

  func copy(_ text: String) {
    let board = NSPasteboard.general
    board.clearContents()
    message = board.setString(text, forType: .string) ? "Copied" : "Couldn’t copy"
  }

  func suggest(original: String, edited: String) {
    learning.observe(original: original, edited: edited, recording: lastRecording, rules: rules)
    proposals = learning.proposals
    if !proposals.isEmpty {
      message = "Review corrections in Notare Lite"
    } else {
      message = "No word changes found. Add a replacement manually."
    }
  }

  func observations(_ item: Correction) -> Int { learning.count(for: item) }

  func dismiss(_ item: Correction) {
    learning.dismiss(item)
    proposals = learning.proposals
  }

  func save(_ item: Correction) {
    let source = item.from.trimmingCharacters(in: .whitespacesAndNewlines)
    let target = item.to.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !source.isEmpty, !target.isEmpty, source != target, source.count <= 100,
      target.count <= 100,
      !(source + target).contains(where: { $0.isNewline })
    else { return }
    rules.removeAll { $0.from.caseInsensitiveCompare(source) == .orderedSame }
    rules.append(Correction(from: source, to: target))
    learning.accepted(item)
    proposals = learning.proposals
    persist()
  }

  func remove(_ rule: Correction) {
    rules.removeAll { $0.id == rule.id }
    persist()
  }

  private func persist() {
    if let data = try? JSONEncoder().encode(rules) { defaults.set(data, forKey: "rules") }
  }
}
