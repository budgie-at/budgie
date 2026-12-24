import Foundation

enum NativeErrorCode: String, Sendable {
  case contextExceeded = "CONTEXT_EXCEEDED"
  case guardrail = "GUARDRAIL"
  case refusal = "REFUSAL"
  case rateLimited = "RATE_LIMITED"
  case unsupportedLocale = "UNSUPPORTED_LOCALE"
  case unsupportedSchema = "UNSUPPORTED_SCHEMA"
  case modelUnavailable = "MODEL_UNAVAILABLE"
  case cancelled = "CANCELLED"
  case unknown = "UNKNOWN"
}

enum NativeEvent: Sendable {
  case delta(requestId: String, text: String)
  case replace(requestId: String, text: String)
  case toolCall(requestId: String, callId: String, name: String, argumentsJson: String)
  case done(requestId: String, text: String)
  case error(requestId: String, code: NativeErrorCode, detail: String)

  var payload: [String: Any] {
    switch self {
    case let .delta(requestId, text):
      return ["requestId": requestId, "type": "DELTA", "text": text]
    case let .replace(requestId, text):
      return ["requestId": requestId, "type": "REPLACE", "text": text]
    case let .toolCall(requestId, callId, name, argumentsJson):
      return ["requestId": requestId, "type": "TOOL_CALL", "callId": callId, "name": name, "argumentsJson": argumentsJson]
    case let .done(requestId, text):
      return ["requestId": requestId, "type": "DONE", "text": text]
    case let .error(requestId, code, detail):
      return ["requestId": requestId, "type": "ERROR", "code": code.rawValue, "detail": detail]
    }
  }
}
