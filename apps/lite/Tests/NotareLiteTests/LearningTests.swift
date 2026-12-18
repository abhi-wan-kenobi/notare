import Foundation
import XCTest

@testable import NotareLite

final class LearningTests: XCTestCase {

  // MARK: - Session evidence

  func testRepeatedAgreementNeedsDistinctRecordings() {
    var learning = CorrectionLearning()
    let first = UUID()
    learning.observe(
      original: "open Parakeat now",
      edited: "open Parakeet now",
      recording: first,
      rules: [])

    learning.observe(
      original: "I like Parakeat",
      edited: "I like Parakeet",
      recording: first,
      rules: [])
    XCTAssertEqual(learning.count(for: Correction(from: "Parakeat", to: "Parakeet")), 1)

    learning.observe(
      original: "Parakeat works",
      edited: "Parakeet works",
      recording: UUID(),
      rules: [])
    XCTAssertEqual(learning.count(for: Correction(from: "Parakeat", to: "Parakeet")), 2)
  }

  func testRepeatedCorrectionsOutrankOneOffs() {
    var learning = CorrectionLearning()
    learning.observe(
      original: "ask Abishek",
      edited: "ask Abhishek",
      recording: UUID(),
      rules: [])
    learning.observe(
      original: "open Notary",
      edited: "open Notare",
      recording: UUID(),
      rules: [])
    learning.observe(
      original: "ping Notary",
      edited: "ping Notare",
      recording: UUID(),
      rules: [])
    learning.observe(
      original: "close Notary",
      edited: "close Notare",
      recording: UUID(),
      rules: [])

    let proposals = learning.proposals
    XCTAssertEqual(proposals.first?.to, "Notare")
    XCTAssertEqual(proposals.map(\.to), ["Notare", "Abhishek"])
  }

  func testConflictWithApprovedRuleIsNotLearned() {
    var learning = CorrectionLearning()
    learning.observe(
      original: "open Notary",
      edited: "open Notare",
      recording: UUID(),
      rules: [Correction(from: "notary", to: "Notare")])
    XCTAssertTrue(learning.proposals.isEmpty)
  }

  func testUnrelatedApprovedRuleDoesNotBlockObservation() {
    var learning = CorrectionLearning()
    learning.observe(
      original: "open Parakeat",
      edited: "open Parakeet",
      recording: UUID(),
      rules: [Correction(from: "Notary", to: "Notare")])
    XCTAssertEqual(learning.proposals.map(\.to), ["Parakeet"])
  }

  // MARK: - Decisions

  func testDismissForgetsSuggestionForSession() {
    var learning = CorrectionLearning()
    let item = Correction(from: "Parakeat", to: "Parakeet")
    learning.observe(
      original: "open Parakeat", edited: "open Parakeet", recording: UUID(), rules: [])
    XCTAssertEqual(learning.count(for: item), 1)

    learning.dismiss(item)
    XCTAssertTrue(learning.proposals.isEmpty)
    XCTAssertEqual(learning.count(for: item), 0)

    learning.observe(
      original: "another Parakeat", edited: "another Parakeet", recording: UUID(), rules: [])
    XCTAssertTrue(learning.proposals.isEmpty)
  }

  func testApprovalDropsOtherSuggestionsForSameSource() {
    var learning = CorrectionLearning()
    learning.observe(
      original: "open Notary today",
      edited: "open Notare today",
      recording: UUID(),
      rules: [])
    learning.observe(
      original: "close Notary now",
      edited: "close Notari now",
      recording: UUID(),
      rules: [])
    XCTAssertEqual(Set(learning.proposals.map(\.to)), ["Notare", "Notari"])

    learning.accepted(Correction(from: "Notary", to: "Notare"))
    XCTAssertTrue(learning.proposals.isEmpty)

    learning.observe(
      original: "check Notary again",
      edited: "check Notare again",
      recording: UUID(),
      rules: [])
    XCTAssertTrue(learning.proposals.isEmpty)
  }

  func testApprovalKeepsUnrelatedSources() {
    var learning = CorrectionLearning()
    learning.observe(
      original: "open Notary",
      edited: "open Notare",
      recording: UUID(),
      rules: [])
    learning.observe(
      original: "open Parakeat",
      edited: "open Parakeet",
      recording: UUID(),
      rules: [])
    learning.accepted(Correction(from: "Notary", to: "Notare"))
    XCTAssertEqual(learning.proposals.map(\.from), ["Parakeat"])
  }

  // MARK: - Privacy and protections

  func testSensitiveInputsAreNeverLearned() {
    var learning = CorrectionLearning()
    // The edit sits inside long identifiers, so the differing core keeps
    // the full token and the sensitivity filter is what rejects it.
    learning.observe(
      original: "order 1234567890A is ready",
      edited: "order 1234567891A is ready",
      recording: UUID(),
      rules: [])
    learning.observe(
      original: "id A1B2C3D4E5F6G7H8 is ready",
      edited: "id A1B2C3D4X5F6G7H8 is ready",
      recording: UUID(),
      rules: [])
    XCTAssertTrue(learning.proposals.isEmpty)
  }

  func testMultiwordCorrectionIsStillLearned() {
    var learning = CorrectionLearning()
    learning.observe(
      original: "open pair a keet now",
      edited: "open Parakeet now",
      recording: UUID(),
      rules: [])
    XCTAssertEqual(learning.proposals.map(\.from), ["pair a keet"])
  }

  func testProposalCountIsBounded() {
    var learning = CorrectionLearning()
    for index in 0..<64 {
      learning.observe(
        original: "Parakeat\(spelled(index)) here",
        edited: "Parakeet\(spelled(index)) here",
        recording: UUID(),
        rules: [])
    }
    XCTAssertEqual(learning.proposals.count, 32)
  }

  private func spelled(_ value: Int) -> String {
    let letters = Array("abcdefghijklmnopqrstuvwxyz")
    var number = value + 10
    var result = ""
    repeat {
      result.append(letters[number % 26])
      number /= 26
    } while number > 0
    return String(result.reversed())
  }
}
