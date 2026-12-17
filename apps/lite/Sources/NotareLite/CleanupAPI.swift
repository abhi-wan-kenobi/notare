import Foundation

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

// No custom base URL, redirects, cookies or HTTP cache. In particular a
// provider cannot redirect a transcript or bearer credential to a third party.
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}

enum CleanupAPI {
  private static let session: URLSession = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.urlCache = nil
    configuration.httpCookieStorage = nil
    configuration.urlCredentialStorage = nil
    configuration.timeoutIntervalForResource = 10
    return URLSession(configuration: configuration, delegate: NoRedirect(), delegateQueue: nil)
  }()

  static func endpoint(_ config: CleanupConfig) throws -> URL {
    guard
      config.model.range(
        of: #"\A[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}\z"#, options: .regularExpression) != nil,
      !config.model.contains("..")
    else { throw CleanupError.configuration }
    switch config.provider {
    case .openRouter: return URL(string: "https://openrouter.ai/api/v1/chat/completions")!
    case .ollama: return URL(string: "https://ollama.com/api/chat")!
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
    guard !key.isEmpty, key.utf8.allSatisfy({ (33...126).contains($0) }) else {
      throw CleanupError.credentials
    }
    var request = URLRequest(url: try endpoint(config))
    request.httpMethod = "POST"
    request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    let body: [String: Any]
    if config.provider == .bedrock {
      body = [
        "system": [["text": Cleanup.instruction]],
        "messages": [["role": "user", "content": [["text": text]]]],
        "inferenceConfig": ["maxTokens": 2048],
      ]
    } else {
      body = [
        "model": config.model, "stream": false,
        "messages": [
          ["role": "system", "content": Cleanup.instruction], ["role": "user", "content": text],
        ],
      ]
    }
    request.httpBody = try JSONSerialization.data(withJSONObject: body)
    return request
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
    case .ollama:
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
    static func generate(_ config: CleanupConfig, text: String) async throws -> String {
      if config.provider == .apple { return try await OnDeviceCleanup.generate(text) }
      guard config.provider.remote else { throw CleanupError.configuration }
      let key = try await CleanupKeys.shared.read(config.provider)
      try Task.checkCancellation()
      let (bytes, result) = try await session.bytes(for: request(config, text: text, key: key))
      defer { bytes.task.cancel() }
      guard let response = result as? HTTPURLResponse else { throw CleanupError.response }
      switch response.statusCode {
      case 200: break
      case 401, 403: throw CleanupError.credentials
      case 400, 404: throw CleanupError.configuration
      default: throw CleanupError.response
      }
      var data = Data()
      for try await byte in bytes {
        guard data.count < 262144 else { throw CleanupError.response }
        data.append(byte)
      }
      return try Self.response(data, provider: config.provider)
    }
  #endif
}
