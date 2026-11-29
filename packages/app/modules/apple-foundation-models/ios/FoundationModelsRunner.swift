#if canImport(FoundationModels)
import FoundationModels
import Foundation

@available(iOS 26.0, *)
enum FoundationModelsRunner {
  private static let temperature = 0.3
  private static let assistantRole = "ASSISTANT"
  private static let structuredResponseName = "Response"

  static func run(
    _ request: StartRequest,
    bridge: ToolCallBridge,
    emit: @escaping @Sendable (NativeEvent) -> Void
  ) async {
    let accumulator = SnapshotAccumulator()

    do {
      let tools = try request.tools.map { try BridgedTool(spec: $0, bridge: bridge, accumulator: accumulator) }
      let session = LanguageModelSession(
        model: SystemLanguageModel.default,
        tools: tools,
        transcript: transcript(for: request, tools: tools)
      )
      let options = GenerationOptions(temperature: request.temperature ?? temperature, maximumResponseTokens: request.maximumResponseTokens)

      if let schemaJson = request.responseJsonSchema {
        let schema = try JsonSchemaConverter.generationSchema(name: structuredResponseName, description: "", json: schemaJson)
        let response = try await session.respond(to: request.prompt, schema: schema, options: options)

        try Task.checkCancellation()
        emit(.done(requestId: request.requestId, text: response.content.jsonString))
      } else if request.stream {
        var finalText = ""

        for try await snapshot in session.streamResponse(to: request.prompt, options: options) {
          finalText = snapshot.content

          if let event = await accumulator.next(finalText, requestId: request.requestId) {
            emit(event)
          }
        }

        try Task.checkCancellation()
        emit(.done(requestId: request.requestId, text: finalText))
      } else {
        let response = try await session.respond(to: request.prompt, options: options)

        try Task.checkCancellation()
        emit(.done(requestId: request.requestId, text: response.content))
      }
    } catch let failure as JsonSchemaConverter.Failure {
      emit(.error(requestId: request.requestId, code: .unsupportedSchema, detail: failure.path))
    } catch let schemaError as GenerationSchema.SchemaError {
      emit(.error(requestId: request.requestId, code: .unsupportedSchema, detail: ErrorClassifier.caseName(of: schemaError)))
    } catch {
      if Task.isCancelled {
        emit(.error(requestId: request.requestId, code: .cancelled, detail: "cancelled"))
      } else {
        let classified = ErrorClassifier.classify(error)
        emit(.error(requestId: request.requestId, code: classified.code, detail: classified.detail))
      }
    }
  }

  private static func transcript(for request: StartRequest, tools: [BridgedTool]) -> Transcript {
    let instructions = Transcript.Instructions(
      id: UUID().uuidString,
      segments: [segment(request.instructions)],
      toolDefinitions: tools.map { Transcript.ToolDefinition(tool: $0) }
    )
    let history = request.history.map { message -> Transcript.Entry in
      if message.role == assistantRole {
        return .response(Transcript.Response(id: UUID().uuidString, assetIDs: [], segments: [segment(message.content)]))
      }

      return .prompt(Transcript.Prompt(id: UUID().uuidString, segments: [segment(message.content)]))
    }

    return Transcript(entries: [.instructions(instructions)] + history)
  }

  private static func segment(_ text: String) -> Transcript.Segment {
    .text(Transcript.TextSegment(id: UUID().uuidString, content: text))
  }
}
#endif
