import SwiftUI

struct CleanupSettings: View {
  @ObservedObject var model: Dictation
  @Environment(\.dismiss) private var dismiss
  @State private var draft: CleanupConfig
  @State private var key = ""
  @State private var notice = ""
  @State private var saving = false

  init(model: Dictation) {
    self.model = model
    _draft = State(initialValue: model.cleanup)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 15) {
      Text("AI cleanup before paste").font(.title2.bold())
      Text(
        "Tidy punctuation, capitalization and pauses without answering a dictated prompt. If cleanup fails, Lite uses your original text."
      )
      Picker("Use", selection: $draft.provider) {
        ForEach(CleanupProvider.allCases) { provider in Text(provider.label).tag(provider) }
      }.onChange(of: draft.provider) { _, selected in
        key = ""
        notice = ""
        let context = draft.context
        draft =
          selected == model.cleanup.provider
          ? model.cleanup
          : CleanupConfig(
            provider: selected, model: selected.exampleModel, context: context)
      }
      if draft.provider != .off {
        Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 10) {
          GridRow {
            Text("Context")
            Picker("Context", selection: $draft.context) {
              ForEach(CleanupContext.allCases) { context in
                Text(context.label).tag(context)
              }
            }.labelsHidden()
          }
          if draft.provider == .localOllama {
            GridRow {
              Text("Local model")
              TextField("llama3.2", text: $draft.model).labelsHidden()
            }
          }
        }
        Text(draft.context.hint).font(.callout).foregroundStyle(.secondary)
      }
      if draft.provider == .apple {
        Text(
          OnDeviceCleanup.available
            ? "Ready. Cleanup runs on this Mac."
            : "Requires macOS 26 or later with Apple Intelligence enabled and its model ready. No text goes to the cloud."
        )
        .foregroundStyle(.secondary)
      } else if draft.provider == .localOllama {
        Label(
          "Sends each finished dictation, text only, to an Ollama model on this Mac at 127.0.0.1:11434. Nothing is sent to Ollama Cloud and no key is used.",
          systemImage: "desktopcomputer")
        Text(
          "Requires Ollama running on this Mac with the model pulled (for example, ollama pull llama3.2). Cloud-tagged models are refused. Before each request Lite asks the local daemon to confirm the model; if it reports a remote model or host, or cannot confirm it, nothing is sent and your original text is kept."
        )
        .font(.callout).foregroundStyle(.secondary)
      } else if draft.provider.remote {
        Label(
          "Each finished dictation sends its text, not audio, to \(draft.provider.label). Provider fees and data policies apply. No automatic provider switching.",
          systemImage: "network")
        Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 10) {
          GridRow {
            Text("Model ID")
            TextField("Model ID", text: $draft.model).labelsHidden()
          }
          if draft.provider == .bedrock {
            GridRow {
              Text("AWS region")
              TextField("us-east-1", text: $draft.region).labelsHidden()
            }
          }
          GridRow {
            Text("API key")
            SecureField("Enter a key or reuse the saved key", text: $key).labelsHidden()
          }
        }
        Text(
          draft.provider == .bedrock
            ? "Use a Bedrock API key, not an AWS access key pair. Keys are saved in macOS Keychain."
            : "Keys are saved in macOS Keychain. Turning cleanup off does not delete a saved key."
        )
        .font(.callout).foregroundStyle(.secondary)
        Button("Remove saved \(draft.provider.label) key", role: .destructive) {
          change(remove: true)
        }
      } else {
        Text("Only your approved corrections will be applied.").foregroundStyle(.secondary)
      }
      if !notice.isEmpty { Text(notice).font(.callout) }
      HStack {
        Spacer()
        Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
        Button(draft.provider.remote ? "Enable \(draft.provider.label)" : "Save") {
          change(remove: false)
        }
        .buttonStyle(.borderedProminent)
        .disabled(draft.provider == .apple && !OnDeviceCleanup.available)
      }
    }
    .padding(24).frame(width: 470, alignment: .leading).fixedSize(horizontal: false, vertical: true)
    .disabled(saving || model.busy).interactiveDismissDisabled(saving)
  }

  private func change(remove: Bool) {
    saving = true
    let provider = draft.provider
    let value = key.trimmingCharacters(in: .whitespacesAndNewlines)
    key = ""
    Task { @MainActor in
      defer { saving = false }
      do {
        if remove {
          try await CleanupKeys.shared.delete(provider)
          if model.cleanup.provider == provider { model.setCleanup(CleanupConfig()) }
          notice = "Key removed."
          return
        }
        if provider == .localOllama {
          draft.model = draft.model.trimmingCharacters(in: .whitespacesAndNewlines)
          _ = try CleanupAPI.endpoint(draft)
        }
        if provider.remote {
          draft.model = draft.model.trimmingCharacters(in: .whitespacesAndNewlines)
          draft.region = draft.region.trimmingCharacters(in: .whitespacesAndNewlines)
          _ = try CleanupAPI.endpoint(draft)
          if value.isEmpty {
            _ = try await CleanupKeys.shared.read(provider)
          } else {
            try await CleanupKeys.shared.save(value, for: provider)
          }
        }
        model.setCleanup(draft)
        dismiss()
      } catch {
        notice = (error as? CleanupError)?.message ?? "Couldn’t save cleanup settings."
      }
    }
  }
}
