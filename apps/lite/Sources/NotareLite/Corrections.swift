//
//  Corrections.swift
//  NotareLite
//
//  Learning and application of user-approved transcription corrections.
//
//  Adapted from OpenWhispr's correction learner
//  (`src/utils/correctionLearner.js`, MIT License). The JavaScript original
//  learns custom-dictionary words by diffing the original transcript against
//  the user's edited text. This Swift port keeps the core ideas — word
//  tokenization, LCS word alignment, Levenshtein ratio filtering and an
//  everyday-word stop list — and adds phrase-level mappings, sensitive-string
//  rejection, bounded work for long dictations and a literal whole-word /
//  whole-phrase replacement engine.
//
//  Suggestions are never applied automatically: the app presents them and
//  only rules the user accepts are passed to `apply(_:to:)`.
//

import Foundation

/// A single user-approved replacement: the misheard `from` text and the
/// corrected `to` text. Both values are short words or phrases.
struct Correction: Identifiable, Codable, Equatable {
  let id: UUID
  let from: String
  let to: String

  init(from: String, to: String) {
    self.id = UUID()
    self.from = from
    self.to = to
  }
}

enum Corrections {

  // MARK: - Public API

  /// Compares a dictation with the user's edited version and proposes
  /// minimal word or short-phrase replacements.
  ///
  /// Only substitutions are learned: pure insertions (appended notes),
  /// deletions, punctuation-only edits, case-only edits and wholesale
  /// rewrites produce no suggestions.
  static func suggestions(original: String, edited: String) -> [Correction] {
    guard !original.isEmpty, !edited.isEmpty, original != edited else { return [] }

    // Skip the identical prefix and suffix before tokenizing. A token cap
    // would silently drop a late edit in a long dictation; trimming the
    // unchanged text keeps the compared region (and memory) small instead.
    let core = differingCore(original, edited)
    let originalTokens = tokenizeWords(core.original, limit: maxTokensPerSide)
    let editedTokens = tokenizeWords(core.edited, limit: maxTokensPerSide)
    guard !originalTokens.isEmpty, !editedTokens.isEmpty else { return [] }

    // Case-only and punctuation-only edits leave the token stream intact.
    if originalTokens.map(\.lower) == editedTokens.map(\.lower) { return [] }

    var corrections: [Correction] = []
    var seen = Set<String>()

    func consider(_ fromTokens: [WordToken], _ toTokens: [WordToken]) {
      guard corrections.count < maxSuggestionCount else { return }
      // A secret can sit next to the edit inside the same whitespace unit
      // (an address, a URL, an identifier); check the whole unit so the
      // edit never leaks context the token-level filter cannot see.
      guard !isSensitiveUnit(fromTokens, in: core.original),
        !isSensitiveUnit(toTokens, in: core.edited)
      else { return }
      guard let correction = makeCorrection(fromTokens: fromTokens, toTokens: toTokens) else {
        return
      }
      let key = correction.from.lowercased() + "\u{1F}" + correction.to.lowercased()
      guard seen.insert(key).inserted else { return }
      corrections.append(correction)
    }

    // Skip identical leading/trailing tokens; they act as anchors proving
    // that this is a local edit rather than a full rewrite.
    var prefix = 0
    while prefix < originalTokens.count,
      prefix < editedTokens.count,
      originalTokens[prefix].lower == editedTokens[prefix].lower
    {
      prefix += 1
    }
    var suffix = 0
    while suffix < originalTokens.count - prefix,
      suffix < editedTokens.count - prefix,
      originalTokens[originalTokens.count - 1 - suffix].lower
        == editedTokens[editedTokens.count - 1 - suffix].lower
    {
      suffix += 1
    }

    let originalMiddle = Array(originalTokens[prefix..<(originalTokens.count - suffix)])
    let editedMiddle = Array(editedTokens[prefix..<(editedTokens.count - suffix)])
    if originalMiddle.isEmpty && editedMiddle.isEmpty { return [] }

    let anchorCount = prefix + suffix
    // A wholesale rewrite is not a set of corrections. With anchors the
    // edit is already local; without them, compare the texts themselves.
    if anchorCount == 0,
      isLikelyRewrite(originalTokens, editedTokens)
    {
      return []
    }

    if originalMiddle.count <= maxAlignmentTokens, editedMiddle.count <= maxAlignmentTokens {
      for run in substitutionRuns(originalMiddle, editedMiddle) {
        consider(run.from, run.to)
      }
    } else {
      // Very long, heavily edited dictations: a greedy bounded diff
      // replaces the O(n*m) alignment so memory and time stay bounded.
      for run in boundedRuns(originalMiddle, editedMiddle) {
        consider(run.from, run.to)
      }
    }

    return corrections
  }

  /// Applies approved rules literally, case-insensitively, only at whole
  /// word / whole phrase boundaries. Matches are found on the original text
  /// and replacements are written back in one pass, so rules never cascade.
  static func apply(_ rules: [Correction], to text: String) -> String {
    guard !rules.isEmpty, !text.isEmpty else { return text }

    let prepared = prepareRules(rules)
    guard !prepared.isEmpty else { return text }

    let tokens = tokenizeWords(text, limit: maxApplyTokens)
    var tokenIndex: [String: [Int]] = [:]
    tokenIndex.reserveCapacity(min(tokens.count, 8_192))
    for (position, token) in tokens.enumerated() {
      tokenIndex[token.lower, default: []].append(position)
    }

    var matches: [AppliedMatch] = []
    matches.reserveCapacity(min(maxReplacements, prepared.count * 4))
    var literalScans = 0

    for rule in prepared {
      guard matches.count < maxScannedMatches else { break }
      if let literal = rule.literal {
        // Literal rules scan the whole text, so cap how many run.
        guard literalScans < maxLiteralRuleScans else { continue }
        literalScans += 1
        findLiteralMatches(needle: literal, rule: rule, text: text, matches: &matches)
      } else if let first = rule.tokens.first,
        let positions = tokenIndex[first]
      {
        findTokenMatches(
          rule: rule,
          tokens: tokens,
          positions: positions,
          text: text,
          matches: &matches)
      }
    }
    guard !matches.isEmpty else { return text }

    matches.sort { lhs, rhs in
      if lhs.range.lowerBound != rhs.range.lowerBound {
        return lhs.range.lowerBound < rhs.range.lowerBound
      }
      if lhs.length != rhs.length { return lhs.length > rhs.length }
      return lhs.order < rhs.order
    }

    // Earliest match wins; at the same start the longest match wins.
    var selected: [AppliedMatch] = []
    var cursor = text.startIndex
    for match in matches {
      guard match.range.lowerBound >= cursor else { continue }
      selected.append(match)
      cursor = match.range.upperBound
      if selected.count >= maxReplacements { break }
    }
    guard !selected.isEmpty else { return text }

    var result = ""
    result.reserveCapacity(text.count + selected.count * 8)
    var position = text.startIndex
    for match in selected {
      result.append(contentsOf: text[position..<match.range.lowerBound])
      result.append(contentsOf: match.replacement)
      position = match.range.upperBound
    }
    result.append(contentsOf: text[position...])
    return result
  }

  // MARK: - Limits

  private static let maxTokensPerSide = 20_000
  private static let maxAlignmentTokens = 600
  private static let maxSuggestionCount = 8
  private static let maxRuleTokens = 4
  private static let maxRuleCharacters = 64
  private static let maxDistanceRatio = 0.65
  private static let minimumReplacementCharacters = 3
  private static let maxUnitCharacters = 256
  private static let maxApplyRules = 512
  private static let maxApplyTokens = 200_000
  private static let maxScannedMatches = 16_384
  private static let maxLiteralRuleScans = 64
  private static let maxReplacements = 4_096

  // Everyday words that are content edits, not vocabulary. Ported from the
  // OpenWhispr stop list; two-letter words are dropped earlier by length.
  private static let commonWords: Set<String> = [
    "the", "and", "for", "not", "with", "you", "this", "but", "his", "from",
    "they", "say", "her", "she", "will", "one", "all", "would", "there",
    "their", "what", "out", "about", "who", "get", "which", "when", "make",
    "can", "like", "time", "just", "him", "know", "take", "into", "year",
    "your", "good", "some", "could", "them", "see", "other", "than", "then",
    "now", "look", "only", "come", "over", "think", "also", "back", "after",
    "use", "two", "how", "our", "work", "first", "well", "way", "even", "new",
    "want", "because", "any", "these", "give", "day", "most", "are", "was",
    "were", "been", "has", "had", "did", "does", "said", "went", "made", "got",
    "came", "took", "saw", "knew", "thought", "where", "why", "here", "very",
    "much", "many", "still", "too", "again", "off", "down", "never", "every",
    "own", "same", "another", "both", "each", "few", "more", "less", "last",
    "next", "while", "before", "through", "under", "between", "should",
    "might", "must", "being", "have", "that", "its", "yes", "okay",
  ]

  // MARK: - Tokenization

  private struct WordToken {
    let text: String
    let lower: String
    let range: Range<String.Index>
  }

  /// A token is a maximal run of letters, numbers, underscores and internal
  /// hyphens (so "COVID-19" stays one term). Apostrophes separate tokens so a
  /// possessive does not hide the corrected word.
  private static func isTokenCharacter(_ character: Character) -> Bool {
    if character.isLetter || character.isNumber { return true }
    switch character {
    case "-", "_":
      return true
    default:
      return false
    }
  }

  private static func isWordCharacter(_ character: Character) -> Bool {
    character.isLetter || character.isNumber
  }

  private static func tokenizeWords(
    _ text: String,
    limit: Int = 20_000
  ) -> [WordToken] {
    var tokens: [WordToken] = []
    tokens.reserveCapacity(min(text.count / 4, limit))

    var index = text.startIndex
    while index < text.endIndex, tokens.count < limit {
      guard isTokenCharacter(text[index]) else {
        index = text.index(after: index)
        continue
      }
      var end = index
      while end < text.endIndex, isTokenCharacter(text[end]) {
        end = text.index(after: end)
      }

      // Trim leading/trailing hyphens or underscores used as punctuation.
      var start = index
      while start < end, !text[start].isLetter, !text[start].isNumber {
        start = text.index(after: start)
      }
      var trimmedEnd = end
      while trimmedEnd > start {
        let previous = text.index(before: trimmedEnd)
        if text[previous].isLetter || text[previous].isNumber { break }
        trimmedEnd = previous
      }

      if start < trimmedEnd {
        let value = String(text[start..<trimmedEnd])
        tokens.append(WordToken(text: value, lower: value.lowercased(), range: start..<trimmedEnd))
      }
      index = end
    }
    return tokens
  }

  /// Returns the parts of the two texts that actually differ, expanded
  /// outward to whole whitespace-delimited units. The scan is linear and
  /// allocates only the differing middle, so a late edit in a long
  /// dictation is still seen even though the tokenizer has a cap.
  private static func differingCore(
    _ original: String,
    _ edited: String
  ) -> (original: String, edited: String) {
    var originalStart = original.startIndex
    var editedStart = edited.startIndex
    while originalStart < original.endIndex,
      editedStart < edited.endIndex,
      original[originalStart] == edited[editedStart]
    {
      originalStart = original.index(after: originalStart)
      editedStart = edited.index(after: editedStart)
    }

    // Rewind both sides over the same shared prefix. At a word-ending
    // insertion one cursor is already on whitespace (or end-of-text) while
    // the other is inside the word. Keeping different anchors shifts the diff.
    rewindToUnitStart(&originalStart, in: original)
    rewindToUnitStart(&editedStart, in: edited)

    var originalEnd = original.endIndex
    var editedEnd = edited.endIndex
    while originalEnd > originalStart, editedEnd > editedStart {
      let originalPrevious = original.index(before: originalEnd)
      let editedPrevious = edited.index(before: editedEnd)
      guard original[originalPrevious] == edited[editedPrevious] else { break }
      originalEnd = originalPrevious
      editedEnd = editedPrevious
    }
    advanceToUnitBoundary(&originalEnd, in: original)
    advanceToUnitBoundary(&editedEnd, in: edited)
    // Keep one neighbouring unit on each side: unchanged words act as
    // anchors proving the edit is local rather than a rewrite, and every
    // step is bounded so a long dictation stays cheap.
    extendUnitBackward(&originalStart, in: original)
    extendUnitBackward(&editedStart, in: edited)
    extendUnitForward(&originalEnd, in: original)
    extendUnitForward(&editedEnd, in: edited)

    return (
      String(original[originalStart..<originalEnd]),
      String(edited[editedStart..<editedEnd])
    )
  }

  /// Include the preceding word when the edit sits exactly at its end.
  private static func rewindToUnitStart(
    _ position: inout String.Index,
    in text: String
  ) {
    while position > text.startIndex, !text[text.index(before: position)].isWhitespace {
      position = text.index(before: position)
    }
  }

  /// Moves a split point forward to the next unit boundary, so a cut never
  /// lands inside a word. A matched suffix can end mid-word ("keet" inside
  /// "Parakeet"), so the whole unit stays on the compared side.
  private static func advanceToUnitBoundary(
    _ position: inout String.Index,
    in text: String
  ) {
    while position < text.endIndex, !text[position].isWhitespace {
      position = text.index(after: position)
    }
  }

  private static func extendUnitBackward(
    _ position: inout String.Index,
    in text: String
  ) {
    var steps = 0
    while position > text.startIndex, steps < maxUnitCharacters,
      text[text.index(before: position)].isWhitespace
    {
      position = text.index(before: position)
      steps += 1
    }
    while position > text.startIndex, steps < maxUnitCharacters,
      !text[text.index(before: position)].isWhitespace
    {
      position = text.index(before: position)
      steps += 1
    }
  }

  private static func extendUnitForward(
    _ position: inout String.Index,
    in text: String
  ) {
    var steps = 0
    while position < text.endIndex, steps < maxUnitCharacters, text[position].isWhitespace {
      position = text.index(after: position)
      steps += 1
    }
    while position < text.endIndex, steps < maxUnitCharacters, !text[position].isWhitespace {
      position = text.index(after: position)
      steps += 1
    }
  }

  /// True when the whitespace-delimited unit around these tokens carries a
  /// secret. Email addresses and URLs split into several tokens, so the
  /// token-level filter alone would miss them and learn part of the address.
  private static func isSensitiveUnit(_ tokens: [WordToken], in text: String) -> Bool {
    guard let first = tokens.first, let last = tokens.last else { return false }
    var start = first.range.lowerBound
    var end = last.range.upperBound
    var steps = 0
    while start > text.startIndex, steps < maxUnitCharacters,
      !text[text.index(before: start)].isWhitespace
    {
      start = text.index(before: start)
      steps += 1
    }
    steps = 0
    while end < text.endIndex, steps < maxUnitCharacters, !text[end].isWhitespace {
      end = text.index(after: end)
      steps += 1
    }
    // Never learn a partial token when an overlong unit exceeds the safety scan.
    if start > text.startIndex && !text[text.index(before: start)].isWhitespace { return true }
    if end < text.endIndex && !text[end].isWhitespace { return true }
    guard start < end else { return false }
    return isSensitive(String(text[start..<end]))
  }

  // MARK: - Distance

  private static func boundedEditDistance(_ a: String, _ b: String) -> Int {
    let lhs = Array(a.lowercased())
    let rhs = Array(b.lowercased())
    if lhs == rhs { return 0 }
    if lhs.isEmpty { return rhs.count }
    if rhs.isEmpty { return lhs.count }

    var previous = Array(0...rhs.count)
    var current = [Int](repeating: 0, count: rhs.count + 1)
    for i in 1...lhs.count {
      current[0] = i
      for j in 1...rhs.count {
        let cost = lhs[i - 1] == rhs[j - 1] ? 0 : 1
        current[j] = min(previous[j] + 1, min(current[j - 1] + 1, previous[j - 1] + cost))
      }
      swap(&previous, &current)
    }
    return previous[rhs.count]
  }

  // MARK: - Candidate validation

  private static func makeCorrection(fromTokens: [WordToken], toTokens: [WordToken]) -> Correction?
  {
    guard !fromTokens.isEmpty, !toTokens.isEmpty else { return nil }
    guard fromTokens.count <= maxRuleTokens, toTokens.count <= maxRuleTokens else { return nil }
    // A correction may merge words ("pair a keet" -> "Parakeet") but must
    // not grow into appended text.
    guard toTokens.count <= fromTokens.count else { return nil }
    // Multiword sources may carry connecting words; single tokens and the
    // corrected side must be at least two characters.
    guard toTokens.allSatisfy({ $0.text.count >= 2 }) else { return nil }
    if fromTokens.count == 1 {
      guard fromTokens[0].text.count >= 2 else { return nil }
    } else {
      guard
        fromTokens.allSatisfy({
          $0.text.count >= 2 || ($0.text.count == 1 && $0.text.first?.isLetter == true)
        })
      else { return nil }
    }

    let from = fromTokens.map(\.text).joined(separator: " ")
    let to = toTokens.map(\.text).joined(separator: " ")
    guard from.count <= maxRuleCharacters, to.count <= maxRuleCharacters else { return nil }
    guard !from.contains("\n"), !to.contains("\n") else { return nil }

    let fromLower = fromTokens.map(\.lower).joined()
    let toLower = toTokens.map(\.lower).joined()
    guard fromLower != toLower else { return nil }
    guard toLower.count >= minimumReplacementCharacters else { return nil }
    guard toLower.contains(where: { $0.isLetter }) else { return nil }

    if toTokens.count == 1, commonWords.contains(toTokens[0].lower) { return nil }

    guard !isSensitive(from), !isSensitive(to) else { return nil }

    let distance = boundedEditDistance(fromLower, toLower)
    guard distance > 0 else { return nil }
    let maxLength = max(fromLower.count, toLower.count)
    guard maxLength > 0 else { return nil }
    guard Double(distance) / Double(maxLength) <= maxDistanceRatio else { return nil }

    // A single-character fix between two short lowercase words ("cat" ->
    // "car") is an ordinary typo, not vocabulary worth learning. Longer
    // terms such as "notare" -> "notary" still qualify.
    if fromTokens.count == 1, toTokens.count == 1,
      distance <= 1,
      min(fromLower.count, toLower.count) < 5,
      isPlainLowercase(fromTokens[0].text),
      isPlainLowercase(toTokens[0].text)
    {
      return nil
    }

    return Correction(from: from, to: to)
  }

  /// True when the two token streams differ so broadly that the edit is a
  /// rewrite. Uses character distance for short texts and token overlap for
  /// long ones so the check stays cheap.
  private static func isLikelyRewrite(_ original: [WordToken], _ edited: [WordToken]) -> Bool {
    let from = original.map(\.lower).joined(separator: " ")
    let to = edited.map(\.lower).joined(separator: " ")

    if from.count <= 400, to.count <= 400 {
      let distance = boundedEditDistance(from, to)
      let maxLength = max(from.count, to.count)
      guard maxLength > 0 else { return true }
      return Double(distance) / Double(maxLength) > maxDistanceRatio
    }

    let originalSet = Set(original.map(\.lower))
    let editedSet = Set(edited.map(\.lower))
    return originalSet.isDisjoint(with: editedSet)
  }

  private static func isPlainLowercase(_ token: String) -> Bool {
    token.unicodeScalars.allSatisfy {
      $0.isASCII && CharacterSet.lowercaseLetters.contains($0)
    }
  }

  /// Email addresses, URLs, long digit runs and long opaque identifiers are
  /// treated as sensitive and never learned.
  private static func isSensitive(_ value: String) -> Bool {
    let lower = value.lowercased()
    if lower.contains("@") || lower.contains("://") || lower.contains("www.") { return true }

    var digitRun = 0
    for character in value {
      if character.isNumber {
        digitRun += 1
        if digitRun >= 7 { return true }
      } else {
        digitRun = 0
      }
    }

    let compactCount = value.reduce(into: 0) { count, character in
      if character.isLetter || character.isNumber { count += 1 }
    }
    if compactCount >= 16,
      value.contains(where: { $0.isNumber }),
      value.contains(where: { $0.isLetter })
    {
      return true
    }
    return false
  }

  // MARK: - Word alignment

  /// Returns `(deletedTokens, insertedTokens)` runs that sit between matched
  /// anchor tokens. Pure insertions or deletions yield no substitution.
  private static func substitutionRuns(
    _ original: [WordToken],
    _ edited: [WordToken]
  ) -> [(from: [WordToken], to: [WordToken])] {
    let operations = alignTokens(original, edited)
    var runs: [(from: [WordToken], to: [WordToken])] = []
    var deleted: [WordToken] = []
    var inserted: [WordToken] = []
    deleted.reserveCapacity(8)
    inserted.reserveCapacity(8)

    func flush() {
      if !deleted.isEmpty, !inserted.isEmpty {
        runs.append((from: deleted, to: inserted))
      }
      deleted.removeAll(keepingCapacity: true)
      inserted.removeAll(keepingCapacity: true)
    }

    for operation in operations {
      if operation.0 != nil, operation.1 != nil {
        flush()
      } else if let originalIndex = operation.0 {
        deleted.append(original[originalIndex])
      } else if let editedIndex = operation.1 {
        inserted.append(edited[editedIndex])
      }
    }
    flush()
    return runs
  }

  private static func alignTokens(
    _ original: [WordToken],
    _ edited: [WordToken]
  ) -> [(Int?, Int?)] {
    let m = original.count
    let n = edited.count
    if m == 0 { return edited.indices.map { (nil, Optional($0)) } }
    if n == 0 { return original.indices.map { (Optional($0), nil) } }

    let originalLower = original.map(\.lower)
    let editedLower = edited.map(\.lower)
    let stride = n + 1
    var table = [Int32](repeating: 0, count: (m + 1) * stride)

    for i in 1...m {
      let row = i * stride
      let previousRow = row - stride
      let token = originalLower[i - 1]
      for j in 1...n {
        if token == editedLower[j - 1] {
          table[row + j] = table[previousRow + j - 1] + 1
        } else {
          table[row + j] = max(table[previousRow + j], table[row + j - 1])
        }
      }
    }

    var operations: [(Int?, Int?)] = []
    operations.reserveCapacity(m + n)
    var i = m
    var j = n
    while i > 0 || j > 0 {
      if i > 0, j > 0, originalLower[i - 1] == editedLower[j - 1] {
        operations.append((Int?(i - 1), Int?(j - 1)))
        i -= 1
        j -= 1
      } else if j > 0, i == 0 || table[i * stride + j - 1] >= table[(i - 1) * stride + j] {
        operations.append((nil, Int?(j - 1)))
        j -= 1
      } else {
        operations.append((Int?(i - 1), nil))
        i -= 1
      }
    }
    return Array(operations.reversed())
  }

  /// Bounded fallback for middles too large for the alignment table. Runs a
  /// greedy diff with a small lookahead window instead of an O(n*m) table,
  /// so memory stays flat and time stays linear.
  private static func boundedRuns(
    _ original: [WordToken],
    _ edited: [WordToken]
  ) -> [(from: [WordToken], to: [WordToken])] {
    // A middle that shares almost no token with its edited form is a
    // rewrite, not a set of corrections.
    let originalSet = Set(original.map(\.lower))
    var shared = 0
    for token in edited where originalSet.contains(token.lower) { shared += 1 }
    guard shared >= max(2, edited.count / 10) else { return [] }

    let lookahead = 4
    var runs: [(from: [WordToken], to: [WordToken])] = []
    var i = 0
    var j = 0

    while i < original.count, j < edited.count {
      if original[i].lower == edited[j].lower {
        i += 1
        j += 1
        continue
      }

      // Prefer skipping a token inserted on the edited side.
      var skippedEdited = false
      for offset in 1...lookahead where j + offset < edited.count {
        if original[i].lower == edited[j + offset].lower {
          j += offset
          skippedEdited = true
          break
        }
      }
      if skippedEdited { continue }

      var skippedOriginal = false
      for offset in 1...lookahead where i + offset < original.count {
        if original[i + offset].lower == edited[j].lower {
          i += offset
          skippedOriginal = true
          break
        }
      }
      if skippedOriginal { continue }

      runs.append((from: [original[i]], to: [edited[j]]))
      i += 1
      j += 1
      if runs.count >= maxSuggestionCount { break }
    }
    return runs
  }

  // MARK: - Rule preparation for apply

  private struct PreparedRule {
    let tokens: [String]
    /// Non-nil when the rule text is not purely words and must be matched
    /// literally (for example "C++" or "a.b").
    let literal: String?
    let replacement: String
    let order: Int
  }

  private struct AppliedMatch {
    let range: Range<String.Index>
    let replacement: String
    let order: Int
    let length: Int
  }

  private static func prepareRules(_ rules: [Correction]) -> [PreparedRule] {
    var prepared: [PreparedRule] = []
    var seenFrom = Set<String>()

    for (order, rule) in rules.prefix(maxApplyRules).enumerated() {
      let replacement = rule.to
      let from = rule.from.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !from.isEmpty, !replacement.isEmpty else { continue }
      guard from != replacement else { continue }
      guard from.count <= 200, replacement.count <= 400 else { continue }
      guard !from.contains("\n"), !replacement.contains("\n") else { continue }

      let key = from.lowercased()
      guard seenFrom.insert(key).inserted else { continue }

      let tokens = tokenizeWords(from, limit: 32)
      let normalizedFrom = from.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
      let joinedTokens = tokens.map(\.text).joined(separator: " ")
      let isTokenAligned =
        !tokens.isEmpty
        && normalizedFrom.lowercased() == joinedTokens.lowercased()

      prepared.append(
        PreparedRule(
          tokens: tokens.map(\.lower),
          literal: isTokenAligned ? nil : Optional(from),
          replacement: replacement,
          order: order
        ))
    }
    return prepared
  }

  private static func findTokenMatches(
    rule: PreparedRule,
    tokens: [WordToken],
    positions: [Int],
    text: String,
    matches: inout [AppliedMatch]
  ) {
    let count = rule.tokens.count
    guard count > 0 else { return }

    for start in positions {
      guard start + count <= tokens.count else { break }
      guard matches.count < maxScannedMatches else { return }

      var matched = true
      for offset in 1..<count where tokens[start + offset].lower != rule.tokens[offset] {
        matched = false
        break
      }
      guard matched else { continue }
      guard
        count == 1 || phraseSeparatorsAllowed(tokens: tokens, start: start, count: count, in: text)
      else {
        continue
      }

      let range = tokens[start].range.lowerBound..<tokens[start + count - 1].range.upperBound
      var length = 0
      for offset in 0..<count { length += tokens[start + offset].text.count }
      matches.append(
        AppliedMatch(
          range: range,
          replacement: rule.replacement,
          order: rule.order,
          length: length
        ))
    }
  }

  /// Between the words of a phrase only whitespace (not newlines) and light
  /// punctuation are allowed, so matching never swallows a sentence break.
  private static func phraseSeparatorsAllowed(
    tokens: [WordToken],
    start: Int,
    count: Int,
    in text: String
  ) -> Bool {
    guard count > 1 else { return true }
    for offset in start..<(start + count - 1) {
      let separator = text[tokens[offset].range.upperBound..<tokens[offset + 1].range.lowerBound]
      if separator.isEmpty || separator.count > 12 { return false }
      for character in separator {
        if character.isNewline { return false }
        if character.isWhitespace { continue }
        switch character {
        case "-", "–", "—", ",", "'", "’":
          continue
        default:
          return false
        }
      }
    }
    return true
  }

  private static func findLiteralMatches(
    needle: String,
    rule: PreparedRule,
    text: String,
    matches: inout [AppliedMatch]
  ) {
    let options: String.CompareOptions = [.caseInsensitive]
    let locale = Locale(identifier: "en_US_POSIX")
    var searchStart = text.startIndex

    while searchStart < text.endIndex, matches.count < maxScannedMatches {
      guard
        let found = text.range(
          of: needle,
          options: options,
          range: searchStart..<text.endIndex,
          locale: locale)
      else { break }

      if isBoundedMatch(found, in: text) {
        matches.append(
          AppliedMatch(
            range: found,
            replacement: rule.replacement,
            order: rule.order,
            length: needle.count
          ))
      }
      guard let next = text.index(found.lowerBound, offsetBy: 1, limitedBy: text.endIndex) else {
        break
      }
      searchStart = next
    }
  }

  private static func isBoundedMatch(
    _ range: Range<String.Index>,
    in text: String
  ) -> Bool {
    guard let first = text[range].first, let last = text[range].last else { return false }

    if range.lowerBound > text.startIndex {
      let previous = text[text.index(before: range.lowerBound)]
      if isWordCharacter(first), isWordCharacter(previous) { return false }
      // Do not accept a partial run of repeated punctuation such as the
      // "++" inside "+++".
      if !isWordCharacter(first), previous == first { return false }
    }
    if range.upperBound < text.endIndex {
      let next = text[range.upperBound]
      if isWordCharacter(last), isWordCharacter(next) { return false }
      if !isWordCharacter(last), next == last { return false }
    }
    return true
  }
}
