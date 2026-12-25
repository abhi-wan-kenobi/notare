import Combine
import Darwin
import Foundation

struct DictationRecord: Codable, Identifiable, Equatable {
  let id: UUID
  let date: Date
  /// What speech recognition heard, before corrections.
  let original: String
  /// What was delivered (or saved for review).
  let text: String
}

enum HistoryRetention: String, CaseIterable, Identifiable {
  case off
  case session
  case sevenDays
  case thirtyDays

  var id: String { rawValue }

  var title: String {
    switch self {
    case .off: return "Off"
    case .session: return "This session"
    case .sevenDays: return "7 days"
    case .thirtyDays: return "30 days"
    }
  }

  var isPersistent: Bool { self == .sevenDays || self == .thirtyDays }

  var days: Int? {
    switch self {
    case .sevenDays: return 7
    case .thirtyDays: return 30
    case .off, .session: return nil
    }
  }
}

/// Dictation text kept by Lite. Clipboard contents are never read.
///
/// The default is session-only: entries live in memory and disappear on quit.
/// Persistent modes write a JSON file under Application Support. The parent
/// directory is private (0700), the file is private (0600) and replaced
/// atomically. Entries are capped and persistent entries expire on load as
/// well as whenever the history window is shown.
@MainActor
final class DictationHistory: ObservableObject {
  @Published private(set) var records: [DictationRecord] = []
  /// Entries from this session that were not written to disk. They are only
  /// saved after the user explicitly asks.
  @Published private(set) var unsavedCount = 0
  @Published private(set) var failure: String?
  @Published var retention: HistoryRetention {
    didSet { applyRetentionChange(from: oldValue) }
  }

  private static let retentionKey = "history.retention"
  private static let byteLimit = 16 * 1024 * 1024
  private static var defaultDirectory: URL {
    FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("NotareLite/History", isDirectory: true)
  }

  private let defaults: UserDefaults
  private let directory: URL
  private let limit: Int
  /// Record ids that only exist in memory, even though persistence is on.
  private var sessionOnly: Set<UUID> = []
  private var unreadableFile = false

  private var fileURL: URL { directory.appendingPathComponent("dictations.json") }

  init(
    defaults: UserDefaults = .standard, directory: URL? = nil, limit: Int = 500
  ) {
    self.defaults = defaults
    self.directory = directory ?? Self.defaultDirectory
    self.limit = max(1, limit)
    retention =
      HistoryRetention(rawValue: defaults.string(forKey: Self.retentionKey) ?? "") ?? .session
    // Init never removes anything: a session-only start leaves any existing
    // file alone (and so can't touch a user's real history when tests use
    // isolated defaults). Turning persistence off deletes the file explicitly.
    if retention.isPersistent { load() }
  }

  func record(original: String, text: String, date: Date = Date()) {
    guard retention != .off else { return }
    let delivered = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !delivered.isEmpty else { return }
    let record = DictationRecord(
      id: UUID(), date: date,
      original: original.trimmingCharacters(in: .whitespacesAndNewlines), text: delivered)
    expire(now: date)
    records.insert(record, at: records.firstIndex { $0.date <= date } ?? records.endIndex)
    if !retention.isPersistent { sessionOnly.insert(record.id) }
    trim()
    if retention.isPersistent { save() }
    updateUnsaved()
  }

  func delete(_ record: DictationRecord) {
    records.removeAll { $0.id == record.id }
    sessionOnly.remove(record.id)
    if retention.isPersistent { save() }
    updateUnsaved()
  }

  func clearAll() {
    records.removeAll()
    sessionOnly.removeAll()
    updateUnsaved()
    removeFile()
  }

  /// Drops the in-memory entries the user declined to keep on disk.
  func discardSessionEntries() {
    records.removeAll { sessionOnly.contains($0.id) }
    sessionOnly.removeAll()
    updateUnsaved()
  }

  /// Explicit consent to write this session's earlier entries to disk.
  func saveSessionEntries() {
    guard retention.isPersistent, !sessionOnly.isEmpty else { return }
    save(includingSession: true)
    if failure == nil {
      sessionOnly.removeAll()
      updateUnsaved()
    }
  }

  /// Drops expired persistent entries. Called on load and by the history
  /// window while it is active.
  func prune(now: Date = Date()) {
    guard retention.isPersistent else { return }
    if expire(now: now) { save() }
  }

  func dismissFailure() { failure = nil }

  private func applyRetentionChange(from old: HistoryRetention) {
    guard old != retention else { return }
    defaults.set(retention.rawValue, forKey: Self.retentionKey)
    if retention.isPersistent {
      // Do not promote session-only entries without the user's consent.
      if !old.isPersistent {
        sessionOnly = Set(records.map(\.id))
        load()
      }
      prune()
    } else if retention == .off {
      records.removeAll()
      sessionOnly.removeAll()
      removeFile()
    } else {
      sessionOnly = Set(records.map(\.id))
      removeFile()
    }
    updateUnsaved()
  }

  private func updateUnsaved() {
    unsavedCount = sessionOnly.count
  }

  @discardableResult
  private func expire(now: Date) -> Bool {
    guard let days = retention.days else { return false }
    let cutoff = now.addingTimeInterval(-Double(days) * 86_400)
    guard let firstExpired = records.firstIndex(where: { $0.date < cutoff }) else { return false }
    records.removeSubrange(firstExpired...)
    sessionOnly.formIntersection(records.map(\.id))
    updateUnsaved()
    return true
  }

  private func trim() {
    guard records.count > limit else { return }
    records = Array(records.prefix(limit))
    sessionOnly.formIntersection(records.map(\.id))
  }

  private func load() {
    guard FileManager.default.fileExists(atPath: fileURL.path) else { return }
    do {
      let handle = try FileHandle(forReadingFrom: fileURL)
      defer { try? handle.close() }
      guard let data = try handle.read(upToCount: Self.byteLimit + 1),
        data.count <= Self.byteLimit
      else { throw CocoaError(.fileReadCorruptFile) }
      let decoded = try JSONDecoder().decode([DictationRecord].self, from: data)
      unreadableFile = false
      records.append(contentsOf: decoded.filter { !sessionOnly.contains($0.id) })
      records.sort { $0.date > $1.date }
      let before = records.count
      expire(now: Date())
      trim()
      updateUnsaved()
      if records.count != before { save() }
    } catch {
      unreadableFile = true
      failure = "Couldn't read dictation history: \(error.localizedDescription)"
    }
  }

  private func save(includingSession: Bool = false) {
    guard retention.isPersistent else { return }
    guard !unreadableFile else {
      failure =
        "History could not be read. New entries are in memory only. Clear All to reset storage."
      return
    }
    let persisted =
      includingSession || sessionOnly.isEmpty
      ? records : records.filter { !sessionOnly.contains($0.id) }
    guard !persisted.isEmpty else {
      removeFile()
      return
    }
    do {
      try ensureDirectory()
      let data = try JSONEncoder().encode(persisted)
      guard data.count <= Self.byteLimit else {
        failure = "History storage is full. Delete some older dictations to save new ones."
        return
      }
      let temporary = directory.appendingPathComponent("dictations.json.tmp")
      try? FileManager.default.removeItem(at: temporary)
      guard
        FileManager.default.createFile(
          atPath: temporary.path, contents: data, attributes: [.posixPermissions: 0o600])
      else { throw CocoaError(.fileWriteNoPermission) }
      let status = temporary.path.withCString { source in
        fileURL.path.withCString { target in rename(source, target) }
      }
      guard status == 0 else {
        try? FileManager.default.removeItem(at: temporary)
        throw CocoaError(.fileWriteUnknown)
      }
      try? FileManager.default.setAttributes(
        [.posixPermissions: 0o600], ofItemAtPath: fileURL.path)
      failure = nil
    } catch {
      failure = "Couldn't save dictation history: \(error.localizedDescription)"
    }
  }

  private func ensureDirectory() throws {
    let manager = FileManager.default
    var isDirectory: ObjCBool = false
    if manager.fileExists(atPath: directory.path, isDirectory: &isDirectory) {
      guard isDirectory.boolValue else { throw CocoaError(.fileWriteInvalidFileName) }
    } else {
      try manager.createDirectory(
        at: directory, withIntermediateDirectories: true,
        attributes: [.posixPermissions: 0o700])
    }
    try manager.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)
  }

  private func removeFile() {
    do {
      if FileManager.default.fileExists(atPath: fileURL.path) {
        try FileManager.default.removeItem(at: fileURL)
      }
      unreadableFile = false
      failure = nil
    } catch {
      failure = "Couldn't clear dictation history: \(error.localizedDescription)"
    }
  }
}
