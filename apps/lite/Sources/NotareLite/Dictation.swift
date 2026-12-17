import AVFoundation
import AppKit
import Combine
import FluidAudio

@MainActor
final class Dictation: ObservableObject {
  enum Phase: Equatable { case setup, loading, ready, listening, finishing, retry }
  @Published private(set) var phase: Phase = .setup
  @Published private(set) var message = "Download Parakeet to start"
  @Published private(set) var preview = ""
  @Published private(set) var level: Float = 0
  @Published private(set) var lastText = ""
  @Published private(set) var cleanup: CleanupConfig
  private var captureCleanup = CleanupConfig()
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
  private var mic: Microphone?
  private var pulse: Task<Void, Never>?
  private var decoding = false
  private var interrupted = false
  private var phrases = Phrases()
  private var confirmed = ""
  private var lastInput = Date()
  private var preparingMic = false

  init(defaults: UserDefaults = .standard, historyDirectory: URL? = nil) {
    self.defaults = defaults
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

  var busy: Bool { phase == .listening || phase == .finishing || preparingMic }
  var installed: Bool {
    AsrModels.modelsExist(at: AsrModels.defaultCacheDirectory(for: .v3), version: .v3)
  }

  func prepare(download: Bool) {
    guard phase == .setup else { return }
    phase = .loading
    message = download ? "Downloading Parakeet…" : "Opening Parakeet…"
    Task {
      do {
        try await speech.load(download: download) { [weak self] value in
          Task { @MainActor in
            guard self?.phase == .loading else { return }
            self?.message = value >= 1 ? "Preparing Core ML…" : "Downloading · \(Int(value * 100))%"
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
    case .ready:
      guard !preparingMic else { return }
      delivery.captureTarget()
      captureCleanup = cleanup
      preparingMic = true
      Task {
        defer { preparingMic = false }
        guard await AVCaptureDevice.requestAccess(for: .audio) else {
          message = "Allow microphone access in System Settings."
          delivery.cancel()
          showSettings?()
          return
        }
        do { mic = try Microphone() } catch {
          message = "Microphone unavailable. Check your input device."
          delivery.cancel()
          showSettings?()
          return
        }
        interrupted = false
        preview = ""
        confirmed = ""
        phrases = Phrases()
        lastInput = Date()
        message = "Listening"
        phase = .listening
        pulse = Task { [weak self] in
          while !Task.isCancelled {
            try? await Task.sleep(nanoseconds: 80_000_000)
            guard !Task.isCancelled else { return }
            guard let self else { return }
            self.tick()
          }
        }
      }
    case .retry:
      // Focus may have changed during recovery. Never auto-paste a retry.
      interrupted = true
      phase = .finishing
      message = "Retrying…"
      pump()
    case .setup, .loading: showSettings?()
    case .finishing: break
    }
  }

  private func tick() {
    guard let mic, phase == .listening else { return }
    let chunk = mic.buffer.drain(stop: false)
    if !chunk.audio.isEmpty { lastInput = Date() }
    phrases.append(chunk.audio)
    level = chunk.level
    if chunk.failed || !mic.running || Date().timeIntervalSince(lastInput) > 4
      || phrases.samples.count > 120 * Phrases.rate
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
    let tail = mic.stop()
    self.mic = nil
    interrupted = interrupted || tail.failed
    phrases.append(tail.audio)
    level = 0
    message = "Finishing…"
    phase = .finishing
    pump()
  }

  // Stop can arrive inside either await. The existing job owns the next
  // pump; queued samples are consumed only after a successful final decode.
  private func pump() {
    guard !decoding else { return }
    let finalCount = phrases.nextFinal(stopping: phase == .finishing)
    if let n = finalCount, !phrases.hasSpeech(in: n) {
      phrases.consume(n)
      if phase == .finishing { pump() }
      return
    }
    let audio: [Float]
    if let n = finalCount {
      audio = Array(phrases.samples.prefix(n))
    } else if phase == .finishing {
      finish()
      return
    } else if showWords, let probe = phrases.preview() {
      audio = probe
    } else {
      return
    }
    decoding = true
    Task {
      do {
        let text = try await speech.transcribe(audio)
        if let n = finalCount {
          // Don't consume a voiced but undecoded middle segment. Retry must
          // start at this exact boundary, preserving the confirmed prefix.
          guard !text.isEmpty else { throw SpeechFailure.empty }
          if !confirmed.isEmpty { confirmed += " " }
          confirmed += text
          phrases.consume(n)
          preview = String(confirmed.suffix(96))
        } else if phase == .listening && !text.isEmpty {
          preview = String(text.suffix(96))
        }
      } catch {
        if finalCount != nil {
          decoding = false
          pulse?.cancel()
          pulse = nil
          if let tail = mic?.stop() { phrases.append(tail.audio) }
          mic = nil
          level = 0
          preview = ""
          if !confirmed.isEmpty { lastText = Corrections.apply(rules, to: confirmed) }
          delivery.cancel()
          message = "Couldn’t finish. Retry or discard the audio."
          phase = .retry
          showSettings?()
          return
        }
      }
      decoding = false
      if phase == .finishing { pump() }
    }
  }

  private func finish() {
    phrases = Phrases()
    preview = ""
    guard !confirmed.isEmpty else {
      delivery.cancel()
      message = interrupted ? "Microphone interrupted" : "No speech detected"
      phase = .ready
      if interrupted { showSettings?() }
      return
    }
    let original = confirmed
    let corrected = Corrections.apply(rules, to: original)
    confirmed = ""
    // A settings change during capture never opts an existing recording into
    // remote processing. Interrupted/partial speech is always kept local.
    let config = !interrupted && cleanup == captureCleanup ? cleanup : CleanupConfig()
    if config.provider != .off { message = "Cleaning up…" }
    Task {
      let cleaned = await Cleanup.run(corrected, config: config) { config, text in
        try await CleanupAPI.generate(config, text: text)
      }
      lastText = cleaned.text
      history.record(original: original, text: cleaned.text)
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
      phase = .ready
    }
  }

  func discard() {
    guard phase == .retry else { return }
    phrases = Phrases()
    confirmed = ""
    preview = ""
    delivery.cancel()
    message = "Discarded"
    phase = .ready
  }

  func clearLast() {
    guard !busy else { return }
    delivery.cancel()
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
    let candidates = Corrections.suggestions(original: original, edited: edited)
    for item in candidates
    where !proposals.contains(where: { $0.from == item.from && $0.to == item.to }) {
      proposals.append(item)
    }
    if !candidates.isEmpty {
      message = "Review corrections in Notare Lite"
    } else {
      message = "No word changes found. Add a replacement manually."
    }
  }

  func dismiss(_ item: Correction) { proposals.removeAll { $0.id == item.id } }

  func save(_ item: Correction) {
    let source = item.from.trimmingCharacters(in: .whitespacesAndNewlines)
    let target = item.to.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !source.isEmpty, !target.isEmpty, source != target, source.count <= 100,
      target.count <= 100,
      !(source + target).contains(where: { $0.isNewline })
    else { return }
    rules.removeAll { $0.from.caseInsensitiveCompare(source) == .orderedSame }
    rules.append(Correction(from: source, to: target))
    proposals.removeAll { $0.from.caseInsensitiveCompare(source) == .orderedSame }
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
