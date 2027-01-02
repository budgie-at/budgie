#include "budgie/run_tool_json.hpp"

#include <cassert>
#include <chrono>
#include <iostream>

int check_golden() {
    std::string line;
    size_t count = 0;
    while (std::getline(std::cin, line)) {
        const auto row = budgie::Json::parse(line);
        const auto actual = row.find("request")
                                ? budgie::Json::parse(budgie::run_tool_json(row.at("request").dump()))
                                : budgie::run_tool(budgie::household_from_json(row.at("household")),
                                                   budgie::request_context_from_json(row.at("context")),
                                                   row.at("action").at("tool").sval, row.at("action").at("arguments"));
        if (!actual.strict_equal(row.at("expected"))) {
            std::cerr << "Parity failed on row " << count + 1 << '\n';
            return 1;
        }
        ++count;
    }
    std::cout << count << " golden rows passed\n";
    return count == 717 && std::cin.eof() ? 0 : 1;
}

int main(int argc, char **argv) {
    if (argc == 2 && std::string(argv[1]) == "--scenario") {
        std::string line;
        while (std::getline(std::cin, line)) {
            const auto request = budgie::Json::parse(line);
            const auto context = budgie::request_context_from_json(request);
            std::cout << budgie::ledger::supported(context, request.at("tool").sval, request.at("input")) << '\n';
        }
        return std::cin.eof() ? 0 : 1;
    }
    if (argc == 2 && std::string(argv[1]) == "--batch") {
        std::string line;
        while (std::getline(std::cin, line))
            std::cout << budgie::run_tool_json(line) << '\n';
        return std::cin.eof() ? 0 : 1;
    }
    for (const auto *invalid :
         {R"("as_of":"2026-02-29")",
          R"("accounts":[{"name":"Bank","type":"bank","balance_minor":9223372036854775807}])",
          R"("accounts":[{"name":"Bank","type":"bank","balance_micro":-9223372036854775808}])",
          R"("accounts":[{"key":"a","name":"One","type":"bank","ledgerRate":123},{"key":"a","name":"Two","type":"bank","ledgerRate":1}])",
          R"("transactions":[{"date":"2026-03-19","kind":"EXPENSE","account":"Bank","amount_minor":42,"tags":["t1","t1"]}])",
          R"("transactions":[{"date":"2026-03-19","kind":"EXPENSE","account":"Bank","amount_minor":42,"refunds":[{"account":"missing","amount_micro":10000}]}])",
          R"("rates":{"BTC":1000000000001})",
          R"("accounts":[{"name":"Bank","type":"bank","balance_micro":9007199254740992}])",
          R"("rates":{"USD":1e300})", R"("rates":{"USD":-1})",
          R"("transactions":[{"kind":"EXPENSE","date":"2026-03-19","account":"Bank","amount_minor":1000000000000}])",
          R"("recurring":[{"name":"Bill","interval":0}])", R"("recurring":[{"name":"Bill","interval":1201}])",
          R"("recurring":[{"name":"Bill","interval":9223372036854775807}])",
          R"("recurring":[{"name":"Bill","due":"2026-13-01"}])",
          R"("budgets":[{"name":"Plan","projection":{"from":"2026-01-01","to":"2026-02-30"}}])"}) {
        auto data = budgie::Json::parse(std::string("{") + invalid + "}");
        if (!data.find("as_of"))
            data["as_of"] = budgie::Json::str("2026-03-19");
        data["currency"] = budgie::Json::str("EUR");
        try {
            budgie::household_from_json(data);
            return 1;
        } catch (const std::invalid_argument &error) {
            assert(std::string(error.what()) == "Invalid finance household");
        }
    }
    const auto refunded = budgie::household_from_json(budgie::Json::parse(R"({
        "as_of":"2026-03-19","currency":"EUR","accounts":[{"name":"Bank","type":"bank"}],
        "transactions":[{"date":"2026-03-19","kind":"EXPENSE","account":"Bank","amount_minor":500,
        "refund_minor":100,"refunds":[{"account":"Bank","amount_micro":1000000}]}]})"));
    assert(budgie::ledger::entries(refunded).front().net == 4000000);
    auto extreme = budgie::Json::parse(R"({
        "context":{"question":"Budget","baseCurrency":"EUR","clock":"2026-03-19"},
        "action":{"tool":"BUDGET_STATUS","arguments":{}},
        "household":{"budgets":[{"name":"Plan","projection":{"main":true,"base":true,"symbol":"€",
        "from":"2026-03-17","to":"9999-12-31","hasIncomeRates":true,"overallLimit":1,"otherLimit":0,
        "missing":[],"limits":[],"entries":[],"charges":[],"reservations":[]}}]}})");
    auto &entries = extreme["household"]["budgets"].aval.front()["projection"]["entries"].aval;
    for (int i = 0; i < 12; ++i) {
        entries.push_back(budgie::Json::parse(R"({"category":"","amount":9000000000000000,"source":""})"));
        entries.push_back(budgie::Json::parse(
            R"({"category":"","amount":-9000000000000000,"source":"bill","day":"2026-03-18"})"));
    }
    try {
        budgie::run_tool_json(extreme.dump());
        return 1;
    } catch (const std::invalid_argument &) {
    }
    auto turnover = budgie::Json::parse(R"({"as_of":"2026-03-19","currency":"VND","accounts":[{"name":"Bank","type":"bank"}]})");
    const auto purchase = budgie::Json::parse(
        R"({"date":"2026-03-01","kind":"EXPENSE","account":"Bank","amount_minor":800000000000,"splits":[{"amount_micro":8000000000000000,"base":8000000000000000}]})");
    turnover["transactions"] = budgie::Json::array(std::vector<budgie::Json>(125, purchase));
    assert(budgie::household_from_json(turnover).transactions.size() == 125);
    turnover["transactions"].aval.push_back(purchase);
    try {
        budgie::household_from_json(turnover);
        return 1;
    } catch (const std::invalid_argument &) {
    }
    const auto boundary = budgie::household_from_json(budgie::Json::parse(
        R"({"as_of":"2024-02-29","currency":"EUR","recurring":[{"name":"Bill","interval":1200}]})"));
    assert(boundary.recurring.front().interval == 1200);
    const auto context = budgie::request_context_from_json(budgie::Json::parse(
        R"({"question":"Report","baseCurrency":"EUR","clock":"2024-02-29","direct":true})"));
    const auto price = budgie::Json::parse(R"({"tool":"MONEY_CHECK","arguments":{"price":10}})");
    const auto spending = budgie::Json::parse(R"({"tool":"SPENDING_SUMMARY","arguments":{}})");
    const auto same = [&](const budgie::Json &gold, const char *predicted) {
        return budgie::same_outcome(boundary, context, gold, budgie::Json::parse(predicted));
    };
    assert(same(spending, R"({"tool":"SPENDING_SUMMARY","arguments":{"period":"current month"}})"));
    assert(same(spending, R"({"tool":"SPENDING_SUMMARY","arguments":{"period":"thiſ\u202fmonth","kind":"ſpending"}})"));
    assert(budgie::normalize_text("  «Əẞ»\t  İ ") == "\"əss\" i\xcc\x87");
    assert(!same(spending, R"({"tool":"SPENDING_SUMMARY","arguments":{"period":"LAST_MONTH"}})"));
    assert(same(price, R"({"tool":"MONEY_CHECK","arguments":{"price":"€10"}})"));
    assert(!same(price, R"({"tool":"MONEY_CHECK","arguments":{"price":11}})"));
    assert(!same(price, R"({"tool":"MONEY_CHECK","arguments":{"price":-1}})"));
    const std::string prefix = R"({
        "action":{"tool":"ACCOUNT_BALANCES","arguments":{}},
        "context":{"question":"Net worth?","baseCurrency":"EUR","baseCurrencySymbol":"€","clock":"2026-12-17","insight":null},
        "household":{"id":"fixture","locale":"en",
        "accounts":[
            {"name":"München","type":"bank","balance_minor":2010,"active":true,"owned":true,"in_net_worth":true},
            {"name":"Debt","type":"debt","balance_minor":-321,"active":false,"owned":true,"in_net_worth":true},
            {"name":"Shared","type":"cash","balance_minor":800,"active":true,"owned":false,"in_net_worth":true},
            {"name":"Excluded","type":"savings","balance_minor":500,"active":true,"owned":true,"in_net_worth":false}
        ],"budgets":[],"recurring":[],"transactions":[)";
    const std::string suffix = "]}}";
    const auto measure = [](const std::string &request) {
        const auto start = std::chrono::steady_clock::now();
        const auto response = budgie::run_tool_json(request);
        const auto elapsed = std::chrono::steady_clock::now() - start;
        const auto facts = budgie::Json::parse(response);
        assert(facts.at("asOf").sval == "2026-12-17");
        assert(facts.at("currency").sval == "EUR");
        assert(facts.at("periods").aval.empty());
        assert(facts.at("resolvedPeriod").is_null());
        assert(facts.at("net_worth_minor").is_int());
        assert(facts.at("net_worth_minor").ival == 1689);
        std::cout << request.size() << " bytes, " << std::chrono::duration<double, std::milli>(elapsed).count()
                  << " ms\n";
    };

    measure(prefix + suffix);
    if (argc == 2 && std::string(argv[1]) == "--benchmark") {
        std::string large = prefix;
        for (int index = 0; index < 20000; ++index) {
            if (index != 0) {
                large += ',';
            }
            large +=
                R"({"date":"2026-12-01","kind":"EXPENSE","account":"München","title":"Coffee","category":"Food","tags":[],"amount_minor":320,"refund_minor":0,"id":")";
            large += std::to_string(index) + "\"}";
        }
        large += suffix;
        measure(large);

        return 0;
    }

    const auto debt = budgie::Json::parse(budgie::run_tool_json(
        R"({"household":{"accounts":[{"name":"Loan","type":"debt","balance_minor":-123456,"convertedOutstanding":null}]},
            "context":{"direct":true,"question":"Report","baseCurrency":"USD","clock":"2025-07-04"},
            "action":{"tool":"MONEY_CHECK","arguments":{}}})"));
    assert(debt.at("debts_owed_minor").ival == 123456);

    const auto direct = budgie::Json::parse(budgie::run_tool_json(
        R"({"household":{},"context":{"direct":true,"question":"Other","baseCurrency":"EUR","clock":"2026-12-17"},"action":{"tool":"MONEY_CHECK","arguments":{"price":11}}})"));
    assert(direct.at("price_minor").ival == 1100);
    assert(direct.at("still_missing_minor").ival == 1100);
    assert(direct.at("rows").aval.empty());

    const auto rejection = [](const std::string &action) {
        const auto request =
            R"({"household":{},"context":{"question":"Can I afford €10?","baseCurrency":"EUR","baseCurrencySymbol":"€","clock":"2026-12-17"},"action":)" +
            action + "}";
        return budgie::Json::parse(budgie::run_tool_json(request)).at("rejection").sval;
    };
    assert(rejection(R"({"tool":"ACCOUNT_BALANCES","argumentsJson":"{"})") == "INVALID_ARGUMENTS");
    assert(rejection(R"({"tool":"UNKNOWN","arguments":{}})") == "UNKNOWN_TOOL");
    assert(rejection(R"({"tool":"MONEY_CHECK","arguments":{"price":11}})") == "UNSUPPORTED_SCENARIO");
    assert(rejection(R"({"tool":"SPENDING_TREND","arguments":{"filter":5}})") == "INVALID_ARGUMENTS");

    for (const auto *invalid : {"{", "{}", R"({"tool":"ACCOUNT_BALANCES","arguments":[]})"}) {
        try {
            budgie::run_tool_json(invalid);
            return 1;
        } catch (const std::exception &) {
        }
    }
    return check_golden();
}
