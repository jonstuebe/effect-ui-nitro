internal import CoreMotion
internal import Foundation
internal import NitroModules

/// The motion sensors, through CoreMotion. A port of expo-sensors' iOS
/// modules: `CMMotionManager` for the accelerometer, gyroscope, magnetometer
/// and device motion, `CMAltimeter` for the barometer.
final class HybridSensors: HybridSensorsSpec {
  /// Readings arrive here and listeners are added and removed here, so each
  /// channel's state stays on one queue.
  private let queue = DispatchQueue(label: "app.sensors")
  private lazy var operationQueue: OperationQueue = {
    let operations = OperationQueue()
    operations.underlyingQueue = queue
    operations.maxConcurrentOperationCount = 1
    return operations
  }()

  /// Apple recommends one manager per app. The magnetometer has its own
  /// because it reads the calibrated field from a second device-motion feed,
  /// which can't share the device motion channel's interval.
  private let motion = CMMotionManager()
  private let magnetometerMotion = CMMotionManager()
  private let altimeter = CMAltimeter()

  private lazy var accelerometer: SensorChannel<AxisReading> = SensorChannel(
    start: { [unowned self] interval, isRunning in
      motion.accelerometerUpdateInterval = interval
      guard !isRunning else { return }
      motion.startAccelerometerUpdates(to: operationQueue) { [weak self] data, error in
        guard let self else { return }
        if let error { return accelerometer.fail(error.localizedDescription) }
        if let data { accelerometer.send(data.toReading(), timestamp: data.timestamp) }
      }
    },
    stop: { [unowned self] in motion.stopAccelerometerUpdates() }
  )

  private lazy var gyroscope: SensorChannel<AxisReading> = SensorChannel(
    start: { [unowned self] interval, isRunning in
      motion.gyroUpdateInterval = interval
      guard !isRunning else { return }
      motion.startGyroUpdates(to: operationQueue) { [weak self] data, error in
        guard let self else { return }
        if let error { return gyroscope.fail(error.localizedDescription) }
        if let data { gyroscope.send(data.toReading(), timestamp: data.timestamp) }
      }
    },
    stop: { [unowned self] in motion.stopGyroUpdates() }
  )

  private lazy var magnetometer: SensorChannel<AxisReading> = SensorChannel(
    start: { [unowned self] interval, isRunning in
      magnetometerMotion.deviceMotionUpdateInterval = interval
      guard !isRunning else { return }
      magnetometerMotion.startDeviceMotionUpdates(using: .preferred, to: operationQueue) { [weak self] data, error in
        guard let self else { return }
        if let error { return magnetometer.fail(error.localizedDescription) }
        guard let data else { return }
        let field = data.magneticField.field
        magnetometer.send(AxisReading(x: field.x, y: field.y, z: field.z, timestamp: data.timestamp), timestamp: data.timestamp)
      }
    },
    stop: { [unowned self] in magnetometerMotion.stopDeviceMotionUpdates() }
  )

  private lazy var deviceMotion: SensorChannel<DeviceMotionReading> = SensorChannel(
    start: { [unowned self] interval, isRunning in
      motion.deviceMotionUpdateInterval = interval
      guard !isRunning else { return }
      motion.startDeviceMotionUpdates(using: .preferred, to: operationQueue) { [weak self] data, error in
        guard let self else { return }
        if let error { return deviceMotion.fail(error.localizedDescription) }
        if let data { deviceMotion.send(data.toReading(), timestamp: data.timestamp) }
      }
    },
    stop: { [unowned self] in motion.stopDeviceMotionUpdates() }
  )

  /// CMAltimeter has no interval: it reports about once a second, and the
  /// channel thins that further for longer intervals.
  private lazy var barometer: SensorChannel<BarometerReading> = SensorChannel(
    start: { [unowned self] _, isRunning in
      guard !isRunning else { return }
      altimeter.startRelativeAltitudeUpdates(to: operationQueue) { [weak self] data, error in
        guard let self else { return }
        if let error { return barometer.fail(Self.altimeterMessage(error)) }
        if let data { barometer.send(data.toReading(), timestamp: data.timestamp) }
      }
    },
    stop: { [unowned self] in altimeter.stopRelativeAltitudeUpdates() }
  )

  deinit {
    // The channels capture `self` unowned, so stop the feeds directly.
    motion.stopAccelerometerUpdates()
    motion.stopGyroUpdates()
    motion.stopDeviceMotionUpdates()
    magnetometerMotion.stopDeviceMotionUpdates()
    altimeter.stopRelativeAltitudeUpdates()
  }

  func isAvailable(sensor: SensorType) throws -> Bool {
    switch sensor {
    case .accelerometer: return motion.isAccelerometerAvailable
    case .gyroscope: return motion.isGyroAvailable
    case .magnetometer: return motion.isMagnetometerAvailable && motion.isDeviceMotionAvailable
    case .barometer: return CMAltimeter.isRelativeAltitudeAvailable()
    case .deviceMotion: return motion.isDeviceMotionAvailable
    }
  }

  func getPermissions() throws -> any Promise<MotionPermission> {
    Promise___Sensors__MotionPermission.resolved(with: MotionAuthorization.current)
  }

  func requestPermissions() throws -> any Promise<MotionPermission> {
    let promise = Promise___Sensors__MotionPermission.pending()
    MotionAuthorization.request { promise.resolve(result: $0) }
    return promise
  }

  func addAccelerometerListener(
    intervalMs: Double,
    onReading: any Callback<AxisReading, Void>,
    onError: any Callback<String, Void>
  ) throws -> ListenerSubscription {
    try add(.accelerometer, to: accelerometer, intervalMs: intervalMs, onReading: onReading, onError: onError)
  }

  func addGyroscopeListener(
    intervalMs: Double,
    onReading: any Callback<AxisReading, Void>,
    onError: any Callback<String, Void>
  ) throws -> ListenerSubscription {
    try add(.gyroscope, to: gyroscope, intervalMs: intervalMs, onReading: onReading, onError: onError)
  }

  func addMagnetometerListener(
    intervalMs: Double,
    onReading: any Callback<AxisReading, Void>,
    onError: any Callback<String, Void>
  ) throws -> ListenerSubscription {
    try add(.magnetometer, to: magnetometer, intervalMs: intervalMs, onReading: onReading, onError: onError)
  }

  func addBarometerListener(
    intervalMs: Double,
    onReading: any Callback<BarometerReading, Void>,
    onError: any Callback<String, Void>
  ) throws -> ListenerSubscription {
    // Without the key iOS terminates the app on the altimeter's first use.
    guard MotionAuthorization.hasUsageDescription else {
      throw RuntimeError("The barometer needs NSMotionUsageDescription in the app's Info.plist.")
    }
    if CMAltimeter.authorizationStatus() == .denied || CMAltimeter.authorizationStatus() == .restricted {
      throw RuntimeError("Motion & Fitness access is denied. Turn it on in Settings to read the barometer.")
    }
    if CMAltimeter.authorizationStatus() == .notDetermined, #available(iOS 17.4, *) {
      // iOS 17.4 and later don't prompt from the altimeter alone; recording the
      // accelerometer briefly does (the workaround expo-sensors uses).
      CMSensorRecorder().recordAccelerometer(forDuration: 0.1)
    }
    return try add(.barometer, to: barometer, intervalMs: intervalMs, onReading: onReading, onError: onError)
  }

  func addDeviceMotionListener(
    intervalMs: Double,
    onReading: any Callback<DeviceMotionReading, Void>,
    onError: any Callback<String, Void>
  ) throws -> ListenerSubscription {
    try add(.deviceMotion, to: deviceMotion, intervalMs: intervalMs, onReading: onReading, onError: onError)
  }

  private func add<Reading>(
    _ sensor: SensorType,
    to channel: SensorChannel<Reading>,
    intervalMs: Double,
    onReading: any Callback<Reading, Void>,
    onError: any Callback<String, Void>
  ) throws -> ListenerSubscription {
    guard try isAvailable(sensor: sensor) else {
      throw RuntimeError("This device has no \(sensor.displayName).")
    }
    guard intervalMs.isFinite else { throw RuntimeError("The update interval must be a number of milliseconds.") }
    let interval = max(intervalMs, 10) / 1000
    let id = UUID()
    queue.async { [weak self] in
      // The channel's feed calls back into this object, so don't start it once it's gone.
      guard self != nil else { return }
      channel.add(
        id: id,
        interval: interval,
        onReading: { onReading.callAndForget($0) },
        onError: { onError.callAndForget($0) }
      )
    }
    return ListenerSubscription(remove: .native { [weak self] in
      self?.queue.async { channel.remove(id: id) }
    })
  }

  private static func altimeterMessage(_ error: any Error) -> String {
    let code = (error as NSError).code
    if (error as NSError).domain == CMErrorDomain,
       code == Int(CMErrorMotionActivityNotAuthorized.rawValue) || code == Int(CMErrorNotAuthorized.rawValue) {
      return "Motion & Fitness access is denied. Turn it on in Settings to read the barometer."
    }
    return error.localizedDescription
  }
}
