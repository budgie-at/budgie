#pragma once
#include "budgie/ledger_balance.hpp"
#include "budgie/ledger_budget.hpp"
#include "budgie/ledger_insight.hpp"
#include "budgie/ledger_request.hpp"

namespace budgie {
namespace ledger {
inline Json execute(const Household &h, const RequestContext *context, const string &tool, const Json &input,
                    Json &scope) {
    static const std::set<string> tools = {"ACCOUNT_BALANCES", "MONEY_CHECK",       "SAVINGS_PLAN",
                                           "BUDGET_STATUS",    "RECURRING_CHARGES", "SPENDING_TREND",
                                           "SPENDING_SUMMARY", "COMPARE_PERIODS",   "FIND_TRANSACTIONS"};
    if (!tools.count(tool))
        return reject("UNKNOWN_TOOL");
    auto args = normalize(tool, input);
    if (context && !context->direct && !supported(*context, tool, args))
        return reject("UNSUPPORTED_SCENARIO");
    auto invalid = reject("INVALID_ARGUMENTS");
    if (!args.is_object())
        return invalid;
    auto now = Date::parse(context ? context->clock.substr(0, 10) : h.as_of);
    if (!now.year)
        return reject("INVALID_PERIOD");
    if (tool == "RECURRING_CHARGES")
        return recurring(h, now);
    bool hasInsight = context && context->insight.is_object();
    auto lines = tool == "ACCOUNT_BALANCES" || (tool == "MONEY_CHECK" && args.find("price")) ? vector<Line>{}
                                                                                             : entries(h, hasInsight);
    if (tool == "BUDGET_STATUS") {
        if (args.find("budget") && !args.at("budget").is_string())
            return invalid;
        auto result = budget_status(h, lines, now, args);
        if (result.find("error"))
            scope["budget"] = Json::str(utf8_lower(field(args, "budget").sval));
        return result;
    }
    if (tool == "ACCOUNT_BALANCES" || tool == "SAVINGS_PLAN" || tool == "MONEY_CHECK") {
        auto amount = [](const Json &v) {
            return v.is_number() && v.dval >= .01 && v.dval <= 9007199254.740992 &&
                   std::round(v.dval * 100) / 100 == v.dval;
        };
        if (tool == "MONEY_CHECK" && args.find("price") && !amount(args.at("price")))
            return invalid;
        if (tool == "SAVINGS_PLAN" &&
            (!amount(field(args, "target")) || (args.find("monthly") && !amount(args.at("monthly"))) ||
             (args.find("months") && (args.at("months").ival < 1 || args.at("months").ival > 1200))))
            return invalid;
        for (string key : {"target", "monthly", "months", "price"})
            if (args.find(key) &&
                ((key == "price" && tool == "MONEY_CHECK") || (key != "price" && tool == "SAVINGS_PLAN")))
                scope[key] = args.at(key);
        return balances(h, lines, now, tool, args);
    }
    bool compare = tool == "COMPARE_PERIODS", trendTool = tool == "SPENDING_TREND";
    Range current = trendTool ? month_range(now, -5, 6) : period(field(args, "period"), now, compare), previous;
    if (!current.first)
        return reject("INVALID_PERIOD");
    if (compare) {
        previous = period(field(args, "previousPeriod"), now, true);
        if (!previous.first)
            return reject("INVALID_PERIOD");
        if (current.unit >= 0 && current.unit == previous.unit && (current.incomplete || previous.incomplete)) {
            auto span = std::min(current.last - current.first, previous.last - previous.first);
            if (!hasInsight || !current.incomplete)
                current.last = current.first + span;
            if (!hasInsight || !previous.incomplete)
                previous.last = previous.first + span;
        }
        scope["previous"] = previous.json();
    }
    scope["period"] = current.json();
    if (tool == "FIND_TRANSACTIONS") {
        bool largest = field(args, "largest").bval;
        if ((args.find("largest") && !args.at("largest").is_bool()) ||
            (largest ? args.oval.size() != 2 : field(args, "query").sval.empty()) ||
            (args.find("limit") && !args.at("limit").is_int()))
            return invalid;
        scope["largest"] = Json::boolean(largest);
        scope["query"] = Json::str(utf8_lower(field(args, "query").sval));
        scope["limit"] = Json::integer(args.find("limit") ? args.at("limit").ival : 5);
        return find_transactions(h, lines, args, current);
    }
    if (args.find("filter") && !args.at("filter").is_string())
        return invalid;
    if (!trendTool && args.find("kind") && args.at("kind").sval != "EXPENSE" && args.at("kind").sval != "INCOME")
        return invalid;
    if (tool == "SPENDING_SUMMARY" && args.find("groupBy")) {
        auto by = args.at("groupBy").sval;
        if (by != "MERCHANT" && by != "ACCOUNT" && by != "CATEGORY" && by != "TAG")
            return invalid;
    }
    if (hasInsight) {
        scope["kind"] = args.find("kind") ? args.at("kind") : Json::str("EXPENSE");
        scope["by"] = args.find("groupBy") ? args.at("groupBy") : Json::str("CATEGORY");
        scope["filter"] = Json::str(utf8_lower(field(args, "filter").sval));
        return insight(h, lines, now, tool, args, context->insight, current, previous, scope["insightFacts"]);
    }
    return spending(h, lines, now, tool, args, current, previous, scope);
}
inline bool same(const Household &h, const RequestContext *context, const Json &gold, const Json &prediction) {
    if (gold.find("abstain") || prediction.find("abstain"))
        return gold.oval.size() == 1 && field(gold, "abstain").bval && gold.strict_equal(prediction);
    auto tool = field(gold, "tool").sval;
    if (tool.empty() || tool != field(prediction, "tool").sval || !gold.find("arguments") ||
        !prediction.find("arguments"))
        return false;
    Json first = Json::object(), second = Json::object();
    auto a = execute(h, context, tool, gold.at("arguments"), first);
    auto b = execute(h, context, tool, prediction.at("arguments"), second);
    return !a.find("rejection") && first.strict_equal(second) && a.strict_equal(b);
}
}
inline Json run_tool(const Household &h, const RequestContext &context, const std::string &tool, const Json &args) {
    Json scope = Json::object();
    return ledger::execute(h, &context, tool, args, scope);
}
inline Json run_tool(const Household &h, const std::string &tool, const Json &args) {
    Json scope = Json::object();
    return ledger::execute(h, nullptr, tool, args, scope);
}
inline bool same_outcome(const Household &h, const RequestContext &context, const Json &gold, const Json &prediction) {
    return ledger::same(h, &context, gold, prediction);
}
inline bool same_outcome(const Household &h, const Json &gold, const Json &prediction) {
    return ledger::same(h, nullptr, gold, prediction);
}
inline Json compute_tool_facts(const Household &h, const std::string &tool, const Json &args) {
    return run_tool(h, tool, args);
}
}
