import AVFoundation
import AppKit
import ApplicationServices
import Combine
import SwiftUI

struct Preferences: View {
  @ObservedObject var model: Dictation
  var updates: Updates?
  @State private var edited = ""
  @State private var original = ""
  @State private var from = ""
  @State private var to = ""
  @State private var trusted = AXIsProcessTrusted()
  @State private var configuringCleanup = false

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        HStack {
          Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 50, height: 50)
          VStack(alignment: .leading, spacing: 3) {
            Text("Notare Lite").font(.title2.bold())
            Text("On-device dictation").font(.callout).foregroundStyle(.secondary)
          }
          Spacer()
          Circle().fill(model.phase == .ready ? Color.green : .orange).frame(width: 8, height: 8)
        }
        Picker(
          "Speech model", selection: Binding(get: { model.speechModel }, set: model.selectModel)
        ) {
          ForEach(SpeechModel.allCases) { engine in Text(engine.name).tag(engine) }
        }.disabled(model.busy || model.phase == .loading)
        Text(
          model.speechModel == .parakeet
            ? "Fast, local transcription for English and other European languages."
            : "Multilingual, including Hindi. Detects the language automatically. May be slower than Parakeet."
        )
        .font(.callout).foregroundStyle(.secondary)
        Text(model.message).font(.headline).textSelection(.enabled)
        if model.phase == .setup {
          Text(
            "Download \(model.speechModel.name) once (about \(model.speechModel.size)). Audio stays on this Mac."
          )
          Button("Download and prepare model") { model.prepare(download: true) }
            .buttonStyle(.borderedProminent).controlSize(.large)
        } else if model.phase == .loading {
          ProgressView().progressViewStyle(.linear)
        } else {
          Text(
            "Place the cursor in another app. Press the shortcut to start, then press again to finish. You can also use the waveform in the menu bar."
          )
          .foregroundStyle(.secondary)
        }
        if model.missed != nil {
          Text(
            "Some speech in a recent dictation wasn’t recognized. You can keep dictating. Its audio stays in memory until you retry, discard or quit, or until another dictation has missing speech."
          )
          .font(.callout).foregroundStyle(.secondary)
          HStack {
            Button("Retry missing speech", action: model.retryMissed)
              .disabled(model.phase != .ready)
            Button("Discard audio", role: .destructive, action: model.discardMissed)
          }
        }
        Divider()
        VStack(alignment: .leading, spacing: 13) {
          Picker("Shortcut", selection: $model.shortcut) {
            ForEach(HotKey.labels.indices, id: \.self) { i in Text(HotKey.labels[i]).tag(i) }
          }.fixedSize()
          if model.shortcutError {
            Text("Shortcut unavailable. Choose another or use the menu bar.").foregroundStyle(
              .orange)
          }
          Toggle("Show live words on the orb", isOn: $model.showWords)
          Toggle("Paste at the cursor when I stop", isOn: $model.paste)
          if model.paste {
            Toggle("Restore the previous clipboard after pasting", isOn: $model.restore)
            if !trusted {
              Button("Allow Accessibility for pasting…") {
                _ = AXIsProcessTrustedWithOptions(
                  ["AXTrustedCheckOptionPrompt": true] as CFDictionary)
                if let url = URL(
                  string:
                    "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
                {
                  NSWorkspace.shared.open(url)
                }
              }
            }
          } else {
            Text("Finished dictations are copied. Use ⌘V to paste.").foregroundStyle(.secondary)
          }
          if AVCaptureDevice.authorizationStatus(for: .audio) == .denied {
            Link(
              "Open microphone permissions",
              destination: URL(
                string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone"
              )!)
          }
        }.disabled(model.busy)
        Divider()
        HStack {
          VStack(alignment: .leading, spacing: 4) {
            Text("AI cleanup before paste").font(.headline)
            Text(
              model.cleanup.provider == .off
                ? "Off" : "\(model.cleanup.provider.label) · \(model.cleanup.context.label)"
            ).foregroundStyle(.secondary)
          }
          Spacer()
          Button("Configure…") { configuringCleanup = true }.disabled(model.busy)
        }
        HStack {
          Button("Dictation History…") { model.showHistory?() }
          Text("Search, copy or manage saved text.").font(.callout).foregroundStyle(.secondary)
        }
        if !model.lastText.isEmpty {
          Divider()
          HStack {
            Text("Last dictation").font(.headline)
            Spacer()
            Button("Clear", action: model.clearLast).disabled(model.busy)
            Button("Copy") { model.copy(edited) }.disabled(edited.isEmpty)
          }
          TextEditor(text: $edited).font(.body).frame(minHeight: 78, maxHeight: 130)
            .padding(6).background(.background, in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(.quaternary))
          HStack {
            Text("Edit mistakes here. Cleared on quit.").foregroundStyle(.secondary)
            Spacer()
            Button("Find corrections") { model.suggest(original: original, edited: edited) }
              .disabled(original == edited || edited.isEmpty)
          }
        }
        Divider()
        VStack(alignment: .leading, spacing: 10) {
          Text("Corrections").font(.headline)
          Toggle("Suggest corrections from edits after pasting", isOn: $model.learn).disabled(
            model.busy || !model.paste)
          Text(
            "In supported text fields, Lite checks only the words you just dictated for a short time. Only replacements you approve are saved. You can also add a phrase below."
          )
          .font(.callout).foregroundStyle(.secondary)
          ForEach(model.proposals) { item in
            HStack {
              Text(item.from)
              Image(systemName: "arrow.right")
              Text(item.to).bold()
              if model.observations(item) > 1 {
                Text("\(model.observations(item)) dictations").font(.caption).foregroundStyle(
                  .secondary)
              }
              Spacer()
              Button("Ignore") { model.dismiss(item) }
              Button("Learn") { model.save(item) }.buttonStyle(.borderedProminent)
            }
          }
          HStack {
            TextField("What Lite heard", text: $from)
            Image(systemName: "arrow.right").foregroundStyle(.secondary)
            TextField("Use instead", text: $to)
            Button("Add") {
              model.save(Correction(from: source, to: replacement))
              from = ""
              to = ""
            }
            .disabled(
              source.isEmpty || replacement.isEmpty || source == replacement || source.count > 100
                || replacement.count > 100)
          }
          ForEach(model.rules) { rule in
            HStack {
              Text(rule.from).foregroundStyle(.secondary)
              Image(systemName: "arrow.right")
              Text(rule.to)
              Spacer()
              Button("Remove", role: .destructive) { model.remove(rule) }
            }
          }
        }
        if let updates {
          Divider()
          UpdateRow(updates: updates)
        }
        Divider()
        HStack {
          Button("Licenses") {
            if let url = Bundle.main.resourceURL { NSWorkspace.shared.open(url) }
          }
          Spacer()
          Button("Quit Notare Lite") { NSApp.terminate(nil) }
        }
      }.padding(24).frame(maxWidth: .infinity, alignment: .leading)
    }.frame(minWidth: 480, idealWidth: 520, minHeight: 480, idealHeight: 670)
      .onReceive(
        NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)
      ) { _ in trusted = AXIsProcessTrusted() }
      .sheet(isPresented: $configuringCleanup) { CleanupSettings(model: model) }
      .onReceive(model.$lastText) { value in
        original = value
        edited = value
      }
  }

  var source: String { from.trimmingCharacters(in: .whitespacesAndNewlines) }
  var replacement: String { to.trimmingCharacters(in: .whitespacesAndNewlines) }
}
