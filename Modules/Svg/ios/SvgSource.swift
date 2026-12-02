internal import Foundation
internal import SwiftDraw

/// Parses markup and reads URIs into SwiftDraw documents.
enum SvgSource {
  enum Failure: Error {
    case invalidSvg(String)
    case loadFailed(String, status: Int?)

    var error: SvgError {
      switch self {
      case .invalidSvg(let message): SvgError(kind: .invalidsvg, message: message, status: nil)
      case .loadFailed(let message, let status): SvgError(kind: .loadfailed, message: message, status: status.map(Double.init))
      }
    }
  }

  static func parse(_ data: Data) -> Result<SVG, Failure> {
    // SwiftDraw returns nil for anything it can't parse, without a reason.
    guard let svg = SVG(data: data) else {
      return .failure(.invalidSvg("The data isn't an SVG document SwiftDraw can parse."))
    }
    return .success(svg)
  }

  /// Reads and parses `uri` off the main thread; `completion` runs on the main thread.
  static func load(_ uri: String, completion: @escaping (Result<SVG, Failure>) -> Void) -> URLSessionDataTask? {
    let finish = { (result: Result<SVG, Failure>) in DispatchQueue.main.async { completion(result) } }
    guard let url = URL(string: uri), let scheme = url.scheme?.lowercased() else {
      finish(.failure(.loadFailed("\"\(uri)\" isn't a URL.", status: nil)))
      return nil
    }
    if scheme == "file" {
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          finish(parse(try Data(contentsOf: url)))
        } catch {
          finish(.failure(.loadFailed(error.localizedDescription, status: nil)))
        }
      }
      return nil
    }
    guard scheme == "http" || scheme == "https" else {
      finish(.failure(.loadFailed("Unsupported URI scheme \"\(scheme)\"; use https:// or file://.", status: nil)))
      return nil
    }
    let task = URLSession.shared.dataTask(with: url) { data, response, error in
      if let error = error as? URLError, error.code == .cancelled { return }
      if let error {
        return finish(.failure(.loadFailed(error.localizedDescription, status: nil)))
      }
      if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
        return finish(.failure(.loadFailed("HTTP \(http.statusCode)", status: http.statusCode)))
      }
      finish(parse(data ?? Data()))
    }
    task.resume()
    return task
  }
}
