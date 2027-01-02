import ExpoModulesCore
import Foundation

public final class BudgieFinanceEngineModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BudgieFinanceEngine")

    AsyncFunction("runTool") { (request: String) throws -> String in
      guard let result = BudgieRunFinanceTool(request) else {
        throw NSError(domain: "BudgieFinanceEngine", code: 1)
      }
      return result
    }.runOnQueue(DispatchQueue(label: "at.budgie.finance-engine", qos: .utility))
  }
}
