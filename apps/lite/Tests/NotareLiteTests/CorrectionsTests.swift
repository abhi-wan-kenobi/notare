import Foundation
import XCTest

@testable import NotareLite

final class CorrectionsTests: XCTestCase {

  // MARK: - Helpers

  private func pairs(_ corrections: [Correction]) -> [String: String] {
    corrections.reduce(into: [String: String]()) { $0[$1.from] = $1.to }
  }

  // MARK: - Suggestion learning

  func testLearnsSingleWordProductName() {
    let result = Corrections.suggestions(
      original: "I switched to Parakeat for dictation",
      edited: "I switched to Parakeet for dictation"
    )
    XCTAssertEqual(pairs(result), ["Parakeat": "Parakeet"])
  }

  func testLearnsNotareBrandName() {
    let result = Corrections.suggestions(
      original: "Please open Notary and check the note",
      edited: "Please open Notare and check the note"
    )
    XCTAssertEqual(pairs(result), ["Notary": "Notare"])
  }

  func testLearnsAbhishekName() {
    let result = Corrections.suggestions(
      original: "Ask Abishek to join the call",
      edited: "Ask Abhishek to join the call"
    )
    XCTAssertEqual(pairs(result), ["Abishek": "Abhishek"])
  }

  func testLearnsMedicalTerm() {
    let result = Corrections.suggestions(
      original: "the patient has diabeetus",
      edited: "the patient has diabetes"
    )
    XCTAssertEqual(pairs(result), ["diabeetus": "diabetes"])
  }

  func testLearnsMultiwordToSingleTerm() {
    let result = Corrections.suggestions(
      original: "open pair a keet now",
      edited: "open Parakeet now"
    )
    XCTAssertEqual(pairs(result), ["pair a keet": "Parakeet"])
  }

  func testLearnsTwoWordNameCorrection() {
    let result = Corrections.suggestions(
      original: "tell Abishek Guptaa the plan",
      edited: "tell Abhishek Gupta the plan"
    )
    XCTAssertEqual(pairs(result), ["Abishek Guptaa": "Abhishek Gupta"])
  }

  func testSingleWordUtteranceNearMissIsLearned() {
    let result = Corrections.suggestions(original: "Parakeat", edited: "Parakeet")
    XCTAssertEqual(pairs(result), ["Parakeat": "Parakeet"])
  }

  func testIdenticalTextYieldsNoSuggestions() {
    XCTAssertTrue(Corrections.suggestions(original: "hello world", edited: "hello world").isEmpty)
  }

  func testCaseOnlyEditYieldsNoSuggestions() {
    XCTAssertTrue(
      Corrections.suggestions(original: "notare is live", edited: "Notare is live").isEmpty)
  }

  func testPunctuationOnlyEditYieldsNoSuggestions() {
    XCTAssertTrue(Corrections.suggestions(original: "hello world", edited: "hello, world!").isEmpty)
  }

  func testWholesaleRewriteYieldsNoSuggestions() {
    XCTAssertTrue(
      Corrections.suggestions(
        original: "the cat sat on the mat",
        edited: "a dog stood under a rug"
      ).isEmpty)
  }

  func testEverydayWordSwapYieldsNoSuggestions() {
    XCTAssertTrue(
      Corrections.suggestions(
        original: "This is why I'm speaking",
        edited: "This is what I'm speaking"
      ).isEmpty)
  }

  func testUnrelatedShortWordsAreRejected() {
    XCTAssertTrue(
      Corrections.suggestions(
        original: "I saw a cat today",
        edited: "I saw a car today"
      ).isEmpty)
  }

  func testUnrelatedWordReplacementIsRejectedByDistance() {
    XCTAssertTrue(
      Corrections.suggestions(
        original: "I saw a cat yesterday",
        edited: "I saw a elephant yesterday"
      ).isEmpty)
  }

  func testTwoLetterReplacementIsRejected() {
    XCTAssertTrue(
      Corrections.suggestions(
        original: "I went to see XX today",
        edited: "I went to see Al today"
      ).isEmpty)
  }

  func testAppendedTextYieldsNoSuggestions() {
    XCTAssertTrue(
      Corrections.suggestions(
        original: "send the file",
        edited: "send the file tomorrow"
      ).isEmpty)
  }

  func testSensitiveDigitStringIsRejected() {
    XCTAssertTrue(
      Corrections.suggestions(
        original: "order 1234567890A is ready",
        edited: "order 1234567890B is ready"
      ).isEmpty)
  }

  func testRepeatedCorrectionIsLearnedOnce() {
    let result = Corrections.suggestions(
      original: "Shunade said hi to Shunade",
      edited: "Sinead said hi to Sinead"
    )
    XCTAssertEqual(result.filter { $0.to == "Sinead" }.count, 1)
  }

  // MARK: - Applying rules

  func testApplyIsCaseInsensitiveAndWholeWord() {
    let rules = [Correction(from: "Parakeet", to: "Parrot")]
    XCTAssertEqual(
      Corrections.apply(rules, to: "parakeet, Parakeet and parakeets."),
      "Parrot, Parrot and parakeets."
    )
  }

  func testApplyPreservesSurroundingPunctuation() {
    let rules = [Correction(from: "Parakeet", to: "Parrot")]
    XCTAssertEqual(
      Corrections.apply(rules, to: "(Parakeet) \"Parakeet\"; Parakeet's cage"),
      "(Parrot) \"Parrot\"; Parrot's cage"
    )
  }

  func testApplyDoesNotCascade() {
    let rules = [
      Correction(from: "parakeet", to: "Parrot"),
      Correction(from: "Parrot", to: "Bird"),
    ]
    XCTAssertEqual(Corrections.apply(rules, to: "a parakeet here"), "a Parrot here")
    XCTAssertEqual(Corrections.apply(rules, to: "a Parrot here"), "a Bird here")
  }

  func testApplyTreatsRegexMetacharactersLiterally() {
    let rules = [
      Correction(from: "C++", to: "Cpp"),
      Correction(from: "a.b", to: "A.B"),
    ]
    XCTAssertEqual(
      Corrections.apply(rules, to: "Use C++ (not C) and a.b, not aXb."),
      "Use Cpp (not C) and A.B, not aXb."
    )
  }

  func testApplyMatchesPhraseAcrossPunctuation() {
    let rules = [Correction(from: "Abhishek Gupta", to: "A. Gupta")]
    XCTAssertEqual(
      Corrections.apply(rules, to: "Ask Abhishek, Gupta about it."),
      "Ask A. Gupta about it."
    )
  }

  func testApplyHandlesUnicodeCaseAndBoundaries() {
    let rules = [Correction(from: "naïve", to: "naive")]
    XCTAssertEqual(
      Corrections.apply(rules, to: "The Naïve café; naïveté is not naïve."),
      "The naive café; naïveté is not naive."
    )
  }

  func testApplyWithUnicodeReplacement() {
    let rules = [Correction(from: "Abishek", to: "Abhishek")]
    XCTAssertEqual(
      Corrections.apply(rules, to: "Abishek, Abishek’s notes and Ábhishek"),
      "Abhishek, Abhishek’s notes and Ábhishek"
    )
  }

  func testApplyResolvesOverlapsDeterministically() {
    let rules = [
      Correction(from: "New York", to: "NYC"),
      Correction(from: "York City", to: "YC"),
    ]
    XCTAssertEqual(Corrections.apply(rules, to: "New York City"), "NYC City")
  }

  func testApplyWithoutRulesOrTextReturnsInput() {
    XCTAssertEqual(Corrections.apply([], to: "unchanged"), "unchanged")
    XCTAssertEqual(Corrections.apply([Correction(from: "x", to: "y")], to: ""), "")
  }

  func testApplyIgnoresLaterDuplicateSourceRule() {
    let rules = [
      Correction(from: "notare", to: "Notare"),
      Correction(from: "NOTARE", to: "Other"),
    ]
    XCTAssertEqual(Corrections.apply(rules, to: "notare"), "Notare")
  }

  // MARK: - Bounds

  func testLongDictationStaysFastAndSpecific() {
    let filler = Array(repeating: "word", count: 5_000).joined(separator: " ")
    let original = filler + " Parakeat " + filler
    let edited = filler + " Parakeet " + filler

    let start = Date()
    let result = Corrections.suggestions(original: original, edited: edited)
    XCTAssertLessThan(Date().timeIntervalSince(start), 5.0)
    XCTAssertEqual(pairs(result), ["Parakeat": "Parakeet"])
  }

  func testHeavilyEditedLongDictationIsBounded() {
    // Every fifth term survives, so the middle is too large for the
    // alignment table but is clearly a local edit, not a rewrite.
    let words = (0..<1_200).map { spelledTerm($0) }
    let original = words.joined(separator: " ")
    let edited = words.enumerated()
      .map { $0.offset % 5 == 0 ? $0.element : $0.element + "x" }
      .joined(separator: " ")

    let start = Date()
    let result = Corrections.suggestions(original: original, edited: edited)
    XCTAssertLessThan(Date().timeIntervalSince(start), 5.0)
    XCTAssertFalse(result.isEmpty)
    XCTAssertLessThanOrEqual(result.count, 8)
    XCTAssertTrue(result.allSatisfy { $0.from.count > 3 && $0.to == $0.from + "x" })
  }

  func testEditBeyondTokenCapIsDetected() {
    // The edit sits past the tokenizer's 20k-token budget; trimming the
    // identical text means the cap never hides it.
    let filler = Array(repeating: "word", count: 25_000).joined(separator: " ")
    let original = filler + " please open Parakeat"
    let edited = filler + " please open Parakeet"

    let start = Date()
    let result = Corrections.suggestions(original: original, edited: edited)
    XCTAssertLessThan(Date().timeIntervalSince(start), 5.0)
    XCTAssertEqual(pairs(result), ["Parakeat": "Parakeet"])
  }

  func testEditAtEndOfLongDictationKeepsSurroundingWords() {
    let head = Array(repeating: "note", count: 21_000).joined(separator: " ")
    let result = Corrections.suggestions(
      original: head + " ask Abishek to review the plan",
      edited: head + " ask Abhishek to review the plan"
    )
    XCTAssertEqual(pairs(result), ["Abishek": "Abhishek"])
  }

  func testSingleLetterInsertionAtEndOfLongDictationIsDetected() {
    let head = Array(repeating: "note", count: 22_000).joined(separator: " ")
    let result = Corrections.suggestions(
      original: head + " ask Abishek today",
      edited: head + " ask Abhishek today"
    )
    XCTAssertEqual(pairs(result), ["Abishek": "Abhishek"])
  }

  func testSingleLetterDeletionInsideWordIsDetected() {
    let result = Corrections.suggestions(
      original: "call Abhishek Gupta",
      edited: "call Abishek Gupta"
    )
    XCTAssertEqual(pairs(result), ["Abhishek": "Abishek"])
  }

  func testEditBesideAnEmailIsRejected() {
    // The email is one whitespace unit; learning the neighbouring word
    // would capture part of the address.
    XCTAssertTrue(
      Corrections.suggestions(
        original: "write to abishek@mailpro.in now",
        edited: "write to abhishek@mailpro.in now"
      ).isEmpty)
  }

  func testLongDictationStillRejectsWholesaleRewrite() {
    let head = Array(repeating: "word", count: 21_000).joined(separator: " ")
    XCTAssertTrue(
      Corrections.suggestions(
        original: head + " the cat sat on the mat",
        edited: head + " a dog stood under a rug"
      ).isEmpty)
  }

  private func spelledTerm(_ value: Int) -> String {
    let letters = Array("abcdefghijklmnopqrstuvwxyz")
    var number = value
    var suffix = ""
    repeat {
      suffix.append(letters[number % 26])
      number /= 26
    } while number > 0
    return "term" + String(suffix.reversed())
  }

  // MARK: - Model

  func testCorrectionCodableRoundTripAndUniqueIDs() throws {
    let correction = Correction(from: "Parakeat", to: "Parakeet")
    let data = try JSONEncoder().encode(correction)
    let decoded = try JSONDecoder().decode(Correction.self, from: data)
    XCTAssertEqual(decoded, correction)
    XCTAssertNotEqual(Correction(from: "a", to: "b").id, correction.id)
  }
}
