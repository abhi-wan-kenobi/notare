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
      revision: "84f3724aa6fd7b53cb90360270acdf0276665fb4", traits: [])
  ],
  targets: [
    .executableTarget(
      name: "NotareLite",
      dependencies: [
        .product(name: "FluidAudio", package: "FluidAudio")
      ]),
    .testTarget(name: "NotareLiteTests", dependencies: ["NotareLite"]),
  ],
  swiftLanguageModes: [.v5]
)
