import Combine
import Foundation
import Sparkle
import SwiftUI

/// Scheduled checks only rename the menu item. A window that took focus could
/// land between Stop and the paste.
@MainActor
final class Updates: NSObject, ObservableObject, SPUStandardUserDriverDelegate {
  @Published private(set) var available: String?
  private var controller: SPUStandardUpdaterController!

  override init() {
    super.init()
    controller = SPUStandardUpdaterController(
      startingUpdater: true, updaterDelegate: nil, userDriverDelegate: self)
  }

  var automatic: Bool {
    get { controller.updater.automaticallyChecksForUpdates }
    set {
      objectWillChange.send()
      controller.updater.automaticallyChecksForUpdates = newValue
    }
  }

  func check() { controller.checkForUpdates(nil) }

  // Sparkle calls its delegate on the main thread, without declaring it.
  nonisolated var supportsGentleScheduledUpdateReminders: Bool { true }

  nonisolated func standardUserDriverShouldHandleShowingScheduledUpdate(
    _ update: SUAppcastItem, andInImmediateFocus immediateFocus: Bool
  ) -> Bool { false }

  nonisolated func standardUserDriverWillHandleShowingUpdate(
    _ handleShowingUpdate: Bool, forUpdate update: SUAppcastItem, state: SPUUserUpdateState
  ) {
    let version = update.displayVersionString
    MainActor.assumeIsolated { available = version }
  }

  nonisolated func standardUserDriverWillFinishUpdateSession() {
    MainActor.assumeIsolated { available = nil }
  }
}

struct UpdateRow: View {
  @ObservedObject var updates: Updates

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack {
        VStack(alignment: .leading, spacing: 4) {
          Text("Updates").font(.headline)
          Text("Version \(version)").foregroundStyle(.secondary)
        }
        Spacer()
        Button(updates.available.map { "Update to \($0)…" } ?? "Check for Updates…") {
          updates.check()
        }
      }
      Toggle(
        "Check for updates automatically",
        isOn: Binding(get: { updates.automatic }, set: { updates.automatic = $0 }))
    }
  }

  private var version: String {
    Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
  }
}
