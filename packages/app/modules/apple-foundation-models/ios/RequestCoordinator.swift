#if canImport(FoundationModels)
import Foundation

actor RequestCoordinator {
  private struct ActiveRequest {
    let requestId: String
    let task: Task<Void, Never>
    let bridge: ToolCallBridge
  }

  private var active: ActiveRequest?
  private var cancelledBeforeStart: Set<String> = []

  func start(_ request: StartRequest, emit: @escaping @Sendable (NativeEvent) -> Void) {
    if cancelledBeforeStart.remove(request.requestId) != nil {
      emit(.error(requestId: request.requestId, code: .cancelled, detail: "cancelled"))
      return
    }

    guard active == nil else {
      emit(.error(requestId: request.requestId, code: .rateLimited, detail: "concurrentRequests"))
      return
    }

    cancelledBeforeStart.removeAll()

    let bridge = ToolCallBridge(requestId: request.requestId, maxRounds: request.maxToolRounds, emit: emit)
    let task = Task { [weak self] in
      if #available(iOS 26.0, *) {
        await FoundationModelsRunner.run(request, bridge: bridge, emit: emit)
      } else {
        emit(.error(requestId: request.requestId, code: .modelUnavailable, detail: "osTooOld"))
      }

      await self?.finish(request.requestId)
    }

    active = ActiveRequest(requestId: request.requestId, task: task, bridge: bridge)
  }

  func resolve(callId: String, result: String) async {
    await active?.bridge.resolve(callId: callId, result: result)
  }

  func cancel(requestId: String) async {
    guard let current = active, current.requestId == requestId else {
      cancelledBeforeStart.insert(requestId)
      return
    }

    current.task.cancel()
    await current.bridge.cancelAll()
    await current.task.value
  }

  func cancelAll() async {
    guard let current = active else {
      return
    }

    await cancel(requestId: current.requestId)
  }

  private func finish(_ requestId: String) {
    if active?.requestId == requestId {
      active = nil
    }
  }
}
#endif
