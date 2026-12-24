// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "NotareLite",
  platforms: [.macOS(.v14)],
  products: [.executable(name: "NotareLite", targets: ["NotareLite"])],
  dependencies: [
    // Same Parakeet runtime revision as OpenWhispr 1.12.7. No TTS or diarization.
    .package(
      url: "https://github.com/FluidInference/FluidAudio.git",
      revision: "84f3724aa6fd7b53cb90360270acdf0276665fb4", traits: []),
    .package(url: "https://github.com/sparkle-project/Sparkle.git", exact: "2.11.1"),
  ],
  targets: [
    .binaryTarget(
      name: "whisper",
      url:
        "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-b5907-xcframework.zip",
      checksum: "2482ad38f3c8f25a0521d284c9ad3e5838aaa812f57c936f32624b9b7b1bc36c"),
    .executableTarget(
      name: "NotareLite",
      dependencies: [
        .product(name: "FluidAudio", package: "FluidAudio"), "whisper",
        .product(name: "Sparkle", package: "Sparkle"),
      ],
      // Where the packaged app keeps Sparkle. `swift test` uses the build directory.
      linkerSettings: [
        .unsafeFlags(["-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks"])
      ]),
    .testTarget(name: "NotareLiteTests", dependencies: ["NotareLite"]),
  ],
  swiftLanguageModes: [.v5]
)
