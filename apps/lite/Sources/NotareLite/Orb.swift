import AppKit
import SwiftUI

@MainActor
final class OrbPanel: NSPanel {
  private var retirement: Task<Void, Never>?

  init(model: Dictation) {
    super.init(
      contentRect: NSRect(x: 0, y: 0, width: 344, height: 56),
      styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    isFloatingPanel = true
    level = .floating
    hidesOnDeactivate = false
    collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    isOpaque = false
    backgroundColor = .clear
    hasShadow = false
    contentView = NSHostingView(rootView: LiveOrb(model: model))
    isReleasedWhenClosed = false
  }

  override var canBecomeKey: Bool { false }
  override var canBecomeMain: Bool { false }

  func update(for phase: Dictation.Phase) {
    retirement?.cancel()
    if phase == .listening || phase == .starting {
      let screen =
        NSScreen.screens.first { $0.frame.contains(NSEvent.mouseLocation) } ?? NSScreen.main
      if let visible = screen?.visibleFrame {
        setFrameOrigin(NSPoint(x: visible.midX - frame.width / 2, y: visible.minY + 28))
      }
      orderFrontRegardless()
    } else if phase != .finishing && isVisible {
      retirement = Task { [weak self] in
        do { try await Task.sleep(nanoseconds: 2_500_000_000) } catch { return }
        self?.orderOut(nil)
      }
    }
  }
}

struct LiveOrb: View {
  @ObservedObject var model: Dictation
  @State private var heights = [CGFloat](repeating: 0.08, count: 10)

  var body: some View {
    OrbFace(
      phase: model.phase, message: model.message, words: model.showWords ? model.preview : "",
      heights: heights, stop: model.toggle
    )
    .onChange(of: model.level) { _, value in
      withAnimation(.linear(duration: 0.08)) {
        heights.removeFirst()
        heights.append(CGFloat(value))
      }
    }
  }
}

struct OrbFace: View {
  let phase: Dictation.Phase
  let message: String
  let words: String
  let heights: [CGFloat]
  let stop: () -> Void
  private let accent = Color(red: 0.35, green: 0.93, blue: 0.78)

  var body: some View {
    HStack(spacing: 12) {
      if phase == .listening {
        HStack(spacing: 2) {
          ForEach(heights.indices, id: \.self) { i in
            Capsule().fill(accent.opacity(0.55 + Double(i) * 0.05))
              .frame(width: 2, height: max(3, 25 * heights[i]))
          }
        }.accessibilityHidden(true)
      } else if phase == .finishing || phase == .starting {
        ProgressView().controlSize(.small).colorScheme(.dark)
      } else {
        Image(systemName: "waveform").foregroundStyle(accent)
      }
      let hasWords = phase == .listening && !words.isEmpty
      Text(hasWords ? words : message)
        .font(.system(size: 14, weight: .medium, design: .rounded))
        .foregroundStyle(.white.opacity(hasWords ? 1 : 0.85))
        .lineLimit(2).truncationMode(.head)
        .frame(maxWidth: .infinity, alignment: .leading)
      if phase == .listening {
        Button(action: stop) {
          RoundedRectangle(cornerRadius: 3).fill(Color(red: 1, green: 0.42, blue: 0.39))
            .frame(width: 12, height: 12).frame(width: 28, height: 28)
            .background(.white.opacity(0.10), in: Circle())
        }.buttonStyle(.plain).accessibilityLabel("Stop dictation").help("Stop dictation")
      }
    }
    .padding(.leading, 17).padding(.trailing, 10).frame(width: 336, height: 46)
    .background(Color(red: 0.08, green: 0.09, blue: 0.10).opacity(0.98), in: Capsule())
    .overlay(Capsule().stroke(.white.opacity(0.16), lineWidth: 1))
    .frame(width: 344, height: 56)
  }
}
