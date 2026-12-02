#if canImport(FoundationModels)
import FoundationModels
import Foundation

@available(iOS 26.0, *)
enum ErrorClassifier {
  private static let nameRules: [(fragment: String, code: NativeErrorCode)] = [
    ("contextsize", .contextExceeded),
    ("exceededcontext", .contextExceeded),
    ("guardrail", .guardrail),
    ("refusal", .refusal),
    ("ratelimited", .rateLimited),
    ("concurrent", .rateLimited),
    ("unsupportedlanguage", .unsupportedLocale),
    ("assetsunavailable", .modelUnavailable)
  ]

  static func classify(_ error: Error) -> (code: NativeErrorCode, detail: String) {
    if let generationError = error as? LanguageModelSession.GenerationError {
      switch generationError {
      case .exceededContextWindowSize:
        return (.contextExceeded, "exceededContextWindowSize")
      case .guardrailViolation:
        return (.guardrail, "guardrailViolation")
      case .refusal:
        return (.refusal, "refusal")
      case .rateLimited:
        return (.rateLimited, "rateLimited")
      case .concurrentRequests:
        return (.rateLimited, "concurrentRequests")
      case .unsupportedLanguageOrLocale:
        return (.unsupportedLocale, "unsupportedLanguageOrLocale")
      case .assetsUnavailable:
        return (.modelUnavailable, "assetsUnavailable")
      case .decodingFailure:
        return (.unknown, "decodingFailure")
      case .unsupportedGuide:
        return (.unsupportedSchema, "unsupportedGuide")
      default:
        break
      }
    }

    let name = caseName(of: error)
    let lowered = name.lowercased()

    for rule in nameRules where lowered.contains(rule.fragment) {
      return (rule.code, name)
    }

    return (.unknown, name)
  }

  static func caseName(of error: Error) -> String {
    let errorType = type(of: error)
    let typeName = String(describing: errorType)
    let mirror = Mirror(reflecting: error)

    guard mirror.displayStyle == .enum else {
      return typeName
    }

    if let label = mirror.children.first?.label {
      return isIdentifier(label) ? label : typeName
    }

    guard !hasCustomDescription(errorType) else {
      return typeName
    }

    let name = String(describing: error)

    return isIdentifier(name) ? name : typeName
  }

  private static func hasCustomDescription(_ errorType: Any.Type) -> Bool {
    errorType is CustomStringConvertible.Type
      || errorType is CustomDebugStringConvertible.Type
      || errorType is TextOutputStreamable.Type
  }

  private static func isIdentifier(_ text: String) -> Bool {
    guard let first = text.first, first.isASCII, first.isLetter || first == "_" else {
      return false
    }

    return text.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_") }
  }
}
#endif
