import BackgroundTasks
import ExpoModulesCore
import UIKit

public final class BackgroundSyncModule: Module {
  private static let totalProgressUnits: Int64 = 5_000
  private static let indeterminateMaxUnits: Int64 = 4_750
  private static let minHeartbeatAdvanceSeconds: TimeInterval = 8.0

  private var identifier: String?
  private var task: BGTask?
  private var graceTaskIdentifier: UIBackgroundTaskIdentifier = .invalid
  private var isDismissed = false
  private var title = ""
  private var subtitle = ""
  private var targetProgressUnits: Int64 = 0
  private var reportedProgressUnits: Int64 = 0
  private var lastProgressUpdateAt: Date = .distantPast

  public func definition() -> ModuleDefinition {
    Name("BackgroundSync")

    Events("onExpire")

    AsyncFunction("update") { (title: String, subtitle: String, completed: Int, total: Int, forceRestart: Bool) -> Bool in
      self.title = title
      self.subtitle = subtitle
      self.targetProgressUnits = self.computeTargetProgressUnits(completed: completed, total: total)

      self.applyProgress(advanceIfUnchanged: true)

      if forceRestart && UIApplication.shared.applicationState == .active {
        self.isDismissed = false
      }

      if self.identifier == nil && !self.isDismissed && UIApplication.shared.applicationState == .active {
        _ = self.submit(title: title, subtitle: subtitle)
        if self.task == nil {
          self.beginGraceTask()
        }
      }

      return self.hasActiveSession
    }.runOnQueue(.main)

    AsyncFunction("stop") {
      if let identifier = self.identifier, self.task == nil {
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier)
      }
      if #available(iOS 26.0, *), let task = self.task as? BGContinuedProcessingTask {
        task.progress.totalUnitCount = Self.totalProgressUnits
        task.progress.completedUnitCount = Self.totalProgressUnits
      }
      self.task?.setTaskCompleted(success: true)
      self.task = nil
      self.identifier = nil
      self.isDismissed = false
      self.targetProgressUnits = 0
      self.reportedProgressUnits = 0
      self.lastProgressUpdateAt = .distantPast
      self.endGraceTask()
    }.runOnQueue(.main)

    AsyncFunction("acquireTimerKeepAlive") {}

    AsyncFunction("releaseTimerKeepAlive") {}
  }

  private var hasActiveSession: Bool {
    return identifier != nil || graceTaskIdentifier != .invalid
  }

  private func computeTargetProgressUnits(completed: Int, total: Int) -> Int64 {
    if total > 0 {
      let clampedCompleted = min(max(completed, 0), max(total - 1, 0))
      return Int64(clampedCompleted) * Self.totalProgressUnits / Int64(total)
    }

    let clampedCompleted = Double(max(completed, 0))
    return Int64((clampedCompleted / (clampedCompleted + 10.0)) * Double(Self.indeterminateMaxUnits))
  }

  private func submit(title: String, subtitle: String) -> Bool {
    guard #available(iOS 26.0, *), let bundleIdentifier = Bundle.main.bundleIdentifier else {
      return false
    }

    let identifier = "\(bundleIdentifier).sync.\(UUID().uuidString)"
    let isRegistered = BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: .main) { [weak self] task in
      guard let self, self.identifier == identifier else {
        task.setTaskCompleted(success: false)
        return
      }

      self.endGraceTask()
      self.task = task
      self.reportedProgressUnits = 0
      self.lastProgressUpdateAt = .distantPast
      task.expirationHandler = { [weak self, weak task] in
        DispatchQueue.main.async {
          guard let self, let task, self.task === task else {
            return
          }

          task.setTaskCompleted(success: false)
          self.task = nil
          self.identifier = nil
          self.reportedProgressUnits = 0
          self.lastProgressUpdateAt = .distantPast
          self.isDismissed = true
          self.sendEvent("onExpire")
        }
      }
      self.applyProgress(advanceIfUnchanged: true)
    }

    guard isRegistered else {
      return false
    }

    let request = BGContinuedProcessingTaskRequest(identifier: identifier, title: title, subtitle: subtitle)
    request.strategy = .queue

    self.identifier = identifier
    do {
      try BGTaskScheduler.shared.submit(request)
      return true
    } catch {
      self.identifier = nil
      return false
    }
  }

  private func applyProgress(advanceIfUnchanged: Bool) {
    guard #available(iOS 26.0, *), let task = task as? BGContinuedProcessingTask else {
      return
    }

    if task.progress.totalUnitCount != Self.totalProgressUnits {
      task.progress.totalUnitCount = Self.totalProgressUnits
    }

    let now = Date()
    let floorUnits = max(targetProgressUnits, 1)
    let candidateUnits: Int64
    if floorUnits > reportedProgressUnits {
      candidateUnits = floorUnits
    } else if advanceIfUnchanged && now.timeIntervalSince(lastProgressUpdateAt) >= Self.minHeartbeatAdvanceSeconds {
      candidateUnits = reportedProgressUnits + 1
    } else {
      candidateUnits = reportedProgressUnits
    }

    let nextUnits = min(candidateUnits, Self.totalProgressUnits - 1)
    if nextUnits > reportedProgressUnits {
      reportedProgressUnits = nextUnits
      lastProgressUpdateAt = now
      task.progress.completedUnitCount = nextUnits
    }

    task.updateTitle(title, subtitle: subtitle)
  }

  private func beginGraceTask() {
    if graceTaskIdentifier != .invalid {
      return
    }

    graceTaskIdentifier = UIApplication.shared.beginBackgroundTask(withName: "BackgroundSync") { [weak self] in
      guard let self, self.graceTaskIdentifier != .invalid else {
        return
      }

      if let identifier = self.identifier, self.task == nil {
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier)
        self.identifier = nil
      }
      self.endGraceTask()
      self.isDismissed = true
      DispatchQueue.main.async {
        self.sendEvent("onExpire")
      }
    }
  }

  private func endGraceTask() {
    if graceTaskIdentifier == .invalid {
      return
    }

    UIApplication.shared.endBackgroundTask(graceTaskIdentifier)
    graceTaskIdentifier = .invalid
  }
}
