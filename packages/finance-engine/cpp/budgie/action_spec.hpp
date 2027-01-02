#pragma once
// The prompt and the grammar both derive from Budgie's production tools.json, so neither can drift from it.
#include <set>
#include <string>
#include <vector>

#include "budgie/json.hpp"

namespace budgie {

inline std::string join(const std::vector<std::string>& parts, const std::string& separator) {
    std::string out;
    for (const auto& part : parts) out += (out.empty() ? "" : separator) + part;
    return out;
}

inline std::set<std::string> required_names(const Json& parameters) {
    std::set<std::string> names;
    if (const Json* required = parameters.find("required")) for (const auto& name : required->aval) names.insert(name.sval);
    return names;
}

// Writes JSON text as a GBNF literal.
inline std::string literal(const std::string& json) {
    std::string out = "\"";
    for (char c : json) {
        if (c == '"' || c == '\\') out += '\\';
        out += c;
    }
    return out + "\"";
}

inline std::string value_rule(const Json& schema) {
    std::vector<std::string> parts;
    if (const Json* any = schema.find("anyOf")) {
        for (const auto& option : any->aval) parts.push_back(value_rule(option));
        return "(" + join(parts, " | ") + ")";
    }
    if (const Json* values = schema.find("enum")) {
        for (const auto& value : values->aval) parts.push_back(literal(value.dump()));
        return "(" + join(parts, " | ") + ")";
    }
    const std::string& type = schema.at("type").sval;
    if (type == "object") {
        for (const auto& [key, property] : schema.at("properties").oval) parts.push_back(literal("\"" + key + "\":") + " " + value_rule(property));
        return literal("{") + " " + join(parts, " \",\" ") + " " + literal("}");
    }
    if (type == "string") return schema.find("pattern") ? "date" : "str";
    if (type == "boolean") return "(\"true\" | \"false\")";
    if (type == "integer") return "int";
    if (type == "number") return "num";
    throw std::runtime_error("unsupported schema type: " + type);
}

struct ArgumentRule {
    std::string name;
    bool required;
};

// Arguments in any order, each at most once; the call may end only when no required one is missing.
inline std::string arguments_rule(const std::vector<ArgumentRule>& left) {
    std::vector<std::string> options;
    for (std::size_t i = 0; i < left.size(); ++i) {
        std::vector<ArgumentRule> rest = left;
        rest.erase(rest.begin() + static_cast<std::ptrdiff_t>(i));
        bool may_end = true;
        for (const auto& rule : rest) may_end = may_end && !rule.required;
        options.push_back(left[i].name + (rest.empty() ? "" : " (\",\" " + arguments_rule(rest) + ")" + (may_end ? "?" : "")));
    }
    return "(" + join(options, " | ") + ")";
}

inline std::string action_grammar(const Json& tools, const Json& options) {
    std::vector<std::string> calls;
    std::string pairs;
    for (const auto& tool : tools.aval) {
        const Json& parameters = tool.at("parameters");
        const std::set<std::string> required = required_names(parameters);
        std::vector<ArgumentRule> rules;
        for (const auto& [key, property] : parameters.at("properties").oval) {
            const std::string name = "arg" + std::to_string(calls.size()) + "-" + std::to_string(rules.size());
            pairs += name + " ::= " + literal("\"" + key + "\":") + " " + value_rule(property) + "\n";
            rules.push_back({name, required.count(key) > 0});
        }
        std::string call = literal("{\"tool\":" + tool.at("name").dump() + ",\"arguments\":{");
        if (!rules.empty()) call += " " + arguments_rule(rules) + (required.empty() ? "?" : "");
        calls.push_back(call + " " + literal("}}"));
    }
    // Sorted, so the same options in another order reuse the compiled grammar.
    std::set<std::string> sorted;
    for (const auto& option : options.aval) sorted.insert(literal(option.dump()));
    const std::vector<std::string> labels(sorted.begin(), sorted.end());
    return "label ::= " + (labels.empty() ? "str" : join(labels, " | ")) + "\n" + pairs + "root ::= " + join(calls, " | ") + R"GBNF( | category | tags | voice | "{\"abstain\":true}"
category ::= "{\"category\":" label "}"
tags ::= "{\"tags\":[" (label ("," label)*)? "]}"
voice ::= "{\"voice\":{\"amount\":" num ",\"currency\":" (str | "null") ",\"direction\":" ("\"EXPENSE\"" | "\"INCOME\"") "}}"
str ::= "\"" ([^"\\\x7F\x00-\x1F] | "\\" ["\\/bfnrt])+ "\""
int ::= [1-9] [0-9]*
num ::= ("0" | int) ("." [0-9]+)?
date ::= "\"" [0-9] [0-9] [0-9] [0-9] "-" [0-9] [0-9] "-" [0-9] [0-9] "\""
)GBNF";
}

inline std::string describe_value(const Json& schema) {
    std::vector<std::string> parts;
    if (const Json* any = schema.find("anyOf")) {
        for (const auto& option : any->aval) parts.push_back(describe_value(option));
        return join(parts, "|");
    }
    if (const Json* values = schema.find("enum")) {
        for (const auto& value : values->aval) parts.push_back(value.dump());
        return join(parts, "|");
    }
    if (schema.at("type").sval != "object") return schema.find("pattern") ? "\"YYYY-MM-DD\"" : schema.at("type").sval;
    for (const auto& [key, property] : schema.at("properties").oval) parts.push_back("\"" + key + "\":" + describe_value(property));
    return "{" + join(parts, ",") + "}";
}

inline std::string action_prompt(const Json& tools) {
    std::string period;
    std::string lines;
    for (const auto& tool : tools.aval) {
        lines += tool.at("name").sval + ": " + tool.at("description").sval + "\n";
        const Json& parameters = tool.at("parameters");
        const std::set<std::string> required = required_names(parameters);
        for (const auto& [key, property] : parameters.at("properties").oval) {
            const bool is_period = key == "period" || key == "previousPeriod";
            if (is_period) period = describe_value(property);
            const Json* description = property.find("description");
            lines += "- " + key + (required.count(key) ? " (required): " : ": ") + (is_period ? "PERIOD" : describe_value(property)) +
                     (description ? ". " + description->sval : "") + "\n";
        }
    }
    return "Tools for questions about recorded money:\n" + lines + "PERIOD is " + period + R"TEXT(
Other actions:
category: a request to categorize a purchase. Answer with exactly one name from Options. Personal examples of the same purchase win.
tags: a request to assign tags. Answer with every fitting name from Options, or none.
voice: a spoken note about one payment. EXPENSE when the user paid, INCOME when the user received money. currency is null when none was said.
abstain: a request to change, delete or move anything, a forecast, or anything no tool covers.
)TEXT";
}

}  // namespace budgie
