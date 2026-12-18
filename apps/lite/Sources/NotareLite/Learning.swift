//
//  Learning.swift
//  NotareLite
//
//  Session-scoped evidence for transcription corrections.
//
//  Nothing here is persisted: the model counts how often the same
//  from -> to substitution shows up in *distinct* recordings so repeated
//  agreements rank above one-offs, and it honours dismissals and approvals
//  for the rest of the session. Only short `Correction` values are stored —
//  never the transcripts they came from.
//

import Foundation

/// Ranks correction candidates observed during this session.
///
/// Suggestions still come from `Corrections.suggestions`, so the sensitive
/// string, multiword and bounded-diff protections are unchanged. Evidence is
/// capped in every dimension: at most `maxEntries` candidates, at most
/// `maxRecordingsPerEntry` distinct recordings each, and bounded dismissal
/// memory.
struct CorrectionLearning {

  private struct Entry {
    var correction: Correction
    /// Distinct recording identifiers, most recent last.
    var recordings: [UUID]
  }

  private var entries: [Entry] = []
  private struct Pair: Equatable {
    let source: String
    let replacement: String
  }
  private var dismissedPairs: [Pair] = []
  private var dismissedSources: [String] = []

  private static let maxEntries = 32
  private static let maxRecordingsPerEntry = 8
  private static let maxDismissals = 128

  init() {}

  // MARK: - Observation

  /// Learns candidates from one recording's original/edited pair.
  ///
  /// `rules` are the corrections already approved by the user; a candidate
  /// whose source is already covered is skipped. The transcript strings are
  /// used only for this call.
  mutating func observe(
    original: String,
    edited: String,
    recording: UUID,
    rules: [Correction]
  ) {
    let candidates = Corrections.suggestions(original: original, edited: edited)
    guard !candidates.isEmpty else { return }

    var approvedSources = Set<String>()
    approvedSources.reserveCapacity(rules.count)
    for rule in rules { approvedSources.insert(Self.sourceKey(rule.from)) }

    for candidate in candidates {
      let source = Self.sourceKey(candidate.from)
      let pair = Self.pairKey(candidate)
      guard !dismissedSources.contains(source), !dismissedPairs.contains(pair) else { continue }
      guard !approvedSources.contains(source) else { continue }
      record(candidate, recording: recording)
    }
  }

  // MARK: - Proposals

  /// Candidates sorted by evidence: most distinct recordings first, then
  /// alphabetically so the order is stable.
  var proposals: [Correction] {
    entries
      .map { ($0.correction, $0.recordings.count) }
      .sorted { lhs, rhs in
        if lhs.1 != rhs.1 { return lhs.1 > rhs.1 }
        let leftFrom = lhs.0.from.lowercased()
        let rightFrom = rhs.0.from.lowercased()
        if leftFrom != rightFrom { return leftFrom < rightFrom }
        return lhs.0.to.lowercased() < rhs.0.to.lowercased()
      }
      .map { $0.0 }
  }

  /// How many distinct recordings agreed on this substitution.
  func count(for item: Correction) -> Int {
    let pair = Self.pairKey(item)
    for entry in entries where Self.pairKey(entry.correction) == pair {
      return entry.recordings.count
    }
    return 0
  }

  // MARK: - Decisions

  /// Forgets the suggestion for the rest of the session.
  mutating func dismiss(_ item: Correction) {
    let pair = Self.pairKey(item)
    entries.removeAll { Self.pairKey($0.correction) == pair }
    Self.appendBounded(pair, to: &dismissedPairs)
  }

  /// Drops every other suggestion for the approved source and ignores that
  /// source for the rest of the session.
  mutating func accepted(_ item: Correction) {
    let source = Self.sourceKey(item.from)
    entries.removeAll { Self.sourceKey($0.correction.from) == source }
    Self.appendBounded(source, to: &dismissedSources)
    dismissedPairs.removeAll { $0.source == source }
  }

  // MARK: - Evidence

  private mutating func record(_ correction: Correction, recording: UUID) {
    let pair = Self.pairKey(correction)

    if let index = entries.firstIndex(where: { Self.pairKey($0.correction) == pair }) {
      var recordings = entries[index].recordings
      if recordings.contains(recording) { return }
      if recordings.count >= Self.maxRecordingsPerEntry { recordings.removeFirst() }
      recordings.append(recording)
      entries[index].recordings = recordings
      return
    }

    if entries.count >= Self.maxEntries {
      // Drop the weakest entry; ties go to the oldest.
      var weakest = 0
      for index in entries.indices.dropFirst() {
        if entries[index].recordings.count < entries[weakest].recordings.count {
          weakest = index
        }
      }
      guard entries[weakest].recordings.count == 1 else { return }
      entries.remove(at: weakest)
    }
    entries.append(Entry(correction: correction, recordings: [recording]))
  }

  private static func appendBounded<T: Equatable>(_ value: T, to values: inout [T]) {
    guard !values.contains(value) else { return }
    if values.count >= maxDismissals { values.removeFirst() }
    values.append(value)
  }

  private static func sourceKey(_ value: String) -> String {
    value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
  }

  private static func pairKey(_ item: Correction) -> Pair {
    Pair(source: sourceKey(item.from), replacement: sourceKey(item.to))
  }
}
