#pragma once

#include <string_view>

#include "budgie/ledger.hpp"

namespace budgie {

inline std::string run_tool_json(std::string_view input) {
    auto request = Json::parse(input);
    const auto& action = request.at("action");
    const auto& tool = action.at("tool");
    const auto context = request_context_from_json(request.at("context"));
    if (!tool.is_string() || context.clock.empty() || context.baseCurrency.empty() || !request.at("household").is_object()) {
        throw std::invalid_argument("Invalid finance request");
    }

    Json arguments;
    if (const auto* normalized = action.find("arguments")) {
        arguments = *normalized;
    } else {
        const auto& raw = action.at("argumentsJson");
        try {
            arguments = Json::parse(raw.sval);
        } catch (const std::runtime_error&) {
            return Json::object({{"tool", tool}, {"rejection", Json::str("INVALID_ARGUMENTS")}}).dump();
        }
    }

    auto& data = request["household"];
    data["as_of"] = Json::str(context.clock.substr(0, 10));
    data["currency"] = Json::str(context.baseCurrency);
    data["symbol"] = Json::str(context.baseCurrencySymbol);
    const auto household = household_from_json(data);
    const auto facts = run_tool(household, context, tool.sval, arguments);
    if (const auto* rejection = facts.find("rejection")) {
        return Json::object({{"tool", tool}, {"rejection", *rejection}}).dump();
    }
    if (tool.sval != "ACCOUNT_BALANCES") {
        return Json::object({{"tool", tool}, {"accepted", Json::boolean(true)}}).dump();
    }

    std::vector<Json> included;
    for (const auto& account : household.accounts) {
        if (account.owned && account.in_net_worth) {
            included.push_back(Json::str(account.name));
        }
    }
    return Json::object({
        {"tool", tool},
        {"aggregation", Json::str("NET_WORTH")},
        {"currency", Json::str(household.currency)},
        {"asOf", Json::str(household.as_of)},
        {"accounts", Json::array(std::move(included))},
        {"resolvedPeriod", Json::null_val()},
        {"periods", facts.at("periods")},
        {"names", facts.at("names")},
        {"net_worth_minor", facts.at("net_worth_minor")}
    }).dump();
}

}
