import Foundation
import XCTest

@testable import NotareLite

final class CleanupTests: XCTestCase {
  func testOffDoesNotInvokeModel() async {
    let result = await Cleanup.run("keep this", config: CleanupConfig()) { _, _ in
      XCTFail("Off must never send a request")
      return ""
    }
    XCTAssertEqual(result.text, "keep this")
    XCTAssertNil(result.failure)
  }

  func testKeepThePromptDoNotAnswerOrChangeIt() async {
    let source = "um please write a function do not call it with 1.05"
    let clean = "Please write a function. Do not call it with 1.05."
    let result = await Cleanup.run(source, config: .init(provider: .apple)) { _, _ in clean }
    XCTAssertEqual(result.text, clean)
    XCTAssertNil(result.failure)
    for wrong in [
      "Sure, here is the function", "Please write a function.",
      "Please write a function. Do call it with 1.05.",
      "Please write a function. Do not call it with 1:05.", "",
    ] {
      let fallback = await Cleanup.run(source, config: .init(provider: .apple)) { _, _ in wrong }
      XCTAssertEqual(fallback.text, source)
      XCTAssertEqual(fallback.failure, .changedWords)
    }
    XCTAssertTrue(Cleanup.accepts("Send /tmp/a_B to me.", for: "send /tmp/a_B to me"))
    XCTAssertFalse(Cleanup.accepts("Send /tmp/a_b to me.", for: "send /tmp/a_B to me"))
  }

  func testParagraphBreaksSurviveAtWordLimit() async {
    let source = String(repeating: "hi ", count: 532) + "ok\n\nlast paragraph"
    let output = await Cleanup.run(source, config: .init(provider: .apple)) { _, part in part }
    XCTAssertEqual(output.text, source)
    XCTAssertNil(output.failure)
  }

  func testWhitespaceNeverLeavesTheDevice() async {
    let output = await Cleanup.run(" \n ", config: .init(provider: .bedrock)) { _, _ in
      XCTFail("No speech to send")
      return "unexpected"
    }
    XCTAssertEqual(output.text, " \n ")
  }

  func testLateOrFailedChunkPreservesCompleteOriginal() async {
    let source = String(repeating: "tell me why ", count: 160) + "and keep the ending"
    let result = await Cleanup.run(source, config: .init(provider: .ollama)) { _, part in
      if part.contains("ending") { throw CleanupError.credentials }
      return part.uppercased()
    }
    XCTAssertEqual(result.text, source)
    XCTAssertEqual(result.failure, .credentials)
    let timeout = await Cleanup.run(
      source, config: .init(provider: .apple), timeout: .milliseconds(5)
    ) { _, _ in
      try await Task.sleep(for: .seconds(30))
      return "not a transcript"
    }
    XCTAssertEqual(timeout.text, source)
    XCTAssertEqual(timeout.failure, .timeout)
  }

  func testCloudContractsAndCompletionReasons() throws {
    let samples: [(CleanupProvider, String, String, String)] = [
      (
        .openRouter, "openrouter.ai", "/api/v1/chat/completions",
        #"{"choices":[{"finish_reason":"stop","message":{"content":"Write it."}}]}"#
      ),
      (.ollama, "ollama.com", "/api/chat", #"{"done":true,"message":{"content":"Write it."}}"#),
      (
        .bedrock, "bedrock-runtime.us-east-1.amazonaws.com",
        "/model/us.amazon.nova-lite-v1:0/converse",
        #"{"stopReason":"end_turn","output":{"message":{"content":[{"text":"Write it."}]}}}"#
      ),
    ]
    for (provider, host, path, body) in samples {
      let config = CleanupConfig(provider: provider, model: provider.exampleModel)
      let key = UUID().uuidString
      let request = try CleanupAPI.request(config, text: "write it", key: key)
      XCTAssertEqual(request.url?.host, host)
      XCTAssertEqual(request.url?.path, path)
      XCTAssertEqual(request.url?.scheme, "https")
      XCTAssertTrue(request.value(forHTTPHeaderField: "Authorization") == "Bearer \(key)")
      let data = try XCTUnwrap(request.httpBody)
      XCTAssertFalse(String(decoding: data, as: UTF8.self).contains(key))
      let json = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [String: Any])
      let messages = try XCTUnwrap(json["messages"] as? [[String: Any]])
      XCTAssertEqual(messages.last?["role"] as? String, "user")
      if provider == .bedrock {
        XCTAssertEqual(
          (messages.last?["content"] as? [[String: String]])?.first?["text"], "write it")
        XCTAssertNotNil(json["system"])
      } else {
        XCTAssertEqual(json["stream"] as? Bool, false)
        XCTAssertEqual(messages.last?["content"] as? String, "write it")
        XCTAssertEqual(messages.first?["role"] as? String, "system")
      }
      XCTAssertEqual(try CleanupAPI.response(Data(body.utf8), provider: provider), "Write it.")
      let incomplete = body.replacingOccurrences(of: "\"stop\"", with: "\"length\"")
        .replacingOccurrences(of: "end_turn", with: "max_tokens").replacingOccurrences(
          of: "true", with: "false")
      XCTAssertThrowsError(try CleanupAPI.response(Data(incomplete.utf8), provider: provider))
    }
  }

  func testNoArbitraryDestinationOrHeaderInjection() {
    for region in ["us-east-1@host", "us-east-1.attacker.test/", "us-east-1\n", ""] {
      XCTAssertThrowsError(
        try CleanupAPI.endpoint(.init(provider: .bedrock, model: "nova", region: region)))
    }
    XCTAssertThrowsError(try CleanupAPI.endpoint(.init(provider: .apple, model: "nova")))
    XCTAssertThrowsError(try CleanupAPI.endpoint(.init(provider: .bedrock, model: "a/../b")))
    XCTAssertThrowsError(
      try CleanupAPI.request(.init(provider: .ollama, model: "a"), text: "x", key: "a\nb"))
  }
}
