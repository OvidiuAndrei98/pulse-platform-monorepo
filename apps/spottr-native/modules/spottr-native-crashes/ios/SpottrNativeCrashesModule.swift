import CryptoKit
import ExpoModulesCore
import Foundation
import MetricKit

public final class SpottrNativeCrashesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SpottrNativeCrashes")
    AsyncFunction("getEnabled") { (scope: String) -> Bool in try CrashInbox.shared.getEnabled(scope) }
    AsyncFunction("setEnabled") { (enabled: Bool) in try CrashInbox.shared.setEnabled(enabled) }
    AsyncFunction("readPending") { () -> String in try CrashInbox.shared.readPending() }
    AsyncFunction("acknowledge") { (id: String) in try CrashInbox.shared.acknowledge(id) }
  }
}

private struct CrashFrame: Codable {
  let imageUuid: String
  let offset: Int64
}

private struct CrashSummary: Codable {
  let signal: Int
  let exceptionType: Int
  let frames: [CrashFrame]
}

private struct CrashReport: Codable {
  let id: String
  let occurredAt: Date
  let appVersion: String
  let buildVersion: String
  let osVersion: String
  let nativeCrash: CrashSummary
}

private struct StoredCrash: Codable {
  let key: String
  let report: CrashReport
  var delivered = false
}

private struct InboxState: Codable {
  var consentSince: Date?
  var crashes: [StoredCrash] = []
}

// MXMetricManager supports the app's entire iOS deployment range. Keep all
// subscription/consent/file changes serialized, including MetricKit callbacks.
private final class CrashInbox: NSObject, MXMetricManagerSubscriber {
  static let shared = CrashInbox()
  private let queue = DispatchQueue(label: "ro.spottr.native-crash-inbox")
  private var subscribed = false
  private var state: InboxState?
  private var apiScope: String?
  private let retention: TimeInterval = 7 * 24 * 60 * 60

  func getEnabled(_ scope: String) throws -> Bool {
    try queue.sync {
      guard scope.range(of: #"^[a-f0-9]{64}$"#, options: .regularExpression) != nil else { return false }
      if apiScope != scope {
        updateSubscription(false)
        apiScope = scope
        state = nil
      }
      let enabled = try load().consentSince != nil
      updateSubscription(enabled)
      return enabled
    }
  }

  func setEnabled(_ enabled: Bool) throws {
    try queue.sync {
      if enabled {
        var value = try load()
        if value.consentSince == nil { value = InboxState(consentSince: Date()) }
        try save(value)
        updateSubscription(true)
      } else {
        let empty = InboxState()
        state = empty
        updateSubscription(false)
        do { try FileManager.default.removeItem(at: fileURL()) }
        catch let error as CocoaError where error.code == .fileNoSuchFile || error.code == .fileReadNoSuchFile { }
      }
    }
  }

  func readPending() throws -> String {
    try queue.sync {
      var value = try load()
      guard value.consentSince != nil else { return "[]" }
      let cutoff = Date().addingTimeInterval(-retention)
      if value.crashes.contains(where: { $0.report.occurredAt < cutoff }) {
        value.crashes.removeAll { $0.report.occurredAt < cutoff }
        try save(value)
      }
      let encoder = JSONEncoder()
      encoder.dateEncodingStrategy = .iso8601
      let reports = value.crashes.lazy.filter { !$0.delivered }.prefix(10).map(\.report)
      return String(decoding: try encoder.encode(Array(reports)), as: UTF8.self)
    }
  }

  func acknowledge(_ id: String) throws {
    try queue.sync {
      var value = try load()
      guard let index = value.crashes.firstIndex(where: { $0.report.id == id }), !value.crashes[index].delivered else { return }
      value.crashes[index].delivered = true
      try save(value)
    }
  }

  func didReceive(_ payloads: [MXDiagnosticPayload]) {
    queue.async { [weak self] in
      guard let self, var value = try? self.load(), let since = value.consentSince else { return }
      let now = Date()
      let cutoff = now.addingTimeInterval(-self.retention)
      value.crashes.removeAll { $0.report.occurredAt < cutoff }
      var keys = Set(value.crashes.map(\.key))
      for payload in payloads.suffix(12) {
        // MetricKit gives a reporting window, not a guaranteed event instant.
        // Skip any window that could contain a crash from before consent.
        let end = payload.timeStampEnd
        guard payload.timeStampBegin >= since, end >= payload.timeStampBegin, end >= cutoff,
              end <= now.addingTimeInterval(300) else { continue }
        for (index, crash) in (payload.crashDiagnostics ?? []).prefix(12).enumerated() {
          let os = crash.metaData.osVersion.range(of: #"\b[0-9]+\.[0-9]+(\.[0-9]+)?\b"#, options: .regularExpression)
            .map { String(crash.metaData.osVersion[$0]) } ?? "unknown"
          let summary = CrashSummary(signal: Self.number(crash.signal, maximum: 127),
            exceptionType: Self.number(crash.exceptionType, maximum: 255),
            frames: Self.frames(crash.callStackTree.jsonRepresentation()))
          let report = CrashReport(id: UUID().uuidString.lowercased(), occurredAt: end,
            appVersion: Self.version(crash.applicationVersion),
            buildVersion: Self.version(crash.metaData.applicationBuildVersion), osVersion: Self.version(os), nativeCrash: summary)
          // Local-only dedup key, never a device ID or a transmitted value.
          let encoder = JSONEncoder()
          encoder.outputFormatting = .sortedKeys
          guard let body = try? encoder.encode(summary) else { continue }
          let prefix = "\(payload.timeStampBegin.timeIntervalSince1970)|\(end.timeIntervalSince1970)|\(index)|\(report.buildVersion)|"
          let key = SHA256.hash(data: Data(prefix.utf8) + body).map { String(format: "%02x", $0) }.joined()
          if keys.insert(key).inserted { value.crashes.append(StoredCrash(key: key, report: report)) }
        }
      }
      value.crashes = Array(value.crashes.suffix(40))
      try? self.save(value)
    }
  }

  private func updateSubscription(_ enabled: Bool) {
    guard enabled != subscribed else { return }
    subscribed = enabled
    if enabled { MXMetricManager.shared.add(self) } else { MXMetricManager.shared.remove(self) }
  }

  private func fileURL() throws -> URL {
    guard let apiScope else { throw CocoaError(.fileNoSuchFile) }
    return try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent("SpottrCrashInbox", isDirectory: true).appendingPathComponent("\(apiScope).json")
  }

  private func load() throws -> InboxState {
    if let state { return state }
    let url = try fileURL()
    let data: Data
    do { data = try Data(contentsOf: url) }
    catch let error as CocoaError where error.code == .fileReadNoSuchFile { return InboxState() }
    guard data.count <= 131_072 else { return InboxState() }
    let value = (try? JSONDecoder().decode(InboxState.self, from: data)) ?? InboxState()
    state = value
    return value
  }

  private func save(_ value: InboxState) throws {
    let url = try fileURL()
    var dir = url.deletingLastPathComponent()
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    var flags = URLResourceValues()
    flags.isExcludedFromBackup = true
    try dir.setResourceValues(flags)
    try JSONEncoder().encode(value).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    state = value
  }

  private static func version(_ value: String) -> String {
    value.range(of: #"^[0-9][0-9A-Za-z.+_-]{0,39}$"#, options: .regularExpression) == nil ? "unknown" : value
  }

  private static func number(_ number: NSNumber?, maximum: Int) -> Int {
    guard let value = number?.intValue, (1...maximum).contains(value) else { return 0 }
    return value
  }

  private static func frames(_ data: Data) -> [CrashFrame] {
    guard data.count <= 2_097_152,
          let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let tree = object["callStackTree"] as? [String: Any],
          let stacks = tree["callStacks"] as? [[String: Any]],
          let thread = stacks.first(where: { $0["threadAttributed"] as? Bool == true }) ?? stacks.first,
          let roots = thread["callStackRootFrames"] as? [[String: Any]] else { return [] }
    let executable = Bundle.main.executableURL?.lastPathComponent
    var todo = Array(roots.prefix(64).reversed()), candidates = [(CrashFrame, Bool)](), visited = 0
    while let frame = todo.popLast(), visited < 64 {
      visited += 1
      if let raw = frame["binaryUUID"] as? String, let uuid = UUID(uuidString: raw),
         let offset = frame["offsetIntoBinaryTextSegment"] as? Int64, (0...2_147_483_647).contains(offset) {
        let name = (frame["binaryName"] as? String).map { URL(fileURLWithPath: $0).lastPathComponent }
        let relevant = (name != nil && name == executable) || name?.lowercased().hasPrefix("hermes") == true
        candidates.append((CrashFrame(imageUuid: uuid.uuidString.lowercased(), offset: offset), relevant))
      }
      if let subs = frame["subFrames"] as? [[String: Any]] {
        todo.append(contentsOf: subs.prefix(max(0, 64 - visited - todo.count)).reversed())
      }
    }
    // Keep application/Hermes frames even when system frames precede the abort.
    // Preserve call order and never expose the names used to prioritize frames.
    let selected = Set((candidates.indices.filter { candidates[$0].1 } + candidates.indices.filter { !candidates[$0].1 }).prefix(12))
    return candidates.indices.filter { selected.contains($0) }.map { candidates[$0].0 }
  }
}
