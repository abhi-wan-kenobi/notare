import Foundation
import FoundationModels
import Security

enum OnDeviceCleanup {
  static var available: Bool {
    if #available(macOS 26.0, *), case .available = SystemLanguageModel.default.availability {
      return true
    }
    return false
  }

  static func generate(_ text: String, context: CleanupContext = .general) async throws -> String {
    guard #available(macOS 26.0, *), available else { throw CleanupError.unavailable }
    let session = LanguageModelSession(instructions: Cleanup.instruction(for: context))
    let response = try await session.respond(to: text, options: GenerationOptions(temperature: 0))
    return response.content
  }
}

// Classic macOS login Keychain, isolated per provider. No credentials in
// defaults, transcript history, SwiftUI model state or diagnostic messages.
actor CleanupKeys {
  static let shared = CleanupKeys()
  private let service: String
  init(service: String = "be.abhishek.notare.lite.cleanup") { self.service = service }

  private func query(_ provider: CleanupProvider) -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
      kSecAttrAccount as String: provider.rawValue, kSecAttrSynchronizable as String: false,
    ]
  }

  func read(_ provider: CleanupProvider) throws -> String {
    var match = query(provider)
    match[kSecReturnData as String] = true
    match[kSecMatchLimit as String] = kSecMatchLimitOne
    var item: CFTypeRef?
    guard SecItemCopyMatching(match as CFDictionary, &item) == errSecSuccess,
      let data = item as? Data, let key = String(data: data, encoding: .utf8), !key.isEmpty
    else { throw CleanupError.credentials }
    return key
  }

  func save(_ value: String, for provider: CleanupProvider) throws {
    guard provider.remote, !value.isEmpty, value.utf8.allSatisfy({ (33...126).contains($0) }) else {
      throw CleanupError.credentials
    }
    var item = query(provider)
    let values = [kSecValueData as String: Data(value.utf8)]
    let updated = SecItemUpdate(item as CFDictionary, values as CFDictionary)
    if updated == errSecSuccess { return }
    guard updated == errSecItemNotFound else { throw CleanupError.credentials }
    item[kSecValueData as String] = Data(value.utf8)
    guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else {
      throw CleanupError.credentials
    }
  }

  func delete(_ provider: CleanupProvider) throws {
    let status = SecItemDelete(query(provider) as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else {
      throw CleanupError.credentials
    }
  }
}
