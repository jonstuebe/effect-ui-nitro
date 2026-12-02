internal import CoreLocation
internal import Foundation
internal import NitroModules

/// One `getCurrentPosition`: its own manager's `requestLocation`, which
/// reports one fix or one error, raced against the timeout. Lives on the
/// main thread, where the manager calls its delegate.
final class PositionRequest: NSObject, CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private let promise = Promise___Location__LocationObject.pending()
  private var timeout: DispatchWorkItem?
  private var onFinish: (() -> Void)?

  var result: any Promise<LocationObject> { promise }

  init(accuracy: LocationAccuracy, timeoutMs: Double?, onFinish: @escaping () -> Void) {
    self.onFinish = onFinish
    super.init()
    manager.desiredAccuracy = accuracy.desiredAccuracy
    manager.delegate = self
    if let timeoutMs {
      let item = DispatchWorkItem { [weak self] in
        self?.finish(.failure(LocationFailure.timeout.error("No fix arrived within \(Int(timeoutMs)) ms.")))
      }
      timeout = item
      DispatchQueue.main.asyncAfter(deadline: .now() + timeoutMs / 1000, execute: item)
    }
    manager.requestLocation()
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let location = locations.last else { return }
    finish(.success(location.toLocationObject()))
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {
    finish(.failure(LocationFailure.from(error)))
  }

  private func finish(_ result: Result<LocationObject, RuntimeError>) {
    guard let onFinish else { return }
    self.onFinish = nil
    timeout?.cancel()
    manager.stopUpdatingLocation()
    manager.delegate = nil
    switch result {
    case .success(let location): promise.resolve(result: location)
    case .failure(let error): promise.reject(error: error)
    }
    onFinish()
  }
}
