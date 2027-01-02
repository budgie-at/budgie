#pragma once
#include "budgie/ledger_calendar.hpp"
#include "budgie/utf8.hpp"
#include <cctype>
#include <charconv>
#include <set>
#include <tuple>

namespace budgie {
struct Account {
    std::string name, type;
    int64_t balance_minor = 0;
    bool active = true, owned = true, in_net_worth = true;
    std::string currency = {}, debt_type = {}, key = name, unit = {};
    int64_t balance = balance_minor * 10000, outstanding = 0;
    double converted_outstanding = -1;
    bool searchable = true, ledger_only = false;
    double balance_rate = -1, ledger_rate = -1;
};
struct Split {
    std::string category;
    int64_t amount_minor = 0;
    double rate = 0;
    int64_t micro = 0, base = -1;
    std::string day = {}, account = {};
    bool missing_base = false;
};
struct Transaction {
    std::string id, date, kind, account, title, category;
    std::vector<std::string> tags;
    std::string mcc;
    int64_t amount_minor = 0, refund_minor = 0;
    std::vector<Split> splits = {};
    double rate = 0;
    std::string comment = {};
    int64_t time = 0;
    bool fee = false, purchase_fee = false, transfer_fee = false;
    std::vector<std::string> transfer_accounts = {};
    std::vector<Split> refunds = {};
};
struct Budget {
    std::string name, category;
    int64_t limit_minor = 0;
    std::map<std::string, int64_t> limits = {};
    bool paused = false;
    std::string start = {}, end = {}, tag = {};
    Json projection = {};
};
struct RecurringItem {
    std::string name;
    int64_t monthly_minor = 0;
    std::string due;
    bool active = true;
    std::string cadence = "MONTH";
    int interval = 1;
    std::string category = {}, end = {}, currency = {};
    int64_t amount_minor = 0;
    int64_t micro = 0;
    bool valued = true;
};
struct Household {
    std::string id, locale, as_of, currency;
    std::vector<Account> accounts;
    std::vector<Transaction> transactions;
    std::vector<Budget> budgets;
    std::vector<RecurringItem> recurring;
    std::map<std::string, double> rates = {};
    std::map<std::string, std::string> parents = {};
    std::string symbol = {};
    std::map<std::string, std::string> titles = {}, english = {};
    std::vector<std::string> categories = {}, tags = {};
    std::map<std::string, std::vector<std::string>> search_terms = {};
    Json forecast = {};
    bool show_cents = true, runway_crypto = false, round_half_even = false;
    double day_fraction = .5;
    std::vector<ledger::Date> runway_months = {};
    std::vector<std::pair<int, int64_t>> runway_calendar = {};
    std::string title(const std::string &key) const {
        auto it = titles.find(key);
        return it == titles.end() ? key : it->second;
    }
};
inline int64_t json_to_minor(const Json &number) { return std::llround(number.dval * 100); }
inline Household household_from_json(const Json &j) {
    using ledger::field;
    auto require = [](bool valid) {
        if (!valid)
            throw std::invalid_argument("Invalid finance household");
    };
    auto date = [&](const Json &value) {
        const auto day = ledger::Date::parse(value.sval);
        require(day.year >= 100 && day.year <= 9999);
        return value.sval;
    };
    auto exchange = [&](const Json &value) {
        require(value.is_null() || (value.is_number() && value.dval >= 0 && value.dval <= 1e12));
        return value.dval;
    };
    int64_t exposure = 0;
    auto track = [&](double magnitude, bool count = true) {
        require(magnitude <= 9007199254740991.);
        if (count) {
            exposure += int64_t(std::ceil(magnitude));
            require(exposure <= 1000000000000000000LL);
        }
    };
    auto magnitude = [&](const Json &value, double scale = 1.) {
        require(value.is_null() || value.is_int());
        return std::abs(value.dval) * scale;
    };
    auto money = [&](const Json &value, double scale = 1., bool count = true) {
        track(magnitude(value, scale), count);
        return value.ival;
    };
    Household h;
    h.id = field(j, "id").sval;
    h.locale = field(j, "locale").sval;
    h.as_of = date(field(j, "as_of"));
    h.currency = j.at("currency").sval;
    h.symbol = field(j, "symbol").sval;
    for (const auto &[currency, rate] : field(j, "rates").oval)
        h.rates[currency] = exchange(rate);
    auto fx = [&](const std::string &code) { return h.rates.count(code) ? std::max(1., h.rates.at(code)) : 1.; };
    std::map<std::string, double> account_rates;
    for (const auto &[child, parent] : field(j, "parents").oval)
        h.parents[child] = parent.sval;
    const auto enabled = [](const Json &a, const char *key) { return !a.find(key) || a.at(key).bval; };
    h.show_cents = enabled(j, "showCents");
    h.round_half_even = field(j, "roundHalfEven").bval;
    h.runway_crypto = field(j, "runwayCrypto").bval;
    for (const auto &month : field(j, "runwayMonths").aval) {
        auto first = ledger::Date::parse(month.sval + "-01");
        require(first.year >= 100 && first.year <= 9999);
        h.runway_months.push_back(first);
    }
    if (j.find("dayFraction"))
        h.day_fraction = j.at("dayFraction").dval;
    require(h.day_fraction >= 0 && h.day_fraction <= 1);
    for (const auto &change : field(j, "runwayCalendar").aval) {
        require(change.at("day").ival >= 0 && change.at("day").ival <= 1830 &&
                std::abs(change.at("elapsed").dval) < 2e11);
        h.runway_calendar.emplace_back(change.at("day").ival, change.at("elapsed").ival);
    }
    h.forecast = field(j, "forecast");
    for (const auto &item : h.forecast.aval) {
        date(field(item, "date"));
        money(field(item, "amount"));
    }
    const auto add_search_term = [&](const std::string &key, std::string term) {
        if (term.empty())
            return;
        for (auto &c : term)
            if (c >= 'A' && c <= 'Z')
                c += 'a' - 'A';
        h.search_terms[key].push_back(std::move(term));
    };
    for (const auto &c : field(j, "categories").aval) {
        const auto key = c.at("key").sval;
        h.titles[key] = c.at("name").sval;
        if (!field(c, "titleEn").sval.empty())
            h.english[key] = utf8_lower(c.at("titleEn").sval);
        add_search_term(key, field(c, "titleTags").sval);
        if (enabled(c, "searchable"))
            h.categories.push_back(key);
    }
    for (const auto &t : field(j, "tags").aval) {
        const auto key = t.at("key").sval;
        h.titles[key] = t.at("name").sval;
        add_search_term(key, field(t, "titleTags").sval);
        add_search_term(key, field(t, "titleEn").sval);
        if (enabled(t, "searchable"))
            h.tags.push_back(key);
    }
    for (const auto &a : field(j, "accounts").aval) {
        auto balanceRate = std::max(exchange(field(a, "balanceRate")), fx(field(a, "currency").sval));
        h.accounts.push_back({a.at("name").sval, utf8_casefold(a.at("type").sval),
                              money(field(a, "balance_minor"), 10000 * balanceRate), enabled(a, "active"),
                              enabled(a, "owned"), enabled(a, "in_net_worth"), field(a, "currency").sval,
                              field(a, "debt_type").sval});
        auto &account = h.accounts.back();
        account.key = a.find("key") ? a.at("key").sval : account.name;
        if (a.find("key"))
            h.titles[account.key] = account.name;
        account.balance =
            a.find("balance_micro") ? money(a.at("balance_micro"), balanceRate) : account.balance_minor * 10000;
        account.outstanding = a.find("outstanding") ? money(a.at("outstanding")) : std::abs(account.balance);
        if (const auto *converted = a.find("convertedOutstanding"); converted && !converted->is_null()) {
            require(converted->is_number() && converted->dval >= 0);
            track(converted->dval);
            account.converted_outstanding = converted->dval;
        }
        account.unit = field(a, "unit").sval;
        if (a.find("balanceRate"))
            account.balance_rate = a.at("balanceRate").dval;
        if (a.find("ledgerRate"))
            account.ledger_rate = exchange(a.at("ledgerRate"));
        require(account_rates.emplace(account.key, std::max(account.ledger_rate, fx(account.currency))).second);
        account.searchable = enabled(a, "searchable");
        account.ledger_only = field(a, "ledgerOnly").bval;
    }
    const auto split = [&](const Json &s, double rate) {
        auto account = field(s, "account").sval;
        rate = std::max(rate, exchange(field(s, "rate")));
        if (!account.empty()) {
            auto source = account_rates.find(account);
            require(source != account_rates.end());
            rate = std::max(rate, source->second);
        }
        const auto minor = field(s, "amount_minor");
        const auto micro = field(s, "amount_micro");
        const auto base = field(s, "base");
        require(minor.dval >= 0 && micro.dval >= 0);
        track(std::max({magnitude(minor, 10000 * rate), magnitude(micro, rate), magnitude(base)}));
        return Split{field(s, "category").sval,
                     minor.ival,
                     field(s, "rate").dval,
                     micro.ival,
                     base.is_number() ? base.ival : -1,
                     s.find("day") ? date(s.at("day")) : "",
                     account,
                     s.find("base") && base.is_null()};
    };
    for (const auto &t : field(j, "transactions").aval) {

        Transaction tx;
        tx.fee = field(t, "fee").bval;
        for (const auto &account : field(t, "transferAccounts").aval)
            tx.transfer_accounts.push_back(account.sval);
        tx.time = field(t, "time").ival;
        tx.id = field(t, "id").sval;
        tx.date = date(field(t, "date"));
        tx.kind = t.at("kind").sval;
        tx.purchase_fee = field(t, "parentKind").sval == "EXPENSE";
        tx.transfer_fee = field(t, "parentKind").sval == "TRANSFER";
        tx.account = t.at("account").sval;
        tx.title = field(t, "title").sval;
        tx.category = field(t, "category").sval;
        tx.mcc = field(t, "mcc").sval;
        tx.comment = field(t, "comment").sval;
        tx.rate = exchange(field(t, "rate"));
        auto account = account_rates.find(tx.account);
        auto rate = std::max(tx.rate, account == account_rates.end() ? 1. : account->second);
        tx.amount_minor = money(field(t, "amount_minor"), 10000 * rate, field(t, "splits").aval.empty());
        tx.refund_minor = money(field(t, "refund_minor"), 10000 * rate);
        require(tx.amount_minor >= 0 && tx.refund_minor >= 0);
        std::set<std::string_view> tags;
        for (const auto &tag : field(t, "tags").aval) {
            require(tag.is_string() && tags.insert(tag.sval).second);
            tx.tags.push_back(tag.sval);
        }
        for (const auto &s : field(t, "splits").aval)
            tx.splits.push_back(split(s, rate));
        for (const auto &s : field(t, "refunds").aval)
            tx.refunds.push_back(split(s, rate));
        h.transactions.push_back(std::move(tx));
    }
    for (const auto &b : field(j, "budgets").aval) {
        Budget budget{b.at("name").sval, field(b, "category").sval, money(field(b, "limit_minor"), 10000)};
        budget.projection = field(b, "projection");
        for (const auto &[name, limit] : field(b, "limits").oval)
            budget.limits[name] = money(limit, 10000);
        const auto &projection = budget.projection;
        if (projection.is_object()) {
            require(date(field(projection, "from")) <= date(field(projection, "to")));
            money(field(projection, "overallLimit"));
            money(field(projection, "otherLimit"));
            for (auto key : {"limits", "entries", "charges", "reservations"})
                for (const auto &row : field(projection, key).aval) {
                    money(field(row, "amount"));
                    if (row.find("day"))
                        date(row.at("day"));
                }
        }
        budget.paused = field(b, "paused").bval;
        budget.start = field(b, "start").sval;
        budget.end = field(b, "end").sval;
        if (!budget.end.empty())
            require(date(field(b, "start")) <= date(field(b, "end")));
        budget.tag = field(b, "tag").sval;
        h.budgets.push_back(budget);
    }
    for (const auto &r : field(j, "recurring").aval) {
        const auto scale = 10000 * fx(field(r, "currency").sval);
        if (!field(r, "due").sval.empty())
            date(r.at("due"));
        if (!field(r, "end").sval.empty())
            date(r.at("end"));
        RecurringItem item{r.at("name").sval, money(field(r, "monthly_minor"), scale), field(r, "due").sval,
                           enabled(r, "active")};
        if (r.find("cadence"))
            item.cadence = r.at("cadence").sval;
        if (r.find("interval")) {
            auto interval = r.at("interval").ival;
            require(interval >= 1 && interval <= 1200);
            item.interval = int(interval);
        }
        item.amount_minor = money(field(r, "amount_minor"), scale);
        item.micro = money(field(r, "amount_micro"));
        item.valued = enabled(r, "valued");
        item.currency = field(r, "currency").sval;
        item.category = field(r, "category").sval;
        item.end = field(r, "end").sval;
        h.recurring.push_back(item);
    }
    return h;
}
namespace ledger {
using std::map;
using std::string;
using std::vector;
using Money = int64_t;
constexpr Money cent = 10000;
inline Money round_display(const Household &h, double micro, Money step) {
    if (!(std::abs(micro) < 0x1p63 * cent))
        throw std::invalid_argument("Invalid finance household");
    if (h.round_half_even && std::fmod(std::abs(micro), 2 * step) == step / 2)
        return Money(micro / step);
    return std::llround(micro / step);
}
inline Json minor(const Household &h, double micro) { return Json::integer(round_display(h, micro, cent)); }
inline Json display(const Household &h, double micro) {
    if (h.show_cents || (std::abs(micro) >= 5000 && std::abs(micro) < 995000))
        return minor(h, micro);
    return Json::integer(round_display(h, micro, 1000000) * 100);
}
inline Json number(double value) {
    char buffer[64];
    auto result = std::to_chars(buffer, buffer + sizeof(buffer), value);
    return Json::floating(value, string(buffer, result.ptr));
}
inline string trim(const string &s) {
    size_t start = 0, end = 0, pos = 0;
    uint32_t cp;
    while (utf8_next(s, pos, cp)) {
        if (!is_unicode_space(cp))
            end = pos;
        else if (!end)
            start = pos;
    }
    return end ? s.substr(start, end - start) : "";
}
inline string symbol(const Household &h) {
    if (!h.symbol.empty())
        return h.symbol;
    static const map<string, string> symbols = {{"EUR", "€"},   {"USD", "$"},   {"UAH", "₴"},  {"GBP", "£"},
                                                {"JPY", "¥"},   {"CHF", "CHF"}, {"CAD", "C$"}, {"AUD", "A$"},
                                                {"MXN", "MX$"}, {"PLN", "zł"}};
    auto it = symbols.find(h.currency);
    return it == symbols.end() ? h.currency : it->second;
}
inline double rate(const Household &h, const string &currency) {
    if (currency.empty() || currency == h.currency)
        return 1;
    auto it = h.rates.find(currency);
    return it == h.rates.end() ? 0 : it->second;
}
inline Json facts() {
    return Json::object({{"names", Json::array()}, {"periods", Json::array()}, {"rows", Json::array()}});
}

inline Json unvalued() {
    Json result = facts();
    result["error"] = Json::str("CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES");
    return result;
}
inline Json amounts(const Household &h) {
    return Json::object({{"kind", Json::str("AMOUNTS")}, {"symbol", Json::str(symbol(h))}, {"rows", Json::array()}});
}
inline Json visual_row(const string &title, Money value, Json limit = {}) {
    return Json::object({{"title", Json::str(title)}, {"amount", Json::integer(value)}, {"limit", limit}});
}
inline bool tagged(const Transaction &t, const string &tag) {
    return std::find(t.tags.begin(), t.tags.end(), tag) != t.tags.end();
}
inline bool liquid(const string &type) { return type == "bank" || type == "bank_sync" || type == "cash"; }
struct Line {
    const Transaction *tx;
    const Account *account;
    int day;
    string category;
    Money native, gross, net, budget;
    bool valued;
    const Household *household;
    bool gross_valued = valued;
};
inline vector<Line> entries(const Household &h, bool confirmed = false) {
    vector<Line> lines;
    for (const auto &t : h.transactions) {
        if (t.kind != "INCOME" && t.kind != "EXPENSE")
            continue;
        auto account =
            std::find_if(h.accounts.begin(), h.accounts.end(), [&](const Account &a) { return a.key == t.account; });
        if (account == h.accounts.end() || account->type == "debt")
            continue;
        const auto fx = account->ledger_rate >= 0 ? account->ledger_rate : rate(h, account->currency);
        auto splits = t.splits;
        if (splits.empty())
            splits.push_back({t.category, t.amount_minor, t.rate});
        Money total = 0, native = 0;
        size_t begin = lines.size();
        bool complete = true;
        for (const auto &s : splits) {
            auto exchange = s.rate > 0 ? s.rate : fx;
            Money raw = s.micro ? s.micro : s.amount_minor * cent;
            Money amount = std::llround((s.base >= 0 ? s.base : std::llround(raw * exchange)) / double(cent)) * cent;
            native += raw;
            total += amount;
            bool valued = !s.missing_base && (s.base >= 0 || exchange > 0);
            complete &= valued;
            lines.push_back(
                {&t, &*account, Date::parse(t.date).serial(), s.category, raw, amount, amount, 0, valued, &h});
        }
        Money cumulative = 0, prior = 0;
        Money refund = t.refunds.empty() ? std::llround(t.refund_minor * cent * (t.rate > 0 ? t.rate : fx)) : 0;
        for (const auto &s : t.refunds) {
            if (confirmed && s.day > h.as_of)
                continue;
            auto source = s.account.empty() ? account : std::find_if(h.accounts.begin(), h.accounts.end(),
                                                                      [&](const Account &a) { return a.key == s.account; });
            if (source == h.accounts.end())
                throw std::invalid_argument("Invalid finance household");
            auto exchange = source->ledger_rate >= 0 ? source->ledger_rate : rate(h, source->currency);
            if (confirmed && source->currency != h.currency && s.rate <= 0)
                complete = false;
            refund += s.base >= 0 ? s.base : std::llround(s.micro * exchange);
            complete &= !s.missing_base && (s.base >= 0 || exchange > 0);
        }
        for (size_t i = begin; i < lines.size(); ++i) {
            auto &line = lines[i];
            if ((t.refund_minor || !t.refunds.empty()) && total) {
                cumulative += line.gross;
                Money subtotal = std::llround((cumulative - double(refund) * cumulative / total) / cent) * cent;
                line.net = subtotal - prior;
                prior = subtotal;
                line.valued = complete && (!t.refunds.empty() || t.rate > 0 || fx > 0);
            }
            Money discount = native ? Money((long double)t.refund_minor * cent * line.native / native) : 0;
            line.budget = std::llround((line.native - discount) * (fx > 0 ? fx : 1));
        }
    }
    return lines;
}
}
}
