package at.budgie.financeengine

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BudgieFinanceEngineModule : Module() {
  private external fun runTool(request: ByteArray): ByteArray?

  override fun definition() = ModuleDefinition {
    Name("BudgieFinanceEngine")

    AsyncFunction("runTool") { request: String ->
      library
      runTool(request.toByteArray())?.decodeToString(throwOnInvalidSequence = true)
        ?: throw CodedException("ERR_FINANCE_ENGINE", "Finance engine failed", null)
    }
  }

  companion object {
    private val library by lazy {
      System.loadLibrary("budgie_finance_engine")
    }
  }
}
