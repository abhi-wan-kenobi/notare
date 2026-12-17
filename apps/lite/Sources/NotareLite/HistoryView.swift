import AppKit
import Combine
import SwiftUI

/// Window contents for dictation history. Clipboard is never read here; copy
/// writes the selected text only.
struct HistoryView: View {
  @ObservedObject var history: DictationHistory
  @State private var query = ""
  @State private var confirmingClear = false
  @State private var copied: UUID?

  var body: some View {
    VStack(spacing: 0) {
      header
      Divider()
      if let failure = history.failure {
        banner(failure)
      }
      if history.retention.isPersistent && history.unsavedCount > 0 {
        consent
      }
      if filtered.isEmpty {
        empty
      } else {
        list
      }
      Divider()
      footer
    }
    .frame(minWidth: 480, idealWidth: 560, minHeight: 400, idealHeight: 520)
    .onAppear { history.prune() }
    .onReceive(
      NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)
    ) { _ in history.prune() }
    .onReceive(Timer.publish(every: 60, on: .main, in: .common).autoconnect()) { _ in
      history.prune()
    }
  }

  private var header: some View {
    VStack(spacing: 10) {
      HStack(spacing: 12) {
        Text("Dictation History").font(.headline)
        Spacer()
        Text("Keep")
        Picker("Keep", selection: $history.retention) {
          ForEach(HistoryRetention.allCases) { option in
            Text(option.title).tag(option)
          }
        }
        .labelsHidden()
        .frame(width: 140)
        .help("How long dictation text is kept on this Mac")
      }
      TextField("Search dictations", text: $query)
        .textFieldStyle(.roundedBorder)
    }
    .padding(.horizontal, 16)
    .padding(.top, 14)
    .padding(.bottom, 10)
  }

  private func banner(_ text: String) -> some View {
    HStack(alignment: .firstTextBaseline) {
      Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
      Text(text).font(.callout).fixedSize(horizontal: false, vertical: true)
      Spacer()
      Button("Dismiss") { history.dismissFailure() }
    }
    .padding(12)
    .background(Color.orange.opacity(0.12))
  }

  private var consent: some View {
    HStack(alignment: .firstTextBaseline) {
      Text(
        "\(history.unsavedCount) earlier dictation\(history.unsavedCount == 1 ? "" : "s") from this session \(history.unsavedCount == 1 ? "is" : "are") not saved to disk."
      )
      .font(.callout)
      Spacer()
      Button("Discard earlier text", role: .destructive) { history.discardSessionEntries() }
      Button("Save to Disk") { history.saveSessionEntries() }
        .buttonStyle(.borderedProminent)
    }
    .padding(12)
    .background(Color.secondary.opacity(0.1))
  }

  private var list: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 0) {
        ForEach(filtered) { record in
          row(record)
          Divider().padding(.leading, 16)
        }
      }
    }
  }

  private func row(_ record: DictationRecord) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack {
        Text(record.date, format: .dateTime.year().month().day().hour().minute())
          .font(.caption).foregroundStyle(.secondary)
        Spacer()
        if copied == record.id {
          Text("Copied").font(.caption).foregroundStyle(.secondary)
        }
        Button("Copy") { copy(record.text, id: record.id) }
        Button("Delete", role: .destructive) { history.delete(record) }
      }
      if showsOriginal(record) {
        HStack(alignment: .firstTextBaseline) {
          Text("Heard").font(.caption2).foregroundStyle(.tertiary)
          Spacer()
          Button("Copy original") { copy(record.original, id: record.id) }
            .buttonStyle(.link)
        }
        Text(record.original)
          .font(.callout)
          .foregroundStyle(.secondary)
          .textSelection(.enabled)
          .fixedSize(horizontal: false, vertical: true)
      }
      Text(record.text)
        .font(.body)
        .textSelection(.enabled)
        .fixedSize(horizontal: false, vertical: true)
    }
    .padding(16)
  }

  private var empty: some View {
    VStack(spacing: 8) {
      Spacer()
      Image(systemName: "waveform").font(.largeTitle).foregroundStyle(.tertiary)
      Text(emptyMessage)
        .foregroundStyle(.secondary)
      if history.retention == .off {
        Text("Choose a retention period above to start keeping dictation text.")
          .font(.callout).foregroundStyle(.tertiary)
      }
      Spacer()
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private var footer: some View {
    HStack {
      Text(history.retention == .off ? "Not keeping history" : "\(filtered.count) shown")
        .font(.callout).foregroundStyle(.secondary)
      Spacer()
      Button("Clear All…", role: .destructive) { confirmingClear = true }
        .disabled(history.records.isEmpty)
        .confirmationDialog(
          "Clear all dictation history?",
          isPresented: $confirmingClear,
          titleVisibility: .visible
        ) {
          Button("Clear All", role: .destructive) { history.clearAll() }
          Button("Cancel", role: .cancel) {}
        } message: {
          Text("This permanently deletes every saved dictation, including the copy on disk.")
        }
    }
    .padding(16)
  }

  private var emptyMessage: String {
    if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      return "No matches for “\(query)”."
    }
    return history.retention == .off ? "Dictation history is off." : "No dictations yet."
  }

  private func showsOriginal(_ record: DictationRecord) -> Bool {
    !record.original.isEmpty && record.original != record.text
  }

  @MainActor
  private func copy(_ text: String, id: UUID) {
    let board = NSPasteboard.general
    board.clearContents()
    guard board.setString(text, forType: .string) else { return }
    copied = id
    Task { @MainActor in
      try? await Task.sleep(nanoseconds: 1_500_000_000)
      if copied == id { copied = nil }
    }
  }

  private var filtered: [DictationRecord] {
    let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return history.records }
    return history.records.filter {
      $0.text.localizedCaseInsensitiveContains(trimmed)
        || $0.original.localizedCaseInsensitiveContains(trimmed)
    }
  }
}
