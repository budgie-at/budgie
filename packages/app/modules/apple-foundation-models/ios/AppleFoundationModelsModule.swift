import ExpoModulesCore
import Foundation

public final class AppleFoundationModelsModule: Module {
  private static let eventName = "onEvent"

  private let engine = FoundationModelsEngine()

  public func definition() -> ModuleDefinition {
    Name("AppleFoundationModels")

    Events(AppleFoundationModelsModule.eventName)

    Constant("isCompiledWithFoundationModels") {
      FoundationModelsEngine.isCompiledWithFoundationModels
    }

    Function("availability") { () -> [String: Any] in
      FoundationModelsEngine.availability()
    }

    Function("supportsLocale") { (identifier: String) -> Bool in
      FoundationModelsEngine.supportsLocale(identifier)
    }

    AsyncFunction("tokenCount") { (text: String) async -> Int? in
      await FoundationModelsEngine.tokenCount(text)
    }

    AsyncFunction("start") { [weak self, engine] (record: StartRequestRecord) async in
      await engine.start(StartRequest(record)) { [weak self] event in
        self?.sendEvent(AppleFoundationModelsModule.eventName, event.payload)
      }
    }

    AsyncFunction("resolveToolCall") { [engine] (callId: String, resultText: String) async in
      await engine.resolveToolCall(callId: callId, result: resultText)
    }

    AsyncFunction("cancel") { [engine] (requestId: String) async in
      await engine.cancel(requestId: requestId)
    }

    OnDestroy { [engine] in
      Task {
        await engine.cancelAll()
      }
    }
  }
}
