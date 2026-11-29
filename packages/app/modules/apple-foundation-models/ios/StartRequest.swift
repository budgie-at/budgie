import ExpoModulesCore

struct HistoryMessageRecord: Record {
  @Field var role: String = ""
  @Field var content: String = ""
}

struct ToolSpecRecord: Record {
  @Field var name: String = ""
  @Field var description: String = ""
  @Field var parametersJsonSchema: String = ""
}

struct StartRequestRecord: Record {
  @Field var requestId: String = ""
  @Field var instructions: String = ""
  @Field var history: [HistoryMessageRecord] = []
  @Field var prompt: String = ""
  @Field var tools: [ToolSpecRecord] = []
  @Field var maxToolRounds: Int = 3
  @Field var maximumResponseTokens: Int = 400
  @Field var stream: Bool = true
  @Field var responseJsonSchema: String?
  @Field var temperature: Double?
}

struct HistoryMessage: Sendable {
  let role: String
  let content: String
}

struct ToolSpec: Sendable {
  let name: String
  let description: String
  let parametersJsonSchema: String
}

struct StartRequest: Sendable {
  let requestId: String
  let instructions: String
  let history: [HistoryMessage]
  let prompt: String
  let tools: [ToolSpec]
  let maxToolRounds: Int
  let maximumResponseTokens: Int
  let stream: Bool
  let responseJsonSchema: String?
  let temperature: Double?

  init(_ record: StartRequestRecord) {
    requestId = record.requestId
    instructions = record.instructions
    history = record.history.map { HistoryMessage(role: $0.role, content: $0.content) }
    prompt = record.prompt
    tools = record.tools.map {
      ToolSpec(name: $0.name, description: $0.description, parametersJsonSchema: $0.parametersJsonSchema)
    }
    maxToolRounds = record.maxToolRounds
    maximumResponseTokens = record.maximumResponseTokens
    stream = record.stream
    responseJsonSchema = record.responseJsonSchema
    temperature = record.temperature
  }
}
