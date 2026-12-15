import Foundation

/// 控制台 SSE（/events）最小客户端：逐行解析 `data:`，转发为 AsyncStream。
final class SSEClient {
    private var task: URLSessionDataTask?
    private let session = URLSession(configuration: .default)

    func connect(baseURL: String, token: String, onEvent: @escaping (String) -> Void) {
        guard let url = URL(string: "/events", relativeTo: URL(string: baseURL)) else { return }
        var req = URLRequest(url: url)
        req.timeoutInterval = 3600
        if !token.isEmpty {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        task = session.dataTask(with: req) { data, _, _ in
            guard let data, let text = String(data: data, encoding: .utf8) else { return }
            for line in text.split(separator: "\n") {
                if line.hasPrefix("data:") {
                    onEvent(String(line.dropFirst(5)).trimmingCharacters(in: .whitespaces))
                }
            }
        }
        task?.resume()
    }

    func close() {
        task?.cancel()
        task = nil
    }

    deinit { close() }
}
