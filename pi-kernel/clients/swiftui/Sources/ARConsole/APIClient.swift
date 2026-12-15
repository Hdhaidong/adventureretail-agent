import Foundation

enum APIError: LocalizedError {
    case http(Int, String)
    case invalidURL

    var errorDescription: String? {
        switch self {
        case let .http(code, body): return "HTTP \(code) \(body)"
        case .invalidURL: return "非法 API 地址"
        }
    }
}

final class APIClient {
    private(set) var config: AppConfig
    private let session = URLSession(configuration: .ephemeral)

    init(config: AppConfig = ConfigStore.load()) {
        self.config = config
    }

    func update(_ config: AppConfig) {
        self.config = config
        ConfigStore.save(config)
    }

    private func request(_ path: String, method: String = "GET", body: Data? = nil) throws -> URLRequest {
        guard let base = URL(string: config.baseURL), let url = URL(string: path, relativeTo: base) else {
            throw APIError.invalidURL
        }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.timeoutInterval = 20
        if !config.token.isEmpty {
            req.setValue("Bearer \(config.token)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            req.httpBody = body
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return req
    }

    private func send<T: Decodable>(_ req: URLRequest, as type: T.Type) async throws -> T {
        let (data, response) = try await session.data(for: req)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else {
            throw APIError.http(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    func get<T: Decodable>(_ path: String, as type: T.Type) async throws -> T {
        try await send(try request(path), as: type)
    }

    func post<T: Decodable, B: Encodable>(_ path: String, body: B, as type: T.Type) async throws -> T {
        let data = try JSONEncoder().encode(body)
        return try await send(try request(path, method: "POST", body: data), as: type)
    }

    func put<T: Decodable, B: Encodable>(_ path: String, body: B, as type: T.Type) async throws -> T {
        let data = try JSONEncoder().encode(body)
        return try await send(try request(path, method: "PUT", body: data), as: type)
    }

    func delete(_ path: String) async throws {
        let (_, response) = try await session.data(for: try request(path, method: "DELETE"))
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else { throw APIError.http(code, "") }
    }
}
