#if canImport(FoundationModels)
import FoundationModels

@available(iOS 26.0, *)
struct BridgedTool: Tool {
  typealias Arguments = GeneratedContent
  typealias Output = String

  let name: String
  let description: String
  let parameters: GenerationSchema
  let bridge: ToolCallBridge
  let accumulator: SnapshotAccumulator

  init(spec: ToolSpec, bridge: ToolCallBridge, accumulator: SnapshotAccumulator) throws {
    name = spec.name
    description = spec.description
    parameters = try JsonSchemaConverter.generationSchema(
      name: spec.name,
      description: spec.description,
      json: spec.parametersJsonSchema
    )
    self.bridge = bridge
    self.accumulator = accumulator
  }

  func call(arguments: GeneratedContent) async throws -> String {
    let accumulator = accumulator

    return try await bridge.call(name: name, argumentsJson: arguments.jsonString, onToolCall: { await accumulator.reset() })
  }
}
#endif
