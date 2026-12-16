import SwiftUI

enum ConsoleSection: String, CaseIterable, Identifiable {
    case overview, tasks, notifications, webhooks, personas, knowledge, insights
    var id: String { rawValue }
    var title: String {
        switch self {
        case .overview: return "概览"
        case .tasks: return "任务"
        case .notifications: return "通知"
        case .webhooks: return "Webhook"
        case .personas: return "Persona"
        case .knowledge: return "知识包"
        case .insights: return "洞察"
        }
    }
    var icon: String {
        switch self {
        case .overview: return "gauge.with.dots.needle.67percent"
        case .tasks: return "checklist"
        case .notifications: return "bell"
        case .webhooks: return "bolt.horizontal"
        case .personas: return "person.crop.circle"
        case .knowledge: return "books.vertical"
        case .insights: return "chart.line.uptrend.xyaxis"
        }
    }
}

@MainActor
final class ConsoleModel: ObservableObject {
    let api = APIClient()
    @Published var overview: Overview?
    @Published var tasks: [TaskItem] = []
    @Published var notifications: [NotificationItem] = []
    @Published var webhooks: [WebhookSubscription] = []
    @Published var deliveries: [WebhookDelivery] = []
    @Published var personas: PersonaResponse?
    @Published var packs: [KnowledgePack] = []
    @Published var insights: InsightsResponse?
    @Published var error: String?
    @Published var showSettings = false

    func refreshAll() async {
        async let o: Overview? = try? api.get("/api/overview", as: Overview.self)
        async let t: TaskList? = try? api.get("/api/tasks", as: TaskList.self)
        async let n: NotificationsResponse? = try? api.get("/api/notifications", as: NotificationsResponse.self)
        async let w: WebhooksResponse? = try? api.get("/api/webhooks", as: WebhooksResponse.self)
        async let d: DeliveriesResponse? = try? api.get("/api/webhooks/deliveries?limit=30", as: DeliveriesResponse.self)
        async let p: PersonaResponse? = try? api.get("/api/persona", as: PersonaResponse.self)
        async let k: KnowledgeResponse? = try? api.get("/api/knowledge", as: KnowledgeResponse.self)
        async let i: InsightsResponse? = try? api.get("/api/insights", as: InsightsResponse.self)

        overview = await o
        tasks = await t?.list ?? []
        notifications = await n?.notifications ?? []
        webhooks = await w?.subscriptions ?? []
        deliveries = await d?.deliveries ?? []
        personas = await p
        packs = await k?.packs ?? []
        insights = await i
    }

    func selectPersona(_ id: String) async {
        do {
            _ = try await api.put("/api/persona", body: PersonaSelect(id: id), as: PersonaSelectResponse.self)
            personas = try? await api.get("/api/persona", as: PersonaResponse.self)
        } catch { self.error = error.localizedDescription }
    }

    func markAllRead() async {
        _ = try? await api.post("/api/notifications/read-all", body: EmptyBody(), as: EmptyBody.self)
        if let n = try? await api.get("/api/notifications", as: NotificationsResponse.self) {
            notifications = n.notifications
        }
    }
}

struct TaskList: Codable { var list: [TaskItem] }
struct NotificationsResponse: Codable { var notifications: [NotificationItem] }
struct WebhooksResponse: Codable { var subscriptions: [WebhookSubscription] }
struct DeliveriesResponse: Codable { var deliveries: [WebhookDelivery] }
struct KnowledgeResponse: Codable { var packs: [KnowledgePack] }
struct PersonaSelectResponse: Codable { var persona: Persona }
struct EmptyBody: Codable {}

struct ContentView: View {
    @StateObject private var model = ConsoleModel()
    @State private var selection: ConsoleSection? = .overview

    var body: some View {
        NavigationSplitView {
            List(selection: $selection) {
                Section("工作台") {
                    row(.overview); row(.tasks); row(.notifications)
                }
                Section("能力") {
                    row(.webhooks); row(.personas); row(.knowledge); row(.insights)
                }
            }
            .listStyle(.sidebar)
            .navigationTitle("Adventure Retail")
            .toolbar {
                ToolbarItem {
                    Button { Task { await model.refreshAll() } } label: { Image(systemName: "arrow.clockwise") }
                }
                ToolbarItem {
                    Button { model.showSettings = true } label: { Image(systemName: "gearshape") }
                }
            }
        } detail: {
            Group {
                switch selection ?? .overview {
                case .overview: OverviewView(model: model)
                case .tasks: TasksView(model: model)
                case .notifications: NotificationsView(model: model)
                case .webhooks: WebhooksView(model: model)
                case .personas: PersonaView(model: model)
                case .knowledge: KnowledgeView(model: model)
                case .insights: InsightsView(model: model)
                }
            }
            .navigationTitle((selection ?? .overview).title)
        }
        .task { await model.refreshAll() }
        .sheet(isPresented: $model.showSettings) {
            SettingsView(model: model)
        }
    }

    @ViewBuilder
    private func row(_ section: ConsoleSection) -> some View {
        Label(section.title, systemImage: section.icon).tag(section)
    }
}

struct OverviewView: View {
    let model: ConsoleModel
    var body: some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 180), spacing: 16)], spacing: 16) {
                metric("品牌", model.overview?.brand ?? "Adventure Retail")
                metric("会话", "\(model.overview?.sessions ?? 0)")
                metric("任务", "\(model.tasks.count)")
                metric("未读通知", "\(model.notifications.filter { $0.readAt == nil }.count)")
            }
            .padding(20)
        }
    }

    private func metric(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.system(size: 28, weight: .semibold, design: .rounded))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

struct TasksView: View {
    let model: ConsoleModel
    var body: some View {
        List(model.tasks) { task in
            VStack(alignment: .leading, spacing: 4) {
                Text(task.title).font(.headline)
                Text(task.status ?? "pending").font(.caption).foregroundStyle(.secondary)
                if let next = task.nextRunAt { Text("下次：\(next)").font(.caption2).foregroundStyle(.tertiary) }
            }
            .padding(.vertical, 4)
        }
    }
}

struct NotificationsView: View {
    let model: ConsoleModel
    var body: some View {
        List(model.notifications) { n in
            HStack(alignment: .top, spacing: 10) {
                Circle()
                    .fill(color(n.level))
                    .frame(width: 8, height: 8)
                    .padding(.top, 6)
                VStack(alignment: .leading, spacing: 3) {
                    Text(n.title).font(.headline)
                    if let body = n.body { Text(body).font(.subheadline).foregroundStyle(.secondary) }
                    Text(n.readAt == nil ? "未读" : "已读").font(.caption2).foregroundStyle(.tertiary)
                }
            }
            .padding(.vertical, 3)
        }
        .toolbar { Button("全部已读") { Task { await model.markAllRead() } } }
    }

    private func color(_ level: String) -> Color {
        switch level {
        case "error": return .red
        case "warn": return .orange
        default: return .green
        }
    }
}

struct WebhooksView: View {
    let model: ConsoleModel
    @State private var url = ""
    @State private var topics = "notification.inapp"

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                TextField("https://example.com/hook", text: $url).textFieldStyle(.roundedBorder)
                TextField("topics", text: $topics).textFieldStyle(.roundedBorder).frame(width: 220)
                Button("订阅") {
                    Task {
                        _ = try? await model.api.post("/api/webhooks", body: SubscribeBody(url: url, topics: topics.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }), as: SubscribeResponse.self)
                        await model.refreshAll()
                        url = ""
                    }
                }
                .buttonStyle(.borderedProminent)
            }
            .padding(16)

            List {
                Section("订阅") {
                    ForEach(model.webhooks) { sub in
                        HStack {
                            Text(sub.url).font(.body.monospaced())
                            Spacer()
                            Text(sub.enabled ? "启用" : "停用")
                                .font(.caption).padding(.horizontal, 8).padding(.vertical, 3)
                                .background(sub.enabled ? Color.green.opacity(0.16) : Color.gray.opacity(0.2), in: Capsule())
                        }
                    }
                }
                Section("投递") {
                    ForEach(model.deliveries) { d in
                        HStack {
                            Text(d.status).font(.caption).foregroundStyle(d.status == "ok" ? .green : .red)
                            Text("\(d.topic) → \(d.url)").font(.caption)
                            Spacer()
                            Text("\(d.attempts) 次").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
    }
}

struct SubscribeBody: Codable { var url: String; var topics: [String] }
struct SubscribeResponse: Codable { var subscription: WebhookSubscription }

struct PersonaView: View {
    let model: ConsoleModel
    var body: some View {
        List {
            ForEach(model.personas?.personas ?? []) { persona in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text("\(persona.id) · \(persona.name)").font(.headline)
                        if persona.id == model.personas?.active {
                            Text("当前").font(.caption2).padding(.horizontal, 8).padding(.vertical, 2)
                                .background(Color.blue.opacity(0.18), in: Capsule())
                        }
                        Spacer()
                        Button("切换") { Task { await model.selectPersona(persona.id) } }
                            .buttonStyle(.bordered)
                    }
                    ForEach(persona.rules, id: \.self) { rule in
                        Text("• \(rule)").font(.caption).foregroundStyle(.secondary)
                    }
                }
                .padding(.vertical, 4)
            }
        }
    }
}

struct KnowledgeView: View {
    let model: ConsoleModel
    var body: some View {
        List(model.packs) { pack in
            HStack {
                VStack(alignment: .leading) {
                    Text(pack.name).font(.headline)
                    Text("v\(pack.version) · \(pack.entries) 条").font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Text(pack.integrity).font(.caption2)
            }
        }
    }
}

struct InsightsView: View {
    let model: ConsoleModel
    var body: some View {
        List(model.insights?.insights ?? []) { insight in
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(insight.severity).font(.caption2).padding(.horizontal, 8).padding(.vertical, 2)
                        .background(color(insight.severity).opacity(0.16), in: Capsule())
                    Text(insight.title).font(.headline)
                }
                Text(insight.detail).font(.caption).foregroundStyle(.secondary)
            }
            .padding(.vertical, 3)
        }
    }

    private func color(_ severity: String) -> Color {
        switch severity {
        case "critical": return .red
        case "warn": return .orange
        default: return .blue
        }
    }
}

struct SettingsView: View {
    let model: ConsoleModel
    @Environment(\.dismiss) private var dismiss
    @State private var baseURL = ""
    @State private var token = ""

    var body: some View {
        Form {
            TextField("API Base URL", text: $baseURL)
            SecureField("Bearer Token（可空）", text: $token)
            HStack {
                Spacer()
                Button("保存") {
                    model.api.update(AppConfig(baseURL: baseURL, token: token))
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(20)
        .frame(width: 460)
        .onAppear {
            baseURL = model.api.config.baseURL
            token = model.api.config.token
        }
    }
}
