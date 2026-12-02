import Foundation

actor ToolCallBridge {
  private static let budgetExhaustedMessage = "Tool budget exhausted. Answer with what you have."

  private let requestId: String
  private let maxRounds: Int
  private let emit: @Sendable (NativeEvent) -> Void
  private var callCount = 0
  private var isClosed = false
  private var pending: [String: CheckedContinuation<String, Error>] = [:]

  init(requestId: String, maxRounds: Int, emit: @escaping @Sendable (NativeEvent) -> Void) {
    self.requestId = requestId
    self.maxRounds = maxRounds
    self.emit = emit
  }

  func call(name: String, argumentsJson: String, onToolCall: @Sendable () async -> Void) async throws -> String {
    callCount += 1

    guard callCount <= maxRounds else {
      return Self.budgetExhaustedMessage
    }

    await onToolCall()

    let callId = "\(requestId):\(callCount)"

    return try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        if isClosed || Task.isCancelled {
          continuation.resume(throwing: CancellationError())
          return
        }

        pending[callId] = continuation
        emit(.toolCall(requestId: requestId, callId: callId, name: name, argumentsJson: argumentsJson))
      }
    } onCancel: {
      Task {
        await self.cancel(callId: callId)
      }
    }
  }

  func resolve(callId: String, result: String) {
    pending.removeValue(forKey: callId)?.resume(returning: result)
  }

  func cancel(callId: String) {
    pending.removeValue(forKey: callId)?.resume(throwing: CancellationError())
  }

  func cancelAll() {
    isClosed = true

    let continuations = pending.values
    pending.removeAll()

    for continuation in continuations {
      continuation.resume(throwing: CancellationError())
    }
  }
}
