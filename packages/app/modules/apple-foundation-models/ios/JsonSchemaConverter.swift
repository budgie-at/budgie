#if canImport(FoundationModels)
import FoundationModels
import Foundation

@available(iOS 26.0, *)
enum JsonSchemaConverter {
  struct Failure: Error {
    let path: String
  }

  static func generationSchema(name: String, description: String, json: String) throws -> GenerationSchema {
    guard let data = json.data(using: .utf8),
          let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      throw Failure(path: name)
    }

    let dynamicSchema = try convert(root, name: name, description: description, path: name)

    return try GenerationSchema(root: dynamicSchema, dependencies: [])
  }

  private static func convert(
    _ node: [String: Any],
    name: String,
    description: String?,
    path: String
  ) throws -> DynamicGenerationSchema {
    if let branches = node["anyOf"] as? [[String: Any]] {
      let converted = try branches.enumerated().map { index, branch in
        try convert(branch, name: "\(name)_option\(index)", description: nil, path: "\(path).anyOf[\(index)]")
      }

      return DynamicGenerationSchema(name: name, description: description, anyOf: converted)
    }

    if let constant = node["const"] as? String {
      return DynamicGenerationSchema(name: name, description: description, anyOf: [constant])
    }

    if let values = (node["enum"] as? [Any])?.compactMap({ $0 as? String }), !values.isEmpty {
      return DynamicGenerationSchema(name: name, description: description, anyOf: values)
    }

    switch node["type"] as? String {
    case "string":
      return DynamicGenerationSchema(type: String.self)
    case "boolean":
      return DynamicGenerationSchema(type: Bool.self)
    case "number":
      return DynamicGenerationSchema(type: Double.self)
    case "integer":
      if let minimum = node["minimum"] as? Int, let maximum = node["maximum"] as? Int, minimum <= maximum {
        return DynamicGenerationSchema(type: Int.self, guides: [.range(minimum ... maximum)])
      }

      return DynamicGenerationSchema(type: Int.self)
    case "array":
      guard let items = node["items"] as? [String: Any] else {
        throw Failure(path: "\(path).items")
      }

      return DynamicGenerationSchema(
        arrayOf: try convert(items, name: "\(name)_item", description: nil, path: "\(path).items"),
        minimumElements: nil,
        maximumElements: nil
      )
    case "object":
      return try convertObject(node, name: name, description: description, path: path)
    default:
      throw Failure(path: path)
    }
  }

  private static func allowsNull(_ node: [String: Any]) -> Bool {
    (node["enum"] as? [Any])?.contains { $0 is NSNull } ?? false
  }

  private static func convertObject(
    _ node: [String: Any],
    name: String,
    description: String?,
    path: String
  ) throws -> DynamicGenerationSchema {
    let required = Set(node["required"] as? [String] ?? [])
    let properties = node["properties"] as? [String: [String: Any]] ?? [:]
    let orderedNames = properties.keys.sorted { left, right in
      let isLeftRequired = required.contains(left)
      let isRightRequired = required.contains(right)

      return isLeftRequired == isRightRequired ? left < right : isLeftRequired
    }

    let converted = try orderedNames.map { propertyName -> DynamicGenerationSchema.Property in
      let propertyNode = properties[propertyName] ?? [:]
      let propertyDescription = propertyNode["description"] as? String

      return DynamicGenerationSchema.Property(
        name: propertyName,
        description: propertyDescription,
        schema: try convert(
          propertyNode,
          name: "\(name)_\(propertyName)",
          description: propertyDescription,
          path: "\(path).\(propertyName)"
        ),
        isOptional: !required.contains(propertyName) || allowsNull(propertyNode)
      )
    }

    return DynamicGenerationSchema(name: name, description: description, properties: converted)
  }
}
#endif
