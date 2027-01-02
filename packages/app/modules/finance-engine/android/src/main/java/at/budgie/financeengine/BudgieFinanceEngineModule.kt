package at.budgie.financeengine

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BudgieFinanceEngineModule : Module() {
  private external fun runTool(request: ByteArray): ByteArray?

  override fun definition() = ModuleDefinition {
    Name("BudgieFinanceEngine")

    AsyncFunction("runTool") { request: String ->
      runTool(request.toByteArray())?.decodeToString()
        ?: throw CodedException("ERR_FINANCE_ENGINE", "Finance engine failed", null)
    }
  }

  companion object {
    init {
      System.loadLibrary("budgie_finance_engine")
    }
  }
}
