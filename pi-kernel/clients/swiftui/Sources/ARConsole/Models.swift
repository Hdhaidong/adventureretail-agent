import Foundation

// MARK: - 配置

struct AppConfig: Codable {
    var baseURL: String = "http://127.0.0.1:8901"
    var token: String = ""
}

enum ConfigStore {
    static var url: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".ar-console.json")
    }

    static func load() -> AppConfig {
        guard let data = try? Data(contentsOf: url),
              let cfg = try? JSONDecoder().decode(AppConfig.self, from: data) else {
            return AppConfig()
        }
        return cfg
    }

    static func save(_ cfg: AppConfig) {
        if let data = try? JSONEncoder().encode(cfg) {
            try? data.write(to: url)
        }
    }
}

// MARK: - 模型（与 PI 控制台 /api 投影对齐）

struct Overview: Codable {
    var brand: String?
    var sessions: Int?
    var tasks: Int?
    var drafts: Int?
    var channels: Int?
}

struct TaskItem: Codable, Identifiable {
    var id: String
    var title: String
    var status: String?
    var createdBy: String?
    var instructions: String?
    var nextRunAt: String?
}

struct NotificationItem: Codable, Identifiable {
    var id: String
    var type: String
    var title: String
    var body: String?
    var level: String
    var createdAt: String
    var readAt: String?
}

struct WebhookSubscription: Codable, Identifiable {
    var id: String
    var url: String
    var topics: [String]
    var enabled: Bool
    var secretSet: Bool
    var createdAt: String
}

struct WebhookDelivery: Codable, Identifiable {
    var id: String
    var topic: String
    var url: String
    var status: String
    var attempts: Int
    var error: String?
    var createdAt: String
}

struct Persona: Codable, Identifiable {
    var id: String
    var name: String
    var description: String?
    var rules: [String]
}

struct PersonaResponse: Codable {
    var enabled: Bool
    var active: String?
    var personas: [Persona]
}

struct KnowledgePack: Codable, Identifiable {
    var id: String
    var name: String
    var version: String
    var entries: Int
    var integrity: String
}

struct Insight: Codable, Identifiable {
    var id: String
    var ruleId: String
    var title: String
    var detail: String
    var severity: String
    var entity: String
    var metric: String
}

struct InsightsResponse: Codable {
    var enabled: Bool
    var insights: [Insight]
    var counts: Counts?

    struct Counts: Codable {
        var total: Int
        var critical: Int
        var warn: Int
        var info: Int
        var unacked: Int
    }
}

struct PersonaSelect: Codable { var id: String }
