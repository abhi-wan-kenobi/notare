import Foundation
import XCTest

@testable import NotareLite

final class HistoryTests: XCTestCase {
  private var defaults: UserDefaults!
  private var suite: String!
  private var directory: URL!

  override func setUp() async throws {
    suite = "HistoryTests-\(UUID().uuidString)"
    defaults = UserDefaults(suiteName: suite)!
    directory = FileManager.default.temporaryDirectory
      .appendingPathComponent(suite, isDirectory: true)
  }

  override func tearDown() async throws {
    defaults.removePersistentDomain(forName: suite)
    try? FileManager.default.removeItem(at: directory)
  }

  private var file: URL { directory.appendingPathComponent("dictations.json") }

  @MainActor
  private func makeHistory() -> DictationHistory {
    DictationHistory(defaults: defaults, directory: directory)
  }

  private func persisted() -> [DictationRecord] {
    guard let data = try? Data(contentsOf: file) else { return [] }
    return (try? JSONDecoder().decode([DictationRecord].self, from: data)) ?? []
  }

  @MainActor
  func testDefaultsToSessionOnlyAndWritesNothing() {
    let history = makeHistory()
    XCTAssertEqual(history.retention, .session)
    history.record(original: "hello there", text: "Hello, there.")
    XCTAssertEqual(history.records.count, 1)
    XCTAssertEqual(history.records.first?.original, "hello there")
    XCTAssertEqual(history.records.first?.text, "Hello, there.")
    XCTAssertEqual(history.unsavedCount, 1)
    XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
    XCTAssertFalse(FileManager.default.fileExists(atPath: directory.path))
  }

  @MainActor
  func testSessionInitNeverTouchesExistingFile() throws {
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let existing = try JSONEncoder().encode([
      DictationRecord(id: UUID(), date: Date(), original: "kept", text: "Kept.")
    ])
    try existing.write(to: file)

    let history = makeHistory()
    XCTAssertEqual(history.retention, .session)
    XCTAssertTrue(history.records.isEmpty)
    XCTAssertEqual(try Data(contentsOf: file), existing)
    XCTAssertNil(history.failure)
    history.record(original: "private", text: "Private.")
    history.retention = .sevenDays
    history.record(original: "new", text: "New.")
    XCTAssertEqual(persisted().map(\.text), ["New.", "Kept."])
    XCTAssertEqual(history.unsavedCount, 1)
  }

  @MainActor
  func testOffStoresNothing() {
    defaults.set(HistoryRetention.off.rawValue, forKey: "history.retention")
    let history = makeHistory()
    history.record(original: "ignored", text: "Ignored.")
    XCTAssertTrue(history.records.isEmpty)
    XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
  }

  @MainActor
  func testPersistentWriteIsPrivateAndReloads() throws {
    let history = makeHistory()
    history.retention = .sevenDays
    history.record(original: "hello", text: "Hello.")
    XCTAssertTrue(FileManager.default.fileExists(atPath: file.path))

    let attributes = try FileManager.default.attributesOfItem(atPath: file.path)
    XCTAssertEqual((attributes[.posixPermissions] as? NSNumber)?.intValue, 0o600)
    let directoryAttributes = try FileManager.default.attributesOfItem(atPath: directory.path)
    XCTAssertEqual((directoryAttributes[.posixPermissions] as? NSNumber)?.intValue, 0o700)
    XCTAssertTrue(
      FileManager.default.fileExists(
        atPath: directory.appendingPathComponent("dictations.json.tmp").path) == false)

    let reopened = makeHistory()
    XCTAssertEqual(reopened.retention, .sevenDays)
    XCTAssertEqual(reopened.records.map(\.text), ["Hello."])
    XCTAssertEqual(reopened.unsavedCount, 0)
    XCTAssertNil(reopened.failure)
  }

  @MainActor
  func testSessionEntriesAreNotPromotedWithoutConsent() {
    let history = makeHistory()
    history.record(original: "early", text: "Early entry.")
    history.retention = .thirtyDays
    XCTAssertEqual(history.unsavedCount, 1)
    XCTAssertTrue(persisted().isEmpty)

    history.record(original: "later", text: "Later entry.")
    XCTAssertEqual(history.unsavedCount, 1)
    XCTAssertEqual(persisted().map(\.text), ["Later entry."])

    history.saveSessionEntries()
    XCTAssertEqual(history.unsavedCount, 0)
    XCTAssertEqual(Set(persisted().map(\.text)), ["Early entry.", "Later entry."])
  }

  @MainActor
  func testDiscardSessionEntriesKeepsPersistedOnes() {
    let history = makeHistory()
    history.record(original: "memory", text: "Memory entry.")
    history.retention = .thirtyDays
    history.record(original: "saved", text: "Saved entry.")
    XCTAssertEqual(history.unsavedCount, 1)
    XCTAssertEqual(persisted().map(\.text), ["Saved entry."])
    history.discardSessionEntries()
    XCTAssertEqual(history.records.map(\.text), ["Saved entry."])
    XCTAssertEqual(history.unsavedCount, 0)
  }

  @MainActor
  func testExpiryRunsOnLoadAndPrune() {
    let history = makeHistory()
    history.retention = .sevenDays
    history.record(
      original: "old", text: "Old entry.", date: Date().addingTimeInterval(-8 * 86_400))
    // Recording does not expire; loading the persisted file does.
    XCTAssertEqual(history.records.count, 1)
    XCTAssertEqual(persisted().count, 1)

    let reopened = makeHistory()
    XCTAssertTrue(reopened.records.isEmpty)
    XCTAssertTrue(persisted().isEmpty)
  }

  @MainActor
  func testPruneDropsExpiredWindowEntries() {
    let history = makeHistory()
    history.retention = .sevenDays
    history.record(
      original: "stale", text: "Stale entry.", date: Date().addingTimeInterval(-8 * 86_400))
    XCTAssertEqual(history.records.count, 1)
    history.prune()
    XCTAssertTrue(history.records.isEmpty)
    XCTAssertTrue(persisted().isEmpty)
  }

  @MainActor
  func testDisablingPersistenceClearsFile() {
    let history = makeHistory()
    history.retention = .sevenDays
    history.record(original: "hello", text: "Hello.")
    XCTAssertTrue(FileManager.default.fileExists(atPath: file.path))
    history.retention = .session
    XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
    XCTAssertEqual(history.records.count, 1)
  }

  @MainActor
  func testClearAllRemovesRecordsAndFile() {
    let history = makeHistory()
    history.retention = .sevenDays
    history.record(original: "hello", text: "Hello.")
    history.clearAll()
    XCTAssertTrue(history.records.isEmpty)
    XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
    XCTAssertTrue(makeHistory().records.isEmpty)
  }

  @MainActor
  func testDeleteRemovesFromDisk() {
    let history = makeHistory()
    history.retention = .sevenDays
    history.record(original: "first", text: "First.")
    history.record(original: "second", text: "Second.")
    let first = history.records.first { $0.text == "First." }!
    history.delete(first)
    XCTAssertEqual(makeHistory().records.map(\.text), ["Second."])
  }

  @MainActor
  func testEntriesAreCappedNewestFirst() {
    let history = DictationHistory(defaults: defaults, directory: directory, limit: 3)
    history.retention = .sevenDays
    for index in 0..<5 {
      history.record(
        original: "entry \(index)", text: "Entry \(index).",
        date: Date().addingTimeInterval(Double(index)))
    }
    XCTAssertEqual(history.records.count, 3)
    XCTAssertEqual(history.records.map(\.text), ["Entry 4.", "Entry 3.", "Entry 2."])
    XCTAssertEqual(makeHistory().records.map(\.text), ["Entry 4.", "Entry 3.", "Entry 2."])
  }

  @MainActor
  func testBlankDeliveriesAreIgnored() {
    let history = makeHistory()
    history.record(original: "", text: "   ")
    XCTAssertTrue(history.records.isEmpty)
  }

  @MainActor
  func testCorruptFileSurfacesFailureWithoutCrashing() throws {
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try Data("not json".utf8).write(to: file)
    defaults.set(HistoryRetention.sevenDays.rawValue, forKey: "history.retention")
    let history = makeHistory()
    XCTAssertTrue(history.records.isEmpty)
    XCTAssertNotNil(history.failure)
    history.record(original: "private", text: "Private.")
    XCTAssertEqual(try Data(contentsOf: file), Data("not json".utf8))
    history.clearAll()
    history.record(original: "new", text: "New.")
    XCTAssertEqual(persisted().map(\.text), ["New."])
  }

  @MainActor
  func testFailedOptInDoesNotClaimSessionTextWasSaved() throws {
    let history = makeHistory()
    history.record(original: "session", text: "Session.")
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try Data("invalid".utf8).write(to: file)
    history.retention = .sevenDays
    history.saveSessionEntries()
    XCTAssertNotNil(history.failure)
    XCTAssertEqual(history.unsavedCount, 1)
    try FileManager.default.removeItem(at: file)
    history.clearAll()
    history.record(original: "after reset", text: "After reset.")
    XCTAssertEqual(makeHistory().records.map(\.text), ["After reset."])
  }

  @MainActor
  func testSaveFailureIsSurfaced() {
    let history = makeHistory()
    history.retention = .sevenDays
    // A regular file where the directory should be forces a write failure.
    try? FileManager.default.removeItem(at: directory)
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try? Data().write(to: directory.appendingPathComponent("blocker"))
    let blocked = DictationHistory(
      defaults: defaults,
      directory: directory.appendingPathComponent("blocker"),
      limit: 10)
    blocked.retention = .sevenDays
    blocked.record(original: "hello", text: "Hello.")
    XCTAssertNotNil(blocked.failure)
    XCTAssertEqual(blocked.records.count, 1)
  }
}
