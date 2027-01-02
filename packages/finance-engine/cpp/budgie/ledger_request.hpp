#pragma once
#include "budgie/ledger_household.hpp"

namespace budgie {
struct RequestContext {
    std::string question, baseCurrency, baseCurrencySymbol, clock;
    Json insight = {};
    bool direct = false;
    std::vector<std::string> currency_units = {};
};
inline RequestContext request_context_from_json(const Json &j) {
    RequestContext result{
        j.at("question").sval, j.at("baseCurrency").sval,   ledger::field(j, "baseCurrencySymbol").sval,
        j.at("clock").sval,    ledger::field(j, "insight"), ledger::field(j, "direct").bval};
    for (const auto &unit : ledger::field(j, "currencyUnits").aval)
        if (!unit.sval.empty())
            result.currency_units.push_back(unit.sval);
    return result;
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
    size_t pos = 0;
    uint32_t cp;
    bool separator = false;
    s = trim(s);
    while (utf8_next(s, pos, cp)) {
        if (cp == '-' || is_unicode_space(cp)) {
            if (!separator)
                result += '_';
            separator = true;
            continue;
        }
        separator = false;
        if (cp < 128)
            result += char(std::toupper(cp));
        else if (cp == 0x131 || cp == 0x17f)
            result += cp == 0x131 ? 'I' : 'S';
        else if (cp == 0xdf || cp == 0x1df95)
            result += "SS";
        else if (cp >= 0xfb00 && cp <= 0xfb06) {
            static constexpr const char *ligatures[] = {"FF", "FI", "FL", "FFI", "FFL", "ST", "ST"};
            result += ligatures[cp - 0xfb00];
        } else
            utf8_append(result, cp);
    }
    return result;
}
inline bool currency_letter(uint32_t cp) {
    return (cp >= 'a' && cp <= 'z') || (cp >= 'A' && cp <= 'Z') || cp == 0x17f || cp == 0x212a;
}
inline bool currency_sign(uint32_t cp) {
    static constexpr uint32_t boundaries[] = {
        36, 37, 162, 166, 1423, 1424, 1547, 1548, 2046, 2048, 2546, 2548, 2555, 2556, 2801, 2802, 3065, 3066, 3647,
        3648, 6107, 6108, 8352, 8386, 43064, 43065, 65020, 65021, 65129, 65130, 65284, 65285, 65504, 65506, 65509,
        65511, 73693, 73697, 123647, 123648, 126128, 126129
    };
    return in_unicode_ranges(cp, boundaries);
}

inline bool dash_punctuation(uint32_t cp) {
    return cp == 0x2d || cp == 0x58a || cp == 0x5be || cp == 0x1400 || cp == 0x1806 || (cp >= 0x2010 && cp <= 0x2015) ||
           cp == 0x2e17 || cp == 0x2e1a || cp == 0x2e3a || cp == 0x2e3b || cp == 0x2e40 || cp == 0x2e5d ||
           cp == 0x301c || cp == 0x3030 || cp == 0x30a0 || cp == 0xfe31 || cp == 0xfe32 || cp == 0xfe58 ||
           cp == 0xfe63 || cp == 0xff0d || cp == 0x10d6e || cp == 0x10ead;
}
inline string clean_spacing(const string &value, bool normalize_minus = true) {
    string result;
    size_t i = 0;
    uint32_t cp;
    while (utf8_next(value, i, cp)) {
        if (is_unicode_space(cp)) {
            bool between_digits = !result.empty() && std::isdigit((unsigned char)result.back()) && i < value.size() &&
                                  std::isdigit((unsigned char)value[i]);
            cp = between_digits && !is_space_separator(cp) ? '\t' : ' ';
        }
        utf8_append(result, cp == 0x2019 ? '\'' : normalize_minus && cp == 0x2212 ? '-' : cp);
    }
    return result;
}
inline double parse_amount(const string &value, bool currency = false) {
    auto s = clean_spacing(value);
    if (currency) {
        size_t first = 0;
        uint32_t cp;
        if (utf8_next(s, first, cp) && currency_sign(cp))
            s = trim(s.substr(first));
        auto last = s.size();
        while (last && (s[--last] & 0xc0) == 0x80) {
        }
        size_t end = last;
        if (utf8_next(s, end, cp) && currency_sign(cp))
            s = trim(s.substr(0, last));
    }
    const size_t start = !s.empty() && (s[0] == '-' || s[0] == '+');
    auto separator = s.find_first_not_of("0123456789", start);
    if (separator == start || s.size() == start)
        return NAN;
    auto digits = s.substr(0, separator);
    if (separator != string::npos) {
        char group = s[separator];
        bool spaced = group == ' ' || group == '\'';
        if (!spaced && group != '.' && group != ',')
            return NAN;
        const auto first = separator;
        if (separator - start <= 3 && s[start] != '0') {
            while (separator < s.size() &&
                   (s[separator] == group || (spaced && (s[separator] == ' ' || s[separator] == '\'')))) {
                auto end = s.find_first_not_of("0123456789", separator + 1);
                if ((end == string::npos ? s.size() : end) - separator != 4)
                    break;
                digits += s.substr(separator + 1, 3);
                separator += 4;
            }
        }
        if (separator < s.size()) {
            if ((s[separator] != '.' && s[separator] != ',') || (first != separator && s[separator] == group) ||
                separator + 1 == s.size() || s.find_first_not_of("0123456789", separator + 1) != string::npos)
                return NAN;
            digits += "." + s.substr(separator + 1);
        }
    }
    auto integer = digits;
    if (auto pos = integer.find('.'); pos != string::npos)
        integer.erase(pos, 1);
    if (std::abs(std::strtod(integer.c_str(), nullptr)) > 9007199254740991.)
        return NAN;
    return std::strtod(digits.c_str(), nullptr);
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
            auto amount = parse_amount(args.at(key).sval, key != "months");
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
inline bool letter_at(const string &s, size_t pos) {
    uint32_t cp = 0;
    return utf8_next(s, pos, cp) && is_unicode_letter(cp);
}
inline bool letter_before(const string &s, size_t pos) {
    if (!pos)
        return false;
    while (pos && (s[--pos] & 0xc0) == 0x80) {
    }
    return letter_at(s, pos);
}
inline bool starts_word(const string &s, const string &w) {
    return s.compare(0, w.size(), w) == 0 && !letter_at(s, w.size());
}
inline bool ends_word(const string &s, const string &w) {
    return s.size() >= w.size() && s.compare(s.size() - w.size(), w.size(), w) == 0 &&
           !letter_before(s, s.size() - w.size());
}
using Terms = vector<string>;
inline bool starts_any(const string &s, const Terms &words) {
    return std::any_of(words.begin(), words.end(), [&](const auto &word) { return starts_word(s, word); });
}
inline bool ends_any(const string &s, const Terms &words) {
    return std::any_of(words.begin(), words.end(), [&](const auto &word) { return ends_word(s, word); });
}
inline bool remove_phrases(string &s, const Terms &words) {
    bool found = false;
    for (const auto &word : words)
        for (size_t p = 0; (p = s.find(word, p)) != string::npos; ++p)
            if (!letter_before(s, p) && !letter_at(s, p + word.size())) {
                s.replace(p, word.size(), " ");
                found = true;
            }
    return found;
}
inline bool supported(const RequestContext &ctx, const string &tool, const Json &a) {
    const bool saving = tool == "SAVINGS_PLAN";
    if ((!saving && tool != "MONEY_CHECK") || !a.is_object())
        return true;
    const auto base = token(ctx.baseCurrency);
    auto original = clean_spacing(ctx.question, false);
    for (size_t pos = 0; (pos = original.find('/', pos)) != string::npos; ++pos) {
        while (pos + 1 < original.size() && original[pos + 1] == ' ')
            original.erase(pos + 1, 1);
        if (pos && original[pos - 1] != ' ')
            original.insert(pos++, 1, ' ');
    }
    const auto q = utf8_lower(original);
    if (q.find_first_of("0123456789") == string::npos)
        return !saving && !a.find("price");
    if (base.size() != 3 || base.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZ") != string::npos)
        return false;
    static const Terms months = {"month",  "months",  "monat", "monate", "monaten", "місяць",
                                 "місяці", "місяців", "mois",  "mes",    "meses"};
    Terms monthly = {"a month",        "per month",   "each month",  "every month",   "monthly",      "/month",
                     "im monat",       "pro monat",   "jeden monat", "monatlich",     "monatliche",   "monatlichen",
                     "monatlichem",    "monatlicher", "monatliches", "/monat",        "на місяць",    "щомісяця",
                     "кожного місяця", "/місяць",     "/міс",        "par mois",      "chaque mois",  "mensuel",
                     "mensuels",       "mensuelle",   "mensuelles",  "mensuellement", "/mois",        "al mes",
                     "por mes",        "cada mes",    "mensual",     "mensuales",     "mensualmente", "/mes"};
    static const Terms money = {"afford",     "cost",      "costs",      "price",  "save",      "saving",    "target",
                                "leisten",    "kostet",    "preis",      "sparen", "sparziel",  "дозволити", "коштує",
                                "ціна",       "заощадити", "накопичити", "payer",  "permettre", "prix",      "épargner",
                                "économiser", "permitir",  "permitirme", "cuesta", "precio",    "ahorrar"};
    static const Terms scale = {"k",         "m",         "b",          "bn",      "mn",       "mm",        "mln",
                                "mill",      "thousand",  "thousands",  "million", "millions", "billion",   "billions",
                                "trillion",  "trillions", "grand",      "tsd",     "mio",      "mrd",       "tausend",
                                "millionen", "milliarde", "milliarden", "к",       "тис",      "тисяч",     "тисяча",
                                "тисячі",    "млн",       "млрд",       "мільйон", "мільйони", "мільйонів", "мільярд",
                                "мільярди",  "мільярдів", "md",         "mds",     "mille",    "milliard",  "milliards",
                                "mil",       "millón",    "millones",   "billón",  "billones"};
    static const Terms terms = {"for",  "over", "für",     "über", "на",   "протягом", "упродовж", "впродовж",
                                "pour", "sur",  "pendant", "a",    "para", "por",      "durante",  "a lo largo de"};
    static const Terms periods = {
        "year",      "years",     "week",       "weeks",    "day",   "days",   "quarter", "quarters", "yr",
        "wk",        "jahr",      "jahre",      "jahren",   "woche", "wochen", "tag",     "tage",     "tagen",
        "quartal",   "quartale",  "quartalen",  "quartals", "рік",   "роки",   "років",   "року",     "тиждень",
        "тижні",     "тижнів",    "тижня",      "день",     "дні",   "днів",   "дня",     "квартал",  "квартали",
        "кварталів", "кварталу",  "un an",      "ans",      "année", "années", "semaine", "semaines", "jour",
        "jours",     "trimestre", "trimestres", "año",      "años",  "semana", "semanas", "día",      "días"};
    static const Terms rates = {"per", "pro", "je", "im", "am", "in der", "на", "за", "par", "al", "a la", "por"};
    static const Terms intervals = {"every",  "each",     "alle",       "jede",   "jeden",   "jedem",
                                    "jedes",  "кожні",    "кожних",     "кожен",  "кожного", "кожний",
                                    "раз на", "tous les", "toutes les", "chaque", "cada"};
    static const Terms recurrence = {"daily",
                                     "weekly",
                                     "biweekly",
                                     "bi-weekly",
                                     "fortnightly",
                                     "yearly",
                                     "annual",
                                     "annually",
                                     "per annum",
                                     "quarterly",
                                     "quartalsweise",
                                     "щодня",
                                     "щотижня",
                                     "щороку",
                                     "щорічно",
                                     "щокварталу",
                                     "par an",
                                     "chaque an",
                                     "/an",
                                     "hebdomadaire",
                                     "hebdomadaires",
                                     "annuel",
                                     "annuels",
                                     "annuelle",
                                     "annuelles",
                                     "annuellement",
                                     "trimestriel",
                                     "trimestriels",
                                     "trimestrielle",
                                     "trimestrielles",
                                     "trimestriellement",
                                     "quotidien",
                                     "quotidiens",
                                     "quotidienne",
                                     "quotidiennes",
                                     "quotidiennement",
                                     "un mois sur deux",
                                     "diario",
                                     "diaria",
                                     "diarios",
                                     "diarias",
                                     "diariamente",
                                     "semanal",
                                     "semanales",
                                     "semanalmente",
                                     "anual",
                                     "anuales",
                                     "anualmente",
                                     "trimestral",
                                     "trimestrales",
                                     "trimestralmente",
                                     "mes por medio",
                                     "un mes sí y otro no"};
    static const Terms foreign = {
        "canadian",     "australian",   "new zealand",    "hong kong",   "singapore", "taiwanese",   "egyptian",
        "lebanese",     "syrian",       "sudanese",       "cfa",         "kanadisch", "australisch", "neuseeländisch",
        "hongkong",     "singapur",     "ägyptisch",      "libanesisch", "syrisch",   "sudanesisch", "канад",
        "австралі",     "новозеланд",   "нової зеландії", "гонконг",     "сінгапур",  "тайван",      "єгип",
        "ліван",        "сирій",        "сирії",          "судан",       "canadien",  "australien",  "néo-zélandais",
        "de hong kong", "de singapour", "de singapur",    "taïwanais",   "égyptien",  "libanais",    "syrien",
        "soudanais",    "canadiense",   "neozeland",      "taiwanés",    "egipci",    "libanés",     "siri",
        "sudanes"};
    string rest = q;
    if (remove_phrases(rest, recurrence))
        return false;
    for (size_t i = 0; i < q.size(); ++i) {
        if (letter_before(q, i) || !letter_at(q, i))
            continue;
        auto after = q.substr(i);
        const string prefix = "щомісячн";
        if (after.find(prefix) == 0 && letter_at(after, prefix.size())) {
            auto end = prefix.size();
            uint32_t cp;
            while (letter_at(after, end))
                utf8_next(after, end, cp);
            monthly.push_back(after.substr(0, end));
        }
        for (auto prefix : {"jährlich", "vierteljährlich", "wöchentlich", "täglich", "щоденн", "щотижнев", "щорічн",
                            "щоквартальн", "квартальн"})
            if (after.find(prefix) == 0)
                return false;
        bool duration = starts_any(after, periods);
        if (!duration && !starts_any(after, months))
            continue;
        auto before = trim(q.substr(0, i));
        if (duration && (saving || ends_any(before, rates) || ends_any(before, intervals) || ends_word(before, "/")))
            return false;
        if (!saving &&
            starts_any(after, {"year", "years", "week", "weeks", "day", "days", "quarter", "quarters", "yr", "wk"}) &&
            ends_word(before, "a") && before.find_first_of("0123456789") != string::npos)
            return false;
        if (!before.empty() && before.back() == '.')
            before.pop_back();
        auto space = before.rfind(' ');
        if (space != string::npos) {
            auto word = before.substr(space + 1);
            auto earlier = trim(before.substr(0, space));
            if (ends_any(earlier, intervals) && (letter_at(word, 0) || std::isdigit((unsigned char)word[0])))
                return false;
            if (!saving && !duration && !word.empty() && ends_any(earlier, terms) &&
                word.find_first_not_of("0123456789") == string::npos)
                return false;
        }
    }
    const bool phrase = remove_phrases(rest, monthly);
    static const std::set<string> codes = {
        "UAH", "USD", "EUR", "GBP", "JPY", "CHF", "CNY", "AED", "AFN", "ALL", "AMD", "AOA", "ARS", "AUD", "AZN",
        "BDT", "BGN", "BHD", "BIF", "BND", "BOB", "BRL", "BWP", "BYN", "CAD", "CDF", "CLP", "COP", "CRC", "CUP",
        "CZK", "DJF", "DKK", "DOP", "DZD", "EGP", "ETB", "GEL", "GHS", "GMD", "GNF", "HKD", "HRK", "HUF", "IDR",
        "ILS", "INR", "IQD", "IRR", "ISK", "JOD", "KES", "KGS", "KHR", "KPW", "KRW", "KWD", "KZT", "LAK", "LBP",
        "LKR", "LYD", "MAD", "MDL", "MGA", "MKD", "MNT", "MRO", "MUR", "MVR", "MWK", "MXN", "MYR", "MZN", "NAD",
        "NGN", "NIO", "NOK", "NPR", "NZD", "OMR", "PEN", "PHP", "PKR", "PLN", "PYG", "QAR", "RON", "RSD", "SAR",
        "SCR", "SDG", "SEK", "SGD", "SLL", "SOS", "SRD", "SYP", "SZL", "THB", "TJS", "TMT", "TND", "TRY", "TWD",
        "TZS", "UGX", "UYU", "UZS", "VEF", "VND", "XAF", "XDR", "XOF", "YER", "ZAR", "ZMK"};
    static const map<string, string> nouns = {
        {"dollar", "USD"}, {"dollars", "USD"}, {"buck", "USD"},    {"bucks", "USD"},  {"pound", "GBP"},
        {"pounds", "GBP"}, {"yen", "JPY"},     {"franken", "CHF"}, {"pfund", "GBP"},  {"долар", "USD"},
        {"долари", "USD"}, {"доларів", "USD"}, {"гривня", "UAH"},  {"гривні", "UAH"}, {"гривень", "UAH"},
        {"гривню", "UAH"}, {"фунт", "GBP"},    {"фунти", "GBP"},   {"фунтів", "GBP"}, {"єна", "JPY"},
        {"єни", "JPY"},    {"єн", "JPY"},      {"yens", "JPY"},    {"dólar", "USD"},  {"dólares", "USD"},
        {"dolar", "USD"},  {"dolares", "USD"}, {"libra", "GBP"},   {"libras", "GBP"}, {"yenes", "JPY"}};
    auto units = nouns;
    units.insert({{"€", "EUR"},
                  {"$", "USD"},
                  {"us$", "USD"},
                  {"ca$", "CAD"},
                  {"£", "GBP"},
                  {"₴", "UAH"},
                  {"грн", "UAH"},
                  {"¥", "JPY"}});
    if (ctx.currency_units.empty())
        units.insert({{"euro", "EUR"}, {"euros", "EUR"}, {"євро", "EUR"}});
    for (const auto &unit : ctx.currency_units)
        units.emplace(utf8_lower(clean_spacing(unit)), base);
    if (!ctx.baseCurrencySymbol.empty() && !codes.count(token(ctx.baseCurrencySymbol)))
        units[utf8_lower(trim(ctx.baseCurrencySymbol))] = base;
    auto match_unit = [&](const string &text, bool before) {
        string match;
        const auto lower = utf8_lower(text);
        auto consider = [&](const string &unit) {
            if (unit.size() > match.size() && (before ? ends_word(lower, unit) : starts_word(lower, unit)))
                match = unit;
        };
        for (auto &[unit, code] : units)
            consider(unit);
        if (text.size() >= 3) {
            auto code = text.substr(before ? text.size() - 3 : 0, 3);
            if (codes.count(token(code)))
                consider(utf8_lower(code));
        }
        auto first = before && text.size() > 13 ? text.size() - 13 : 0;
        for (auto start = first; start < text.size() && (before || !start); ++start) {
            if ((text[start] & 0xc0) == 0x80 || (before && letter_before(text, start)))
                continue;
            size_t pos = start;
            uint32_t cp;
            for (int count = 0; count <= 3 && utf8_next(text, pos, cp); ++count) {
                if (currency_letter(cp))
                    continue;
                if (currency_sign(cp) && (!before || pos == text.size())) {
                    auto unit = utf8_lower(text.substr(start, pos - start));
                    if (unit.size() > match.size())
                        match = unit;
                }
                break;
            }
        }
        if (match.empty())
            return match;
        const auto boundary = before ? lower.size() - match.size() : match.size();
        size_t pos = 0, bytes = 0;
        uint32_t cp;
        while (bytes < boundary && pos < text.size()) {
            const auto start = pos;
            utf8_next(text, pos, cp);
            bytes += utf8_lower(std::string_view(text).substr(start, pos - start)).size();
        }
        return before ? text.substr(pos) : text.substr(0, pos);
    };
    map<string, double> values;
    size_t consumed = 0;
    for (size_t i = 0; i < original.size();) {
        auto digit = [&](size_t pos) { return pos < original.size() && std::isdigit((unsigned char)original[pos]); };
        if (!digit(i)) {
            ++i;
            continue;
        }
        size_t start = i++;
        while (i < original.size() &&
               (digit(i) || (digit(i + 1) && (original[i] == ',' || original[i] == '.' || original[i] == '\'' ||
                                              (original[i] == ' ' && digit(i + 2) && digit(i + 3) && !digit(i + 4))))))
            ++i;
        const auto value = parse_amount(original.substr(start, i - start));
        auto left = original.substr(0, start);
        auto right = original.substr(i);
        auto prefix = match_unit(trim(left.substr(consumed)), true), suffix = match_unit(trim(right), false);
        if (prefix.empty() && suffix.empty()) {
            size_t p = start, capitals = 0;
            while (p) {
                size_t previous = p;
                while (previous && (original[--previous] & 0xc0) == 0x80) {
                }
                auto next = previous;
                uint32_t cp;
                if (!utf8_next(original, next, cp) || !is_unicode_uppercase(cp))
                    break;
                ++capitals;
                p = previous;
            }
            if (capitals >= 2 && !letter_before(original, p) && !(p && digit(p - 1)))
                continue;
        }
        if (!prefix.empty() && !suffix.empty() &&
            !(suffix == "pen" || suffix == "gel" || suffix == "all" || suffix == "cup"))
            return false;
        if (!prefix.empty())
            left.resize(left.find_last_not_of(' ') + 1 - prefix.size());
        if (!suffix.empty()) {
            i = original.find_first_not_of(' ', i) + suffix.size();
            right = original.substr(i);
        }
        consumed = i;
        const auto unit = utf8_lower(prefix.empty() ? suffix : prefix);
        auto before = utf8_lower(trim(left)), after = utf8_lower(trim(right));
        if (!std::isfinite(value) || (!left.empty() && (left.back() == '.' || left.back() == ',')) ||
            (!after.empty() && after[0] == '%'))
            return false;
        if (before.size() >= 3 && before.compare(before.size() - 3, 3, "−") == 0)
            return false;
        if (!before.empty() && (before.back() == '+' || before.back() == '-')) {
            if (before.size() < 3 || before.back() != '-' || before[before.size() - 2] != ' ' ||
                !letter_before(before, before.size() - 2) || left.back() != ' ' ||
                ends_any(trim(before.substr(0, before.size() - 1)), money))
                return false;
        }
        size_t scale_start = 0;
        uint32_t separator;
        bool dash = utf8_next(after, scale_start, separator) && dash_punctuation(separator);
        if (starts_any(dash ? trim(after.substr(scale_start)) : after, scale))
            return false;
        if (!unit.empty()) {
            if ((units.count(unit) ? units.at(unit) : token(unit)) != base)
                return false;
            auto qualified = trim(right);
            if (!qualified.empty() && qualified[0] == '(')
                qualified.erase(0, 1);
            auto code = qualified.substr(0, 3);
            if (codes.count(code) && code != base && !letter_at(qualified, 3))
                return false;
            if (nouns.count(unit) && (suffix.empty() || std::any_of(foreign.begin(), foreign.end(),
                                                                    [&](const auto &w) { return after.find(w) == 0; })))
                return false;
        }
        bool count = unit.empty() && starts_any(after, months);
        if (!unit.empty() || count ||
            (ends_any(before, money) &&
             (starts_any(after, monthly) || after.find_first_not_of("?.!") == string::npos))) {
            string key = count                                                       ? "months"
                         : (starts_any(after, monthly) || ends_any(before, monthly)) ? "monthly"
                                                                                     : "amount";
            if (values.count(key))
                return false;
            values[key] = value;
        } else
            return false;
    }
    if (phrase && values.size() == 1 && values.count("amount")) {
        values["monthly"] = values.at("amount");
        values.erase("amount");
    }
    if (phrase && !values.count("monthly") && (!saving || !values.count("months")))
        return false;
    auto same = [&](const string &key, const string &value) {
        return values.count(value) ? field(a, key).is_number() && a.at(key).dval == values[value] : !a.find(key);
    };
    if (!saving)
        return values.count("monthly") ? values.size() == 1 && !a.find("price") : same("price", "amount");
    if (!values.count("months")) {
        remove_phrases(rest, {"how many months", "what month", "by saving", "by putting away", "wie viele monate",
                              "wie vielen monaten", "скільки місяців", "combien de mois", "cuántos meses"});
        for (string when : {"until ", "before "})
            for (string who : {"i", "we"})
                for (string verb : {"'ve saved", " have", " reach", " save", " can save"})
                    remove_phrases(rest, {when + who + verb});
        for (string term : {"bis ich ", "bis wir "}) {
            auto pos = rest.find(term);
            if (pos != string::npos) {
                size_t index = pos + term.size();
                uint32_t cp;
                if (utf8_next(rest, index, cp) && (currency_sign(cp) || (cp >= '0' && cp <= '9')))
                    rest.erase(pos, term.size());
            }
        }
        if (remove_phrases(rest, months) ||
            remove_phrases(rest, {"by", "before", "until", "next month", "bis", "до", "avant", "d'ici", "jusqu'à",
                                  "jusqu'en", "hasta", "antes de"}))
            return false;
        for (auto p = rest.find("para "); p != string::npos; p = rest.find("para ", p + 1)) {
            auto when = rest.substr(p + 5);
            if (when.find("el ") == 0 || when.find("la ") == 0)
                when.erase(0, 3);
            if (!letter_before(rest, p) &&
                ((!when.empty() && std::isdigit((unsigned char)when.front())) ||
                 starts_any(when, {"enero",  "febrero",   "marzo",      "abril",   "mayo",      "junio",
                                   "julio",  "agosto",    "septiembre", "octubre", "noviembre", "diciembre",
                                   "fin de", "final de",  "finales de", "mañana",  "hoy",       "lunes",
                                   "martes", "miércoles", "jueves",     "viernes", "sábado",    "domingo"})))
                return false;
        }
    }
    return values.count("amount") && same("target", "amount") && same("monthly", "monthly") && same("months", "months");
}
}
}
