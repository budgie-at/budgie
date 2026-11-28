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

  private static func caseName(of error: Error) -> String {
    let typeName = String(describing: type(of: error))
    let mirror = Mirror(reflecting: error)

    if mirror.displayStyle == .enum, let label = mirror.children.first?.label {
      return label
    }

    if error is CustomStringConvertible || error is CustomDebugStringConvertible {
      return typeName
    }

    let name = String(describing: error).prefix { $0 != "(" && !$0.isWhitespace }

    return name.isEmpty ? typeName : String(name)
  }
}
#endif
