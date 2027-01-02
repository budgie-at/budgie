#pragma once
#include "budgie/ledger_household.hpp"

namespace budgie {
struct RequestContext {
    std::string question, baseCurrency, baseCurrencySymbol, clock;
    Json insight = {};
    bool direct = false;
};
inline RequestContext request_context_from_json(const Json &j) {
    return {j.at("question").sval, j.at("baseCurrency").sval,   ledger::field(j, "baseCurrencySymbol").sval,
            j.at("clock").sval,    ledger::field(j, "insight"), ledger::field(j, "direct").bval};
}
namespace ledger {
inline Json reject(const string &reason) {
    Json result = Json::object({{"rejection", Json::str(reason == "INVALID_PERIOD" ? "INVALID_ARGUMENTS" : reason)}});
    if (reason == "INVALID_PERIOD" || reason == "INVALID_ARGUMENTS")
        result["error"] = Json::str(reason);
    return result;
}
inline string token(string s) {
    string result;
    for (unsigned char c : trim(s)) {
        if (c == '-' || std::isspace(c)) {
            if (result.empty() || result.back() != '_')
                result += '_';
        } else
            result += char(std::toupper(c));
    }
    return result;
}
inline double parse_amount(string value) {
    value = trim(value);
    for (string unit : {"€", "$", "£", "₴", "¥"}) {
        if (value.find(unit) == 0)
            value.erase(0, unit.size());
        else if (value.size() >= unit.size() && value.substr(value.size() - unit.size()) == unit)
            value.resize(value.size() - unit.size());
    }
    string clean;
    for (size_t i = 0; i < value.size(); i++) {
        char c = value[i];
        if (c == ' ' || c == '\'')
            continue;
        if (c == '.' || c == ',') {
            if (i > 0 && i <= 3 && value[0] != '0' && i + 4 == value.size())
                continue;
            if (value.find_first_of(".,", i + 1) != string::npos)
                continue;
            clean += '.';
        } else if (std::isdigit((unsigned char)c) || ((c == '-' || c == '+') && !i))
            clean += c;
        else
            return NAN;
    }
    char *end = nullptr;
    double d = std::strtod(clean.c_str(), &end);
    return end != clean.c_str() && !*end && std::isfinite(d) ? d : NAN;
}
inline Json normalize(const string &tool, const Json &input) {
    Json args = Json::object();
    if (tool == "ACCOUNT_BALANCES" || tool == "RECURRING_CHARGES")
        return args;
    if (!input.is_object())
        return input;
    for (auto &[key, value] : input.oval) {
        if (value.is_null() || (value.is_string() && trim(value.sval).empty()))
            continue;
        args[key] = value.is_string() ? Json::str(trim(value.sval)) : value;
    }
    auto alias = [&](string key, std::initializer_list<string> keys) {
        if (args.find(key))
            return;
        for (auto &k : keys)
            if (args.find(k)) {
                args[key] = args.at(k);
                args.oval.erase(k);
                break;
            }
    };
    if (tool == "SPENDING_SUMMARY" || tool == "COMPARE_PERIODS" || tool == "SPENDING_TREND")
        alias("filter", {"category", "tag", "account", "merchant", "shop", "name", "keyword", "search", "query"});
    if (tool == "SPENDING_SUMMARY")
        alias("groupBy", {"group_by"});
    if (tool == "FIND_TRANSACTIONS")
        alias("query", {"filter", "merchant", "shop", "name", "keyword", "search", "title"});
    if (tool == "BUDGET_STATUS")
        alias("budget", {"name", "filter", "category"});
    if (tool == "COMPARE_PERIODS") {
        alias("period", {"currentPeriod", "current_period"});
        alias("previousPeriod", {"previous_period"});
        if (!args.find("previousPeriod"))
            args["previousPeriod"] = Json::str("LAST_MONTH");
    }
    if ((tool == "COMPARE_PERIODS" || tool == "SPENDING_SUMMARY" || tool == "FIND_TRANSACTIONS") &&
        !args.find("period"))
        args["period"] = Json::str("THIS_MONTH");
    auto clamp = [](Json &j, int high) {
        char *end = nullptr;
        double n = j.is_number() ? j.dval : j.is_string() ? std::strtod(j.sval.c_str(), &end) : NAN;
        if (end && (*end || end == j.sval.c_str()))
            return;
        if (std::isfinite(n))
            j = Json::integer(int(std::clamp(std::floor(n + .5), 1., double(high))));
    };
    for (string key : {"period", "previousPeriod"})
        if (args.find(key)) {
            auto &p = args[key];
            Json &v = p.is_object() && p.find("period") ? p["period"] : p;
            if (v.is_string()) {
                string s = token(v.sval);
                for (string unit : {"WEEK", "MONTH", "QUARTER", "YEAR"}) {
                    if (s == unit || s == "CURRENT_" + unit)
                        s = "THIS_" + unit;
                    if (s == "PREV_" + unit || s == "PREVIOUS_" + unit)
                        s = "LAST_" + unit;
                }
                v = Json::str(s);
            }
            if (p.find("days"))
                clamp(p["days"], 366);
        }
    if (tool == "FIND_TRANSACTIONS" && args.find("limit"))
        clamp(args["limit"], 8);
    static const map<string, string> aliases = {
        {"CATEGORIES", "CATEGORY"}, {"MERCHANTS", "MERCHANT"}, {"SHOPS", "MERCHANT"},   {"SHOP", "MERCHANT"},
        {"ACCOUNTS", "ACCOUNT"},    {"TAGS", "TAG"},           {"SPENDING", "EXPENSE"}, {"EXPENSES", "EXPENSE"},
        {"EARNINGS", "INCOME"},     {"REVENUE", "INCOME"}};
    for (string key : {"kind", "groupBy"})
        if (field(args, key).is_string()) {
            auto v = token(args.at(key).sval);
            args[key] = Json::str(aliases.count(v) ? aliases.at(v) : v);
        }
    for (string key : {"price", "target", "monthly", "months"})
        if (field(args, key).is_string()) {
            auto amount = parse_amount(args.at(key).sval);
            if (std::isfinite(amount))
                args[key] = number(amount);
        }
    if (field(args, "months").is_number()) {
        auto d = args.at("months").dval;
        if (d >= 1 && d <= 1200 && std::floor(d) == d)
            args["months"] = Json::integer(int(d));
    }
    return args;
}
inline bool starts_word(const string &s, const string &w) {
    return s.find(w) == 0 &&
           (s.size() == w.size() || (!std::isalpha((unsigned char)s[w.size()]) && (unsigned char)s[w.size()] < 128));
}
inline bool includes_word(const string &s, const string &w) {
    for (auto pos = s.find(w); pos != string::npos; pos = s.find(w, pos + 1))
        if ((!pos || (!std::isalpha((unsigned char)s[pos - 1]) && (unsigned char)s[pos - 1] < 128)) &&
            starts_word(s.substr(pos), w))
            return true;
    return false;
}
inline bool supported(const RequestContext &ctx, const string &tool, const Json &a) {
    if (tool != "SAVINGS_PLAN" && tool != "MONEY_CHECK")
        return true;
    if (!a.is_object())
        return true;
    bool saving = tool == "SAVINGS_PLAN";
    string q = utf8_casefold(ctx.question), base = token(ctx.baseCurrency);
    for (size_t pos = 0; (pos = q.find("/ ", pos)) != string::npos;)
        q.erase(pos + 1, 1);
    auto contains = [&](std::initializer_list<string> list) {
        for (auto &w : list)
            if (includes_word(q, w))
                return true;
        return false;
    };
    if (q.find_first_of("0123456789") != string::npos && (base.size() != 3 || contains({"per week",
                                                                                        "per year",
                                                                                        "per day",
                                                                                        "every week",
                                                                                        "every year",
                                                                                        "each week",
                                                                                        "each year",
                                                                                        "per quarter",
                                                                                        "every day",
                                                                                        "each day",
                                                                                        "/year",
                                                                                        "/week",
                                                                                        "/day",
                                                                                        "/quarter",
                                                                                        "daily",
                                                                                        "weekly",
                                                                                        "yearly",
                                                                                        "annually",
                                                                                        "annual",
                                                                                        "quarterly",
                                                                                        "fortnightly",
                                                                                        "biweekly",
                                                                                        "every other month",
                                                                                        "щотижня",
                                                                                        "щороку",
                                                                                        "щодня",
                                                                                        "wöchentlich",
                                                                                        "jährlich",
                                                                                        "täglich",
                                                                                        "par an",
                                                                                        "hebdomadaire",
                                                                                        "anual",
                                                                                        "semanal",
                                                                                        "diario",
                                                                                        "diaria",
                                                                                        "trimestral",
                                                                                        "anualmente",
                                                                                        "por semana",
                                                                                        "a la semana",
                                                                                        "al año",
                                                                                        "par semaine",
                                                                                        "par jour",
                                                                                        "trimestriel",
                                                                                        "annuel",
                                                                                        "quotidien",
                                                                                        "на тиждень",
                                                                                        "на рік",
                                                                                        "на день",
                                                                                        "щокварталу",
                                                                                        "щотижневий",
                                                                                        "щорічний",
                                                                                        "щоденний",
                                                                                        "щоквартальний",
                                                                                        "pro woche",
                                                                                        "pro quartal",
                                                                                        "pro jahr",
                                                                                        "tägliche",
                                                                                        "jährliche",
                                                                                        "vierteljährliche",
                                                                                        "wöchentliche"})))
        return false;
    if (saving && contains({"year", "years",  "weeks", "week",     "day",   "days",   "quarter", "quarters", "yr",
                            "wk",   "роки",   "рік",   "років",    "днів",  "тижнів", "jahre",   "jahr",     "jahren",
                            "tage", "wochen", "ans",   "semaines", "jours", "años",   "semanas", "días"}))
        return false;
    map<string, string> units = {{"€", "EUR"},       {"$", "USD"},       {"us$", "USD"},     {"ca$", "CAD"},
                                 {"£", "GBP"},       {"₴", "UAH"},       {"грн", "UAH"},     {"¥", "JPY"},
                                 {"dollar", "USD"},  {"dollars", "USD"}, {"buck", "USD"},    {"bucks", "USD"},
                                 {"pound", "GBP"},   {"pounds", "GBP"},  {"euro", "EUR"},    {"euros", "EUR"},
                                 {"євро", "EUR"},    {"гривень", "UAH"}, {"гривні", "UAH"},  {"доларів", "USD"},
                                 {"franken", "CHF"}, {"dólares", "USD"}, {"dolares", "USD"}, {"libras", "GBP"},
                                 {"yen", "JPY"},     {"yens", "JPY"},    {"гривня", "UAH"},  {"гривню", "UAH"},
                                 {"долари", "USD"},  {"долар", "USD"},   {"єни", "JPY"},     {"фунтів", "GBP"}};
    for (string code : {"USD", "EUR", "GBP", "JPY", "UAH", "CAD", "AUD", "CHF", "PLN", "CNY", "INR", "NZD", "SEK",
                        "CZK", "MXN", base.c_str()})
        units[utf8_casefold(code)] = code;
    if (!ctx.baseCurrencySymbol.empty())
        units[utf8_casefold(ctx.baseCurrencySymbol)] = base;
    vector<string> monthly = {"a month",   "per month",   "each month",  "every month", "monthly",   "/month",
                              "pro monat", "im monat",    "jeden monat", "monatlich",   "на місяць", "щомісяця",
                              "par mois",  "chaque mois", "al mes",      "por mes",     "cada mes",  "mensual",
                              "mensuel",   "mensuelle",   "monatliche",  "щомісячний",  "/monat",    "/місяць",
                              "/міс",      "/mois",       "/mes"};
    auto at_edge = [](const string &text, const string &word, bool before) {
        if (before)
            return text.size() >= word.size() && text.substr(text.size() - word.size()) == word;
        return starts_word(text, word);
    };
    map<string, double> values;
    size_t count = 0;
    for (size_t i = 0; i < q.size();) {
        if (!std::isdigit((unsigned char)q[i])) {
            ++i;
            continue;
        }
        size_t start = i++;
        while (i < q.size()) {
            if (std::isdigit((unsigned char)q[i])) {
                ++i;
                continue;
            }
            if ((q[i] == '.' || q[i] == ',' || q[i] == '\'' ||
                 (q[i] == ' ' && i + 3 < q.size() && std::isdigit((unsigned char)q[i + 2]) &&
                  std::isdigit((unsigned char)q[i + 3]))) &&
                i + 1 < q.size() && std::isdigit((unsigned char)q[i + 1])) {
                ++i;
                continue;
            }
            break;
        }
        double value = parse_amount(q.substr(start, i - start));
        string before = trim(q.substr(0, start)), after = trim(q.substr(i)), prefix, suffix;
        for (auto &[unit, code] : units) {
            if (unit.size() > prefix.size() && at_edge(before, unit, true))
                prefix = unit;
            if (unit.size() > suffix.size() && at_edge(after, unit, false))
                suffix = unit;
        }
        if (prefix.empty() && suffix.empty() && start >= 2 && start <= ctx.question.size()) {
            size_t p = start;
            while (p > 0 && std::isupper((unsigned char)ctx.question[p - 1]))
                --p;
            if (start - p >= 2 && (p == 0 || !std::isalnum((unsigned char)ctx.question[p - 1])))
                continue;
        }
        if (!prefix.empty() && !suffix.empty())
            return false;
        string unit = prefix + suffix;
        if (!unit.empty() && units[unit] != base)
            return false;
        bool punctuation =
            start > prefix.size() && (q[start - prefix.size() - 1] == '.' || q[start - prefix.size() - 1] == ',');
        before = trim(before.substr(0, before.size() - prefix.size()));
        bool dash = before.size() >= 2 && before.substr(before.size() - 2) == " -";
        after = trim(after.substr(suffix.size()));
        bool separator = dash && start > prefix.size() && q[start - prefix.size() - 1] == ' ' && before.size() > 2 &&
                         std::isalpha((unsigned char)before[before.size() - 3]);
        if (!std::isfinite(value) || punctuation ||
            (!before.empty() && !separator && string("-+").find(before.back()) != string::npos) ||
            at_edge(before, "−", true) || after.find('%') == 0)
            return false;
        if (!saving && (starts_word(after, "a week") || starts_word(after, "a year") || starts_word(after, "a day")))
            return false;
        for (string qualifier : {"canad", "australian", "new zealand", "hong kong", "singapore", "egyptian", "egipci",
                                 "канад", "австралі", "cfa"})
            if (after.find(qualifier) == 0)
                return false;
        if (after.size() >= 3 && i < ctx.question.size()) {
            auto rest = trim(ctx.question.substr(i));
            if (!suffix.empty() && rest.size() >= suffix.size())
                rest = trim(rest.substr(suffix.size()));
            if (!rest.empty() && rest[0] == '(')
                rest.erase(0, 1);
            if (rest.size() >= 3 && (rest.size() == 3 || !std::isalpha((unsigned char)rest[3])) &&
                std::all_of(rest.begin(), rest.begin() + 3, [](unsigned char c) { return std::isupper(c); }) &&
                rest.substr(0, 3) != base)
                return false;
        }
        if (!after.empty() && after[0] == '-')
            after = trim(after.substr(1));
        for (string word : {"k", "m", "b", "thousand", "million", "billion", "grand", "thousands", "millions", "тис",
                            "млн", "mil", "mille"})
            if (starts_word(after, word))
                return false;
        bool months = false, per = false;
        for (string word :
             {"months", "month", "monat", "monate", "monaten", "місяців", "місяць", "місяці", "mois", "mes", "meses"})
            if (unit.empty() && starts_word(after, word))
                months = true;
        for (auto &w : monthly)
            if (at_edge(before, w, true) || at_edge(after, w, false))
                per = true;
        if (months && !saving)
            for (string term : {"for", "over", "für", "über", "протягом", "на", "pendant", "sur", "durante", "por", "a",
                                "every", "each", "кожні", "раз на"})
                if (at_edge(before, term, true))
                    return false;
        if (!months && unit.empty()) {
            bool money = false;
            for (string word : {"afford", "cost", "costs", "save", "saving", "target", "price", "sparen", "preis",
                                "заощадити", "накопичити", "ahorrar", "épargner"})
                money |= at_edge(before, word, true);
            if (!money || (!per && after.find_first_not_of("?.!") != string::npos))
                return false;
        }
        string key = months ? "months" : per ? "monthly" : "amount";
        if (values.count(key))
            return false;
        values[key] = value;
        ++count;
    }
    bool phrase = false;
    for (auto &w : monthly)
        phrase |= includes_word(q, w);
    if (phrase && count == 1 && values.count("amount")) {
        values["monthly"] = values["amount"];
        values.erase("amount");
    }
    if (count && phrase && !values.count("monthly") && (!saving || !values.count("months")))
        return false;
    auto same = [&](string key, string value) {
        return values.count(value) ? field(a, key).is_number() && a.at(key).dval == values[value] : !a.find(key);
    };
    if (!saving)
        return values.count("monthly") ? count == 1 && !a.find("price") : same("price", "amount");
    if (!values.count("months") &&
        contains({"by", "before", "next month", "bis", "avant", "hasta", "до", "para agosto", "para el próximo mes"}) &&
        !contains({"by saving", "by putting away", "how many months", "bis ich", "bis wir"}))
        return false;
    return values.count("amount") && same("target", "amount") && same("monthly", "monthly") && same("months", "months");
}
}
}
