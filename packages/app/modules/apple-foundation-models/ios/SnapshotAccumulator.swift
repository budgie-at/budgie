import Foundation

actor SnapshotAccumulator {
  private var last = ""

  var current: String {
    last
  }

  func reset() {
    last = ""
  }

  func next(_ text: String, requestId: String) -> NativeEvent? {
    guard text != last else {
      return nil
    }

    let event: NativeEvent

    if text.utf8.starts(with: last.utf8) {
      event = .delta(requestId: requestId, text: String(decoding: text.utf8.dropFirst(last.utf8.count), as: UTF8.self))
    } else {
      event = .replace(requestId: requestId, text: text)
    }

    last = text

    return event
  }
}
