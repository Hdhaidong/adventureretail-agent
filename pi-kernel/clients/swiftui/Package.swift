// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "ARConsole",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "ARConsole", targets: ["ARConsole"])
    ],
    targets: [
        .executableTarget(
            name: "ARConsole",
            path: "Sources/ARConsole"
        )
    ]
)
