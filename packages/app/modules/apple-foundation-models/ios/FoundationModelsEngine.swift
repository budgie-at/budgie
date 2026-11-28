import Foundation

#if canImport(FoundationModels)
import FoundationModels

final class FoundationModelsEngine: Sendable {
  static let isCompiledWithFoundationModels = true

  private let coordinator = RequestCoordinator()

  static func availability() -> [String: Any] {
    guard #available(iOS 26.0, *) else {
      return unavailable("OS_TOO_OLD")
    }

    let model = SystemLanguageModel.default

    switch model.availability {
    case .available:
      return ["status": "AVAILABLE", "contextSize": model.contextSize]
    case let .unavailable(reason):
      switch reason {
      case .deviceNotEligible:
        return unavailable("DEVICE_NOT_ELIGIBLE")
      case .appleIntelligenceNotEnabled:
        return unavailable("APPLE_INTELLIGENCE_DISABLED")
      case .modelNotReady:
        return unavailable("MODEL_NOT_READY")
      @unknown default:
        return unavailable("UNKNOWN")
      }
    }
  }

  static func supportsLocale(_ identifier: String) -> Bool {
    guard #available(iOS 26.0, *) else {
      return false
    }

    return SystemLanguageModel.default.supportsLocale(Locale(identifier: identifier))
  }

  static func tokenCount(_ text: String) async -> Int? {
    guard #available(iOS 26.4, *) else {
      return nil
    }

    return try? await SystemLanguageModel.default.tokenCount(for: Instructions(text))
  }

  func start(_ request: StartRequest, emit: @escaping @Sendable (NativeEvent) -> Void) async {
    await coordinator.start(request, emit: emit)
  }

  func resolveToolCall(callId: String, result: String) async {
    await coordinator.resolve(callId: callId, result: result)
  }

  func cancel(requestId: String) async {
    await coordinator.cancel(requestId: requestId)
  }

  func cancelAll() async {
    await coordinator.cancelAll()
  }

  private static func unavailable(_ reason: String) -> [String: Any] {
    ["status": "UNAVAILABLE", "reason": reason]
  }
}
#else
final class FoundationModelsEngine: Sendable {
  static let isCompiledWithFoundationModels = false

  static func availability() -> [String: Any] {
    ["status": "UNAVAILABLE", "reason": "PLATFORM"]
  }

  static func supportsLocale(_ identifier: String) -> Bool {
    false
  }

  static func tokenCount(_ text: String) async -> Int? {
    nil
  }

  func start(_ request: StartRequest, emit: @escaping @Sendable (NativeEvent) -> Void) async {
    emit(.error(requestId: request.requestId, code: .modelUnavailable, detail: "sdkMissing"))
  }

  func resolveToolCall(callId: String, result: String) async {}

  func cancel(requestId: String) async {}

  func cancelAll() async {}
}
#endif
