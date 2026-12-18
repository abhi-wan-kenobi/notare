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

  func testWarmupCanOnlyLoadLocalWeightsAndContainsNoText() throws {
    let request = try CleanupAPI.localWarmRequest(.init(provider: .localOllama, model: "llama3.2"))
    XCTAssertEqual(request.url?.host, "127.0.0.1")
    XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
    let body = try XCTUnwrap(
      try JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? [String: Any])
    XCTAssertEqual((body["messages"] as? [Any])?.count, 0)
    XCTAssertThrowsError(
      try CleanupAPI.localWarmRequest(.init(provider: .ollama, model: "llama3.2")))
    XCTAssertThrowsError(
      try CleanupAPI.localWarmRequest(.init(provider: .localOllama, model: "llama:cloud")))
  }

  func testLocalOllamaStaysOnLoopbackWithoutCredentials() throws {
    let config = CleanupConfig(provider: .localOllama, model: "llama3.2")
    let request = try CleanupAPI.request(config, text: "ship it", key: "")
    XCTAssertEqual(request.url?.absoluteString, "http://127.0.0.1:11434/api/chat")
    XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
    XCTAssertNil(request.value(forHTTPHeaderField: "Proxy-Authorization"))
    let show = try CleanupAPI.localShowRequest(model: config.model)
    XCTAssertEqual(show.url?.absoluteString, "http://127.0.0.1:11434/api/show")
    XCTAssertEqual(show.httpMethod, "POST")
    XCTAssertNil(show.value(forHTTPHeaderField: "Authorization"))
    XCTAssertEqual(
      try CleanupAPI.response(
        Data(#"{"done":true,"message":{"content":"Ship it."}}"#.utf8), provider: .localOllama),
      "Ship it.")
  }

  func testCloudModelsAndRemoteHostsAreRefusedLocally() throws {
    for model in [
      "gpt-oss:120b-cloud", "qwen3:235b-cloud", "gpt-oss:cloud", "gemma3:latest-cloud",
    ] {
      XCTAssertFalse(CleanupAPI.isLocalModel(model), model)
      XCTAssertThrowsError(
        try CleanupAPI.endpoint(.init(provider: .localOllama, model: model)), model)
      XCTAssertThrowsError(try CleanupAPI.localShowRequest(model: model), model)
    }
    XCTAssertTrue(CleanupAPI.isLocalModel("llama3.2"))
    XCTAssertTrue(CleanupAPI.isLocalModel("qwen2.5-coder:7b-instruct-q4_K_M"))
    XCTAssertThrowsError(try CleanupAPI.endpoint(.init(provider: .localOllama, model: "")))
    XCTAssertThrowsError(try CleanupAPI.endpoint(.init(provider: .localOllama, model: "a/../b")))
    for body in [
      #"{"remote_model":"gpt-oss:120b","remote_host":"https://ollama.com"}"#,
      #"{"remote_host":"ollama.com"}"#,
      #"{"details":{"format":"cloud"}}"#,
      "not json",
    ] {
      XCTAssertFalse(CleanupAPI.isLocalShow(Data(body.utf8)), body)
    }
    XCTAssertFalse(
      CleanupAPI.isLocalShow(
        Data(#"{"details":{"format":"gguf"},"capabilities":["embedding"]}"#.utf8)))
    XCTAssertFalse(CleanupAPI.isLocalShow(Data(#"{"license":"MIT"}"#.utf8)))
    XCTAssertTrue(
      CleanupAPI.isLocalShow(
        Data(#"{"details":{"format":"gguf"},"capabilities":["completion"]}"#.utf8)))
    XCTAssertFalse(
      CleanupAPI.isLocalShow(
        Data(
          #"{"remote_model":"private-alias","details":{"format":"gguf"},"capabilities":["completion"]}"#
            .utf8)))
  }

  func testLocalAndCloudOllamaStayDistinct() throws {
    let cloud = try CleanupAPI.request(
      .init(provider: .ollama, model: "gpt-oss:120b"), text: "x", key: "test-key")
    let local = try CleanupAPI.request(
      .init(provider: .localOllama, model: "gpt-oss:120b"), text: "x", key: "test-key")
    XCTAssertEqual(cloud.url?.host, "ollama.com")
    XCTAssertEqual(cloud.value(forHTTPHeaderField: "Authorization"), "Bearer test-key")
    XCTAssertEqual(local.url?.host, "127.0.0.1")
    XCTAssertNil(local.value(forHTTPHeaderField: "Authorization"))
    XCTAssertTrue(CleanupProvider.ollama.remote)
    XCTAssertFalse(CleanupProvider.localOllama.remote)
    XCTAssertTrue(CleanupProvider.localOllama.label.contains("Mac"))
  }

  func testBedrockNeverInfersAnUnconfiguredRegion() {
    let data = Data(#"{"provider":"bedrock","model":"test"}"#.utf8)
    XCTAssertThrowsError(try JSONDecoder().decode(CleanupConfig.self, from: data))
  }

  func testCodeIndentationIsNotLost() async {
    let source = "  if ready:\n    send()\n"
    let output = await Cleanup.run(source, config: .init(provider: .localOllama, context: .code)) {
      _, text in text
    }
    XCTAssertEqual(output.text, source)
    XCTAssertNil(output.failure)
    XCTAssertFalse(
      Cleanup.accepts("if ready:\nsend()", for: "if ready:\n    send()", context: .code))
  }

  func testOldConfigDecodesWithGeneralContextAndKeepsConsent() throws {
    let old = #"{"provider":"ollama","model":"gpt-oss:20b","region":"us-east-1"}"#
    let config = try JSONDecoder().decode(CleanupConfig.self, from: Data(old.utf8))
    XCTAssertEqual(config.provider, .ollama)
    XCTAssertEqual(config.model, "gpt-oss:20b")
    XCTAssertEqual(config.context, .general)
    let empty = try JSONDecoder().decode(CleanupConfig.self, from: Data("{}".utf8))
    XCTAssertEqual(empty.context, .general)
    XCTAssertEqual(empty.provider, .off)
    let round = try JSONDecoder().decode(
      CleanupConfig.self,
      from: try JSONEncoder().encode(
        CleanupConfig(
          provider: .localOllama, model: "llama3.2", context: .code)))
    XCTAssertEqual(round.provider, .localOllama)
    XCTAssertEqual(round.context, .code)
  }

  func testAutomaticStyleUsesOnlyLocalBundleIdentityAndManualChoiceWins() throws {
    for (app, expected) in [
      ("com.apple.mail", CleanupContext.email), ("com.tinyspeck.slackmacgap", .message),
      ("com.microsoft.VSCode", .code), ("com.apple.Safari", .general),
    ] {
      let style = CleanupContext.automatic.resolved(for: app)
      XCTAssertEqual(style, expected)
      XCTAssertEqual(CleanupContext.email.resolved(for: app), .email)
      let request = try CleanupAPI.request(
        .init(provider: .localOllama, model: "llama3.2", context: style), text: "hello", key: "")
      let body = String(decoding: try XCTUnwrap(request.httpBody), as: UTF8.self)
      XCTAssertFalse(body.contains(app))
    }
    XCTAssertEqual(CleanupContext.automatic.resolved(for: nil), .general)
  }

  func testContextInstructionReachesEveryProviderBody() throws {
    let cases: [(CleanupProvider, String)] = [
      (.openRouter, "openai/gpt-4.1-mini"), (.ollama, "gpt-oss:20b"),
      (.localOllama, "llama3.2"), (.bedrock, "us.amazon.nova-lite-v1:0"),
    ]
    for (provider, model) in cases {
      for context in CleanupContext.allCases {
        let request = try CleanupAPI.request(
          .init(provider: provider, model: model, context: context), text: "x", key: "k")
        let json = try XCTUnwrap(
          try JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? [String: Any])
        let sent: String
        if provider == .bedrock {
          sent = try XCTUnwrap(
            ((json["system"] as? [[String: String]])?.first)?["text"])
        } else {
          let messages = try XCTUnwrap(json["messages"] as? [[String: String]])
          sent = try XCTUnwrap(messages.first?["content"])
          XCTAssertEqual(messages.first?["role"], "system")
        }
        XCTAssertEqual(sent, Cleanup.instruction(for: context))
      }
    }
  }

  func testCodeContextKeepsIdentifiersNumbersAndNegation() async {
    let source = "call getUser with 1.05 and do not retry"
    let clean = "Call getUser with 1.05 and do not retry."
    let output = await Cleanup.run(
      source, config: .init(provider: .apple, context: .code)
    ) { config, _ in
      XCTAssertEqual(config.context, .code)
      return clean
    }
    XCTAssertEqual(output.text, clean)
    XCTAssertNil(output.failure)
    for wrong in [
      "Call getuser with 1.05 and do not retry.",
      "Call getUser with 1.5 and do not retry.",
      "Call getUser with 1.05 and do retry.",
    ] {
      let fallback = await Cleanup.run(
        source, config: .init(provider: .apple, context: .code)
      ) { _, _ in wrong }
      XCTAssertEqual(fallback.text, source, wrong)
      XCTAssertEqual(fallback.failure, .changedWords, wrong)
    }
    // Prose casing is still editable in general context.
    XCTAssertTrue(Cleanup.accepts("HELLO there.", for: "hello there"))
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
