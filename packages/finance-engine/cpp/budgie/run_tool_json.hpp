#pragma once
#include "budgie/ledger.hpp"

namespace budgie {
namespace ledger {
inline Json bridge_scope(const Household &h, const RequestContext &context, const string &tool, const Json &scope,
                         const Json &facts) {
    Json result = Json::object();
    const auto &periods = facts.at("periods").aval;
    string label;
    for (const auto &range : periods) {
        if (!label.empty())
            label += " vs ";
        label += range.aval[0].sval + ".." + range.aval[1].sval;
    }
    result["resolvedPeriod"] = label.empty() ? Json{} : Json::str(label);
    if (tool == "ACCOUNT_BALANCES") {
        result["accounts"] = Json::array();
        for (const auto &account : h.accounts)
            if (account.owned && account.in_net_worth)
                result["accounts"].aval.push_back(Json::str(account.key));
    }
    if (periods.empty())
        return result;
    const auto &range = periods[0].aval;
    if (facts.find("insightText")) {
        result["insightScope"] = Json::object({{"kind", context.insight.at("kind")},
                                               {"today", context.insight.at("today")},
                                               {"from", range[0]},
                                               {"to", range[1]}});
    } else if (tool == "SPENDING_SUMMARY" && facts.find("total_minor") &&
               month_range(Date::parse(range[0].sval)).json().strict_equal(periods[0]) &&
               (field(scope, "filter").sval.empty() || !facts.at("names").aval.empty())) {
        auto key = field(scope, "key").sval;
        auto id = [&](const string &source) {
            return !key.empty() && field(scope, "source").sval == source ? Json::str(key) : Json{};
        };
        result["spendingScope"] =
            Json::object({{"monthStart", range[0]},
                          {"kind", scope.at("kind")},
                          {"groupBy", scope.at("by")},
                          {"filter", facts.at("names").aval.empty() ? Json{} : facts.at("names").aval.front()},
                          {"categoryId", id("category")},
                          {"tagId", id("tag")},
                          {"accountId", id("account")}});
    }
    return result;
}
}

inline std::string run_tool_json(std::string_view input) {
    auto request = Json::parse(input);
    const auto &action = request.at("action");
    const auto &tool = action.at("tool");
    const auto context = request_context_from_json(request.at("context"));
    if (!tool.is_string() || context.clock.empty() || context.baseCurrency.empty() ||
        !request.at("household").is_object())
        throw std::invalid_argument("Invalid finance request");

    Json arguments;
    if (const auto *normalized = action.find("arguments")) {
        arguments = *normalized;
    } else {
        const auto &raw = action.at("argumentsJson");
        try {
            arguments = Json::parse(raw.sval);
        } catch (const std::runtime_error &) {
            auto failure = ledger::reject("INVALID_ARGUMENTS");
            failure["tool"] = tool;
            return failure.dump();
        }
    }

    auto &data = request["household"];
    data["as_of"] = Json::str(context.clock.substr(0, 10));
    if (!data.find("currency"))
        data["currency"] = Json::str(context.baseCurrency);
    if (!data.find("symbol"))
        data["symbol"] = Json::str(context.baseCurrencySymbol);
    const auto household = household_from_json(data);
    auto scope = Json::object();
    auto facts = ledger::execute(household, &context, tool.sval, arguments, scope);
    facts["tool"] = tool;
    if (facts.find("rejection"))
        return facts.dump();

    auto resolved = ledger::bridge_scope(household, context, tool.sval, scope, facts);
    facts.oval.insert(resolved.oval.begin(), resolved.oval.end());
    facts["currency"] = Json::str(household.currency);
    facts["asOf"] = Json::str(household.as_of);
    auto aggregation = tool.sval;
    if (aggregation == "ACCOUNT_BALANCES")
        aggregation = "NET_WORTH";
    else if (aggregation == "SPENDING_SUMMARY") {
        aggregation = scope.at("by").sval;
        if (facts.find("error")) {
            const auto requested = ledger::normalize(tool.sval, arguments);
            aggregation = requested.find("groupBy") ? requested.at("groupBy").sval : "CATEGORY";
        }
    } else if (aggregation == "SPENDING_TREND")
        aggregation = "MONTH";
    else if (aggregation == "FIND_TRANSACTIONS")
        aggregation = scope.at("largest").bval ? "LARGEST" : "SEARCH";
    else if (aggregation == "MONEY_CHECK")
        aggregation = scope.find("price") ? "PURCHASE" : "RUNWAY";
    facts["aggregation"] = Json::str(aggregation);
    return facts.dump();
}
}
