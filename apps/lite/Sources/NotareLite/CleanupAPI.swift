import Foundation

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

// No redirects, cookies or HTTP cache. In particular a provider cannot
// redirect a transcript or bearer credential to a third party. Redirects are
// also refused by hand so a 3xx body is never interpreted as a reply.
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}

enum CleanupAPI {
  static let localBase = URL(string: "http://127.0.0.1:11434")!

  // Ephemeral, no proxy, no cache: a transcript must never leave through an
  // environment-configured proxy or a stale cached response.
  private static let session: URLSession = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.urlCache = nil
    configuration.httpCookieStorage = nil
    configuration.urlCredentialStorage = nil
    configuration.timeoutIntervalForResource = 10
    // An empty proxy dictionary overrides the system configuration: neither a
    // PAC file nor HTTP(S)_PROXY may see a transcript.
    configuration.connectionProxyDictionary = [AnyHashable: Any]()
    return URLSession(configuration: configuration, delegate: NoRedirect(), delegateQueue: nil)
  }()

  // Local models run on the loopback interface only. A cloud alias such as
  // `gpt-oss:120b-cloud` is an Ollama-hosted model, not a local one.
  static func isLocalModel(_ model: String) -> Bool {
    guard isSafeModel(model) else { return false }
    let parts = model.lowercased().split(whereSeparator: { ":-_/".contains($0) })
    return !parts.isEmpty && !parts.contains("cloud")
  }

  private static func isSafeModel(_ model: String) -> Bool {
    model.range(of: #"\A[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}\z"#, options: .regularExpression)
      != nil && !model.contains("..")
  }

  static func endpoint(_ config: CleanupConfig) throws -> URL {
    guard isSafeModel(config.model) else { throw CleanupError.configuration }
    switch config.provider {
    case .openRouter: return URL(string: "https://openrouter.ai/api/v1/chat/completions")!
    case .ollama: return URL(string: "https://ollama.com/api/chat")!
    case .localOllama:
      guard isLocalModel(config.model), let url = URL(string: "\(localBase)/api/chat") else {
        throw CleanupError.configuration
      }
      return url
    case .bedrock:
      guard
        config.region.range(
          of: #"\A[a-z]{2}-[a-z]+(-[a-z]+)?-[0-9]+\z"#, options: .regularExpression) != nil,
        config.region.utf8.count <= 32, !config.model.contains("/"),
        let url = URL(
          string:
            "https://bedrock-runtime.\(config.region).amazonaws.com/model/\(config.model)/converse")
      else { throw CleanupError.configuration }
      return url
    case .off, .apple: throw CleanupError.configuration
    }
  }

  static func request(_ config: CleanupConfig, text: String, key: String) throws -> URLRequest {
    var request = URLRequest(url: try endpoint(config))
    request.timeoutInterval = 10
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    if config.provider != .localOllama {
      guard !key.isEmpty, key.utf8.allSatisfy({ (33...126).contains($0) }) else {
        throw CleanupError.credentials
      }
      request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
    }
    var body: [String: Any]
    if config.provider == .bedrock {
      body = [
        "system": [["text": Cleanup.instruction(for: config.context)]],
        "messages": [["role": "user", "content": [["text": text]]]],
        "inferenceConfig": ["maxTokens": 2048],
      ]
    } else {
      var messages = [["role": "system", "content": Cleanup.instruction(for: config.context)]]
      if config.provider == .localOllama {
        // A short demonstration helps small chat models edit instead of
        // answering a question. No previous dictation is ever included.
        messages.append(["role": "user", "content": "did you see my message"])
        messages.append(["role": "assistant", "content": "Did you see my message?"])
      }
      messages.append(["role": "user", "content": text])
      body = ["model": config.model, "stream": false, "messages": messages]
    }
    if config.provider == .localOllama {
      // Small local chat models can otherwise spend the entire paste deadline
      // reasoning or generating a continuation for a one-line dictation.
      body["think"] = false
      body["options"] = [
        "temperature": 0, "num_predict": min(2048, max(48, text.utf8.count + 16)),
        "num_thread": localThreads,
      ]
    }
    request.httpBody = try JSONSerialization.data(withJSONObject: body)
    return request
  }

  // Empty chat requests load the model without generating or sharing any
  // transcript. Match the CPU settings so Ollama can reuse the same runner.
  static func localWarmRequest(_ config: CleanupConfig) throws -> URLRequest {
    guard config.provider == .localOllama else { throw CleanupError.configuration }
    var request = URLRequest(url: try endpoint(config))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    let body: [String: Any] = [
      "model": config.model, "messages": [], "stream": false,
      "options": ["num_thread": localThreads],
    ]
    request.httpBody = try JSONSerialization.data(withJSONObject: body)
    return request
  }

  private static let localThreads = min(4, max(1, ProcessInfo.processInfo.activeProcessorCount / 2))

  // Preflight for a local model: ask the daemon what this model actually is.
  // Anything that resolves to a remote host or cloud model is refused before
  // a single transcript byte is sent.
  static func localShowRequest(model: String) throws -> URLRequest {
    guard isLocalModel(model),
      let url = URL(string: "\(localBase)/api/show")
    else { throw CleanupError.configuration }
    var request = URLRequest(url: url)
    request.timeoutInterval = 3
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONSerialization.data(withJSONObject: ["model": model])
    return request
  }

  // Require positive evidence of an installed chat model, not just absence
  // of a cloud tag. An embedding model or malformed reply cannot opt in.
  static func isLocalShow(_ data: Data) -> Bool {
    guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      return false
    }
    for key in ["remote_model", "remote_host"] {
      if let value = json[key] {
        if value is NSNull { continue }
        return false
      }
    }
    guard let details = json["details"] as? [String: Any],
      let format = details["format"] as? String,
      ["gguf", "safetensors"].contains(format.lowercased()),
      let capabilities = json["capabilities"] as? [String]
    else { return false }
    return capabilities.contains("completion")
  }

  static func response(_ data: Data, provider: CleanupProvider) throws -> String {
    typealias Object = [String: Any]
    guard let json = try JSONSerialization.jsonObject(with: data) as? Object else {
      throw CleanupError.response
    }
    let content: String?
    switch provider {
    case .openRouter:
      let choice = (json["choices"] as? [Object])?.first
      guard choice?["finish_reason"] as? String == "stop" else { throw CleanupError.response }
      content = (choice?["message"] as? Object)?["content"] as? String
    case .ollama, .localOllama:
      guard json["done"] as? Bool == true, json["done_reason"] as? String != "length" else {
        throw CleanupError.response
      }
      content = (json["message"] as? Object)?["content"] as? String
    case .bedrock:
      guard json["stopReason"] as? String == "end_turn" else { throw CleanupError.response }
      let message = (json["output"] as? Object)?["message"] as? Object
      content = (message?["content"] as? [Object])?.compactMap { $0["text"] as? String }.joined()
    case .off, .apple: throw CleanupError.configuration
    }
    guard let content, !content.isEmpty else { throw CleanupError.response }
    return content
  }

  #if os(macOS)
    private static func send(_ request: URLRequest) async throws -> Data {
      let (bytes, result) = try await session.bytes(for: request)
      defer { bytes.task.cancel() }
      guard let response = result as? HTTPURLResponse else { throw CleanupError.response }
      switch response.statusCode {
      case 200: break
      case 301, 302, 303, 307, 308: throw CleanupError.configuration
      case 401, 403: throw CleanupError.credentials
      case 400, 404: throw CleanupError.configuration
      default: throw CleanupError.response
      }
      // A local or cloud reply is JSON, never a stream or a redirect page.
      guard response.value(forHTTPHeaderField: "Content-Type")?.contains("json") != false else {
        throw CleanupError.response
      }
      var data = Data()
      for try await byte in bytes {
        guard data.count < 262144 else { throw CleanupError.response }
        data.append(byte)
      }
      return data
    }

    // Fail closed: a model the daemon reports as remote, or that it cannot
    // confirm at all, never receives a transcript.
    static func validateLocal(_ model: String) async throws {
      guard isLocalModel(model) else { throw CleanupError.configuration }
      guard isLocalShow(try await send(localShowRequest(model: model))) else {
        throw CleanupError.configuration
      }
    }

    static func warmLocal(_ config: CleanupConfig) async throws {
      let request = try localWarmRequest(config)
      try await validateLocal(config.model)
      try Task.checkCancellation()
      _ = try await send(request)
    }

    static func generate(_ config: CleanupConfig, text: String) async throws -> String {
      if config.provider == .apple {
        return try await OnDeviceCleanup.generate(text, context: config.context)
      }
      guard config.provider != .off else { throw CleanupError.configuration }
      let key: String
      if config.provider.remote {
        key = try await CleanupKeys.shared.read(config.provider)
      } else {
        key = ""
      }
      try Task.checkCancellation()
      if config.provider == .localOllama {
        try await validateLocal(config.model)
        try Task.checkCancellation()
      }
      let data = try await send(request(config, text: text, key: key))
      return try Self.response(data, provider: config.provider)
    }
  #endif
}
