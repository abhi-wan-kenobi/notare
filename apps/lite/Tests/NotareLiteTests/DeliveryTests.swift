import XCTest

@testable import NotareLite

final class DeliveryTests: XCTestCase {

  // MARK: - RangeDelta

  func testCaretAdvanceYieldsInsertedRange() {
    let range = RangeDelta.insertedRange(
      before: TextRange(location: 5, length: 0),
      after: TextRange(location: 10, length: 0)
    )
    XCTAssertEqual(range, TextRange(location: 5, length: 5))
  }

  func testSelectionReplacementYieldsInsertedRange() {
    // "hello world", caret after "hello" (5), selection of 3 replaced by
    // 4 characters moves the caret to 9.
    let range = RangeDelta.insertedRange(
      before: TextRange(location: 5, length: 3),
      after: TextRange(location: 9, length: 0)
    )
    XCTAssertEqual(range, TextRange(location: 5, length: 4))
  }

  func testSelectedInsertionIsAcceptedWhenNothingWasSelected() {
    let range = RangeDelta.insertedRange(
      before: TextRange(location: 4, length: 0),
      after: TextRange(location: 4, length: 6)
    )
    XCTAssertEqual(range, TextRange(location: 4, length: 6))
  }

  func testSelectedInsertionIsRejectedAfterPreexistingSelection() {
    // A stale selection makes it impossible to tell insertion from
    // selection; fail closed.
    XCTAssertNil(
      RangeDelta.insertedRange(
        before: TextRange(location: 4, length: 3),
        after: TextRange(location: 4, length: 6)
      ))
  }

  func testUnchangedCaretIsNotAnInsertion() {
    XCTAssertNil(
      RangeDelta.insertedRange(
        before: TextRange(location: 7, length: 0),
        after: TextRange(location: 7, length: 0)
      ))
    XCTAssertNil(
      RangeDelta.insertedRange(
        before: TextRange(location: 7, length: 0),
        after: TextRange(location: 3, length: 0)
      ))
  }

  func testOversizedInsertionIsRejected() {
    XCTAssertNil(
      RangeDelta.insertedRange(
        before: TextRange(location: 0, length: 0),
        after: TextRange(location: 4097, length: 0)
      ))
    XCTAssertNil(
      RangeDelta.insertedRange(
        before: TextRange(location: 0, length: 0),
        after: TextRange(location: 0, length: 4097)
      ))
  }

  func testNegativePositionsAreRejected() {
    XCTAssertNil(
      RangeDelta.insertedRange(
        before: TextRange(location: -1, length: 0),
        after: TextRange(location: 4, length: 0)
      ))
    XCTAssertNil(
      RangeDelta.insertedRange(
        before: TextRange(location: 0, length: 0),
        after: TextRange(location: 4, length: -2)
      ))
  }

  // MARK: - Unicode guards

  func testInsertedRangeUsesUTF16Units() {
    // One emoji is two UTF-16 units, so a one-character insertion of it is
    // a two-unit range; the tracker must agree with the field's own math.
    let dictated = "👍"
    XCTAssertEqual(dictated.utf16.count, 2)
    let range = RangeDelta.insertedRange(
      before: TextRange(location: 0, length: 0),
      after: TextRange(location: 0, length: 2)
    )
    XCTAssertEqual(range?.length, 2)
    XCTAssertEqual(range?.length, "👍".utf16.count)
  }

  func testEditConfidenceToleratesNormalizationAndTrailingNewline() {
    XCTAssertTrue(EditConfidence.matches(inserted: "cafe\u{301}", dictated: "café"))
    XCTAssertTrue(EditConfidence.matches(inserted: "hello\n", dictated: "hello"))
    XCTAssertTrue(EditConfidence.matches(inserted: "héllo wörld", dictated: "héllo wörld"))
  }

  func testEditConfidenceRejectsRealEdits() {
    XCTAssertFalse(EditConfidence.matches(inserted: "Hello", dictated: "hello"))
    XCTAssertFalse(EditConfidence.matches(inserted: "hello there", dictated: "hello"))
    XCTAssertFalse(EditConfidence.matches(inserted: "", dictated: "hello"))
    XCTAssertFalse(EditConfidence.matches(inserted: "hello", dictated: ""))
  }

  // MARK: - FocusGuard

  private let external = TargetIdentity(pid: 42, bundleIdentifier: "com.example.Editor")
  private let own = TargetIdentity(pid: 7, bundleIdentifier: "app.notare.lite")

  func testFocusGuardAllowsSameApplication() {
    XCTAssertTrue(
      FocusGuard.allowsInjection(
        captured: external,
        current: external,
        ownBundleIdentifier: own.bundleIdentifier,
        ownPid: own.pid
      ))
    XCTAssertTrue(
      FocusGuard.allowsInjection(
        captured: external,
        current: TargetIdentity(pid: 42, bundleIdentifier: nil),
        ownBundleIdentifier: own.bundleIdentifier,
        ownPid: own.pid
      ))
  }

  func testFocusGuardRejectsMovedFocus() {
    XCTAssertFalse(
      FocusGuard.allowsInjection(
        captured: external,
        current: TargetIdentity(pid: 43, bundleIdentifier: "com.example.Other"),
        ownBundleIdentifier: own.bundleIdentifier,
        ownPid: own.pid
      ))
  }

  func testFocusGuardRejectsSelfAndUnknownFocus() {
    XCTAssertFalse(
      FocusGuard.allowsInjection(
        captured: external,
        current: nil,
        ownBundleIdentifier: own.bundleIdentifier,
        ownPid: own.pid
      ))
    XCTAssertFalse(
      FocusGuard.allowsInjection(
        captured: nil,
        current: external,
        ownBundleIdentifier: own.bundleIdentifier,
        ownPid: own.pid
      ))
    XCTAssertFalse(
      FocusGuard.allowsInjection(
        captured: own,
        current: own,
        ownBundleIdentifier: own.bundleIdentifier,
        ownPid: own.pid
      ))
  }

  func testFocusGuardAllowsOwnPanelInFrontWhileTargetKeepsFocus() {
    // The result panel belongs to the delivery app; the keystroke is still
    // addressed to the captured PID, so this is the normal case.
    XCTAssertTrue(
      FocusGuard.allowsInjection(
        captured: external,
        current: own,
        ownBundleIdentifier: own.bundleIdentifier,
        ownPid: own.pid
      ))
  }

  func testFocusGuardRejectsBundleMismatchOnSamePid() {
    // A recycled PID must not receive keystrokes meant for the old app.
    XCTAssertFalse(
      FocusGuard.allowsInjection(
        captured: external,
        current: TargetIdentity(pid: 42, bundleIdentifier: "com.example.Launcher"),
        ownBundleIdentifier: own.bundleIdentifier,
        ownPid: own.pid
      ))
  }

  // MARK: - ClipboardGuard

  func testClipboardRestoreOnlyWhenUntouched() {
    XCTAssertTrue(ClipboardGuard.mayRestore(originalChangeCount: 12, currentChangeCount: 12))
    XCTAssertFalse(ClipboardGuard.mayRestore(originalChangeCount: 12, currentChangeCount: 13))
    XCTAssertFalse(ClipboardGuard.mayRestore(originalChangeCount: 12, currentChangeCount: 11))
  }

  // MARK: - TypingPlan

  func testTypingPlanRejectsPressLikeInput() {
    XCTAssertNil(TypingPlan.chunks(for: "a"))
    XCTAssertNil(TypingPlan.chunks(for: "line one\nline two"))
    XCTAssertNil(TypingPlan.chunks(for: "tab\there"))
    XCTAssertNil(TypingPlan.chunks(for: String(repeating: "x", count: 2001)))
  }

  func testTypingPlanChunksWholeCharacters() {
    let chunks = TypingPlan.chunks(for: "hello world")
    XCTAssertEqual(chunks ?? [], [[104, 101, 108, 108, 111, 32, 119, 111, 114, 108, 100]])
  }

  func testTypingPlanSplitsLongTextWithinLimit() {
    let text = String(repeating: "ab", count: 25)  // 50 UTF-16 units
    let chunks = TypingPlan.chunks(for: text)
    XCTAssertNotNil(chunks)
    XCTAssertEqual(chunks?.count, 3)
    for chunk in chunks ?? [] {
      XCTAssertLessThanOrEqual(chunk.count, TypingPlan.maximumChunkUTF16Length)
    }
    XCTAssertEqual(chunks.map { $0.flatMap { $0 } } ?? [], Array(text.utf16))
  }

  func testTypingPlanKeepsSurrogatePairsIntact() {
    let text = String(repeating: "👍", count: 5)
    let chunks = TypingPlan.chunks(for: text)
    XCTAssertNotNil(chunks)
    for chunk in chunks ?? [] {
      XCTAssertEqual(chunk.count % 2, 0)
    }
    XCTAssertEqual(chunks.map { $0.flatMap { $0 } } ?? [], Array(text.utf16))
  }

  func testTypingPlanMergesTrailingLoneCharacter() {
    // 21 single-unit characters split as 20 + 1; the lone tail joins the
    // chunk before it so it never arrives as a single key press.
    let text = String(repeating: "a", count: 21)
    let chunks = TypingPlan.chunks(for: text)
    XCTAssertEqual(chunks?.count, 2)
    XCTAssertEqual(chunks?.last?.count, 2)
  }

  func testTypedBrowserDetectionCoversChannelsAndWebApps() {
    XCTAssertTrue(TypingPlan.isTypedBrowser("com.google.Chrome"))
    XCTAssertTrue(TypingPlan.isTypedBrowser("com.google.Chrome.canary"))
    XCTAssertTrue(TypingPlan.isTypedBrowser("com.google.Chrome.app.abcdef"))
    XCTAssertFalse(TypingPlan.isTypedBrowser("com.apple.Safari"))
    XCTAssertFalse(TypingPlan.isTypedBrowser("com.google.ChromeBeta"))
  }

  // MARK: - EditTracker

  func testEditTrackerReportsStableEditOnly() {
    var tracker = EditTracker(
      dictated: "hello",
      anchor: TextRange(location: 0, length: 0),
      prePasteCount: 0
    )
    XCTAssertEqual(tracker.rangeStep(caret: TextRange(location: 0, length: 0)), .waiting)
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 5, length: 0), characterCount: 5),
      .observing(TextRange(location: 0, length: 5))
    )
    // Dictated text unchanged.
    XCTAssertNil(tracker.feed(text: "hello"))
    // The user appends a character: the span grows with the field.
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 6, length: 0), characterCount: 6),
      .observing(TextRange(location: 0, length: 6))
    )
    // First read of a different text is held until it repeats.
    XCTAssertNil(tracker.feed(text: "hello!"))
    XCTAssertEqual(tracker.feed(text: "hello!"), "hello!")
  }

  func testEditTrackerStopsWhenCaretMovesAway() {
    var tracker = EditTracker(dictated: "hello", anchor: TextRange(location: 0, length: 0))
    _ = tracker.rangeStep(caret: TextRange(location: 5, length: 0))
    XCTAssertEqual(tracker.rangeStep(caret: TextRange(location: 8, length: 0)), .invalid)
    XCTAssertEqual(tracker.rangeStep(caret: TextRange(location: 1, length: 0)), .invalid)
  }

  func testEditTrackerKeepsObservingSelectedInsertion() {
    var tracker = EditTracker(dictated: "hello", anchor: TextRange(location: 0, length: 0))
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 0, length: 5)),
      .observing(TextRange(location: 0, length: 5))
    )
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 0, length: 5)),
      .observing(TextRange(location: 0, length: 5))
    )
  }

  func testEditTrackerResizesSpanFromPrePasteCountWithoutDoubleCounting() {
    var tracker = EditTracker(
      dictated: "hello",
      anchor: TextRange(location: 2, length: 0),
      prePasteCount: 15
    )
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 7, length: 0), characterCount: 20),
      .observing(TextRange(location: 2, length: 5))
    )
    // The user appends two characters: the insertion is now seven units,
    // measured against the pre-paste count so growth is never counted twice.
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 9, length: 0), characterCount: 22),
      .observing(TextRange(location: 2, length: 7))
    )
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 9, length: 0), characterCount: 22),
      .observing(TextRange(location: 2, length: 7))
    )
  }

  func testEditTrackerStopsOnBurstGrowth() {
    var tracker = EditTracker(
      dictated: "hello",
      anchor: TextRange(location: 0, length: 0),
      prePasteCount: 0
    )
    _ = tracker.rangeStep(caret: TextRange(location: 5, length: 0), characterCount: 5)
    // Unrelated typing elsewhere in the field: the span would explode.
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 500, length: 0), characterCount: 500),
      .invalid
    )
  }

  func testEditTrackerStopsWhenInsertionIsDeleted() {
    var tracker = EditTracker(
      dictated: "hello",
      anchor: TextRange(location: 0, length: 0),
      prePasteCount: 10
    )
    _ = tracker.rangeStep(caret: TextRange(location: 5, length: 0), characterCount: 15)
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 0, length: 0), characterCount: 10),
      .invalid
    )
  }

  func testEditTrackerStopsWhenFieldShrinksBelowInsertion() {
    var tracker = EditTracker(
      dictated: "hello",
      anchor: TextRange(location: 0, length: 0),
      prePasteCount: 30
    )
    _ = tracker.rangeStep(caret: TextRange(location: 5, length: 0), characterCount: 35)
    // Twenty characters removed leaves less than the insertion: stop.
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 2, length: 0), characterCount: 20),
      .invalid
    )
  }

  func testEditTrackerReportsSameLengthReplacement() {
    // The user selects the insertion and types a replacement of the same
    // length; the span is unchanged, so the new text is reported once stable.
    var tracker = EditTracker(
      dictated: "hello",
      anchor: TextRange(location: 3, length: 0),
      prePasteCount: 3
    )
    _ = tracker.rangeStep(caret: TextRange(location: 8, length: 0), characterCount: 8)
    XCTAssertNil(tracker.feed(text: "hello"))
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 8, length: 0), characterCount: 8),
      .observing(TextRange(location: 3, length: 5))
    )
    XCTAssertNil(tracker.feed(text: "world"))
    XCTAssertEqual(tracker.feed(text: "world"), "world")
  }

  func testEditTrackerReadNeverPassesTheCaret() {
    // Unrelated text after the insertion stays outside the read span: the
    // span ends exactly at the caret, so growth there is adjacent typing.
    var tracker = EditTracker(
      dictated: "hello",
      anchor: TextRange(location: 10, length: 0),
      prePasteCount: 10
    )
    _ = tracker.rangeStep(caret: TextRange(location: 15, length: 0), characterCount: 15)
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 18, length: 0), characterCount: 18),
      .observing(TextRange(location: 10, length: 8))
    )
    XCTAssertEqual(tracker.insertedRange?.end, 18)
    // A caret left behind the span, e.g. after clicking a later field
    // paragraph, ends the observation rather than widening the read.
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 12, length: 0), characterCount: 18),
      .invalid
    )
  }

  func testEditTrackerIgnoresReadsWhoseLengthDoesNotMatch() {
    var tracker = EditTracker(dictated: "hello", anchor: TextRange(location: 0, length: 0))
    _ = tracker.rangeStep(caret: TextRange(location: 5, length: 0))
    // Field shifted: the observed range no longer contains the insertion.
    XCTAssertNil(tracker.feed(text: "hell"))
    XCTAssertNil(tracker.feed(text: "hello there"))
  }

  func testEditTrackerNeverLearnsFromAnUnverifiedInsertion() {
    var tracker = EditTracker(dictated: "hi", anchor: TextRange(location: 0, length: 0))
    _ = tracker.rangeStep(caret: TextRange(location: 2, length: 0))
    XCTAssertNil(tracker.feed(text: "Hi"))
    XCTAssertNil(tracker.feed(text: "Hi"))
    XCTAssertFalse(tracker.confirmed)
  }

  func testCorrectMiddleWordAfterReplacingASelection() {
    var tracker = EditTracker(
      dictated: "new word", anchor: TextRange(location: 2, length: 3), prePasteCount: 9)
    _ = tracker.rangeStep(caret: TextRange(location: 10, length: 0), characterCount: 14)
    XCTAssertNil(tracker.feed(text: "new word"))
    XCTAssertEqual(
      tracker.rangeStep(caret: TextRange(location: 6, length: 0), characterCount: 15),
      .observing(TextRange(location: 2, length: 9)))
    XCTAssertNil(tracker.feed(text: "news word"))
    XCTAssertEqual(tracker.feed(text: "news word"), "news word")
  }

  // MARK: - Outcomes

  func testOutcomeMessagesStayShort() {
    let outcomes: [DeliveryOutcome] = [
      .copied,
      .pasted,
      .pasteUnconfirmed(textOnClipboard: true),
      .pasteUnconfirmed(textOnClipboard: false),
      .failed(.noText),
      .failed(.noTarget),
      .failed(.targetChanged),
      .failed(.secureInput),
      .failed(.notEditable),
      .failed(.permissions),
      .failed(.keyboardLayout),
      .failed(.eventPost),
      .failed(.clipboard),
    ]
    for outcome in outcomes {
      XCTAssertFalse(outcome.message.isEmpty)
      XCTAssertLessThan(outcome.message.count, 60)
      XCTAssertFalse(outcome.message.contains("\n"))
    }
    XCTAssertEqual(DeliveryOutcome.pasted.message, "Pasted")
    XCTAssertEqual(DeliveryOutcome.copied.message, "Copied")
  }
}
