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
    int64_t balance = balance_minor * 10000, outstanding = 0, converted_outstanding = 0;
    bool runway = false;
    double balance_rate = -1, ledger_rate = -1;
};
struct Split {
    std::string category;
    int64_t amount_minor = 0;
    double rate = 0;
    int64_t micro = 0, base = -1;
    std::string day = {};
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
    bool fee = false;
    std::vector<std::string> transfer_accounts = {};
    std::vector<Split> refunds = {};
    int64_t net_minor() const { return amount_minor - refund_minor; }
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
    Json forecast = {};
    bool show_cents = true, runway_crypto = false, round_half_even = false;
    double day_fraction = .5;
    std::vector<std::pair<int, int64_t>> runway_calendar = {};
    std::string title(const std::string &key) const {
        auto it = titles.find(key);
        return it == titles.end() ? key : it->second;
    }
};
inline int64_t json_to_minor(const Json &number) { return std::llround(number.dval * 100); }
inline Household household_from_json(const Json &j) {
    using ledger::field;
    Household h;
    h.id = field(j, "id").sval;
    h.locale = field(j, "locale").sval;
    h.as_of = j.at("as_of").sval;
    h.currency = j.at("currency").sval;
    h.symbol = field(j, "symbol").sval;
    for (const auto &[currency, rate] : field(j, "rates").oval)
        h.rates[currency] = rate.dval;
    for (const auto &[child, parent] : field(j, "parents").oval)
        h.parents[child] = parent.sval;
    const auto enabled = [](const Json &a, const char *key) { return !a.find(key) || a.at(key).bval; };
    h.show_cents = enabled(j, "showCents");
    h.round_half_even = field(j, "roundHalfEven").bval;
    h.runway_crypto = field(j, "runwayCrypto").bval;
    if (j.find("dayFraction"))
        h.day_fraction = j.at("dayFraction").dval;
    for (const auto &change : field(j, "runwayCalendar").aval)
        h.runway_calendar.emplace_back(change.at("day").ival, change.at("elapsed").ival);
    h.forecast = field(j, "forecast");
    for (const auto &c : field(j, "categories").aval) {
        const auto key = c.at("key").sval;
        h.titles[key] = c.at("name").sval;
        if (!field(c, "titleEn").sval.empty())
            h.english[key] = utf8_lower(c.at("titleEn").sval);
        if (enabled(c, "searchable"))
            h.categories.push_back(key);
    }
    for (const auto &t : field(j, "tags").aval) {
        const auto key = t.at("key").sval;
        h.titles[key] = t.at("name").sval;
        h.tags.push_back(key);
    }
    for (const auto &a : field(j, "accounts").aval) {
        h.accounts.push_back({a.at("name").sval, utf8_casefold(a.at("type").sval), field(a, "balance_minor").ival,
                              enabled(a, "active"), enabled(a, "owned"), enabled(a, "in_net_worth"),
                              field(a, "currency").sval, field(a, "debt_type").sval});
        auto &account = h.accounts.back();
        account.key = a.find("key") ? a.at("key").sval : account.name;
        if (a.find("key"))
            h.titles[account.key] = account.name;
        account.balance = a.find("balance_micro") ? a.at("balance_micro").ival : account.balance_minor * 10000;
        account.outstanding = a.find("outstanding") ? a.at("outstanding").ival : std::abs(account.balance);
        account.converted_outstanding = a.find("convertedOutstanding") ? a.at("convertedOutstanding").ival : -1;
        account.unit = field(a, "unit").sval;
        if (a.find("balanceRate"))
            account.balance_rate = a.at("balanceRate").dval;
        if (a.find("ledgerRate"))
            account.ledger_rate = a.at("ledgerRate").dval;
        account.runway = field(a, "runway").bval;
    }
    const auto split = [](const Json &s) {
        return Split{ledger::field(s, "category").sval,
                     ledger::field(s, "amount_minor").ival,
                     ledger::field(s, "rate").dval,
                     ledger::field(s, "amount_micro").ival,
                     ledger::field(s, "base").is_number() ? s.at("base").ival : -1,
                     field(s, "day").sval};
    };
    for (const auto &t : field(j, "transactions").aval) {

        Transaction tx;
        tx.fee = field(t, "fee").bval;
        for (const auto &account : field(t, "transferAccounts").aval)
            tx.transfer_accounts.push_back(account.sval);
        tx.time = field(t, "time").ival;
        tx.id = field(t, "id").sval;
        tx.date = t.at("date").sval;
        tx.kind = t.at("kind").sval;
        tx.account = t.at("account").sval;
        tx.title = field(t, "title").sval;
        tx.category = field(t, "category").sval;
        tx.mcc = field(t, "mcc").sval;
        tx.comment = field(t, "comment").sval;
        tx.amount_minor = field(t, "amount_minor").ival;
        tx.refund_minor = field(t, "refund_minor").ival;
        tx.rate = field(t, "rate").dval;
        for (const auto &tag : field(t, "tags").aval)
            tx.tags.push_back(tag.sval);
        for (const auto &s : field(t, "splits").aval)
            tx.splits.push_back(split(s));
        for (const auto &s : field(t, "refunds").aval)
            tx.refunds.push_back(split(s));
        h.transactions.push_back(std::move(tx));
    }
    for (const auto &b : field(j, "budgets").aval) {
        Budget budget{b.at("name").sval, field(b, "category").sval, field(b, "limit_minor").ival};
        budget.projection = field(b, "projection");
        for (const auto &[name, limit] : field(b, "limits").oval)
            budget.limits[name] = limit.ival;
        budget.paused = field(b, "paused").bval;
        budget.start = field(b, "start").sval;
        budget.end = field(b, "end").sval;
        budget.tag = field(b, "tag").sval;
        h.budgets.push_back(budget);
    }
    for (const auto &r : field(j, "recurring").aval) {
        RecurringItem item{r.at("name").sval, field(r, "monthly_minor").ival, field(r, "due").sval,
                           enabled(r, "active")};
        if (r.find("cadence"))
            item.cadence = r.at("cadence").sval;
        if (r.find("interval"))
            item.interval = int(r.at("interval").ival);
        item.amount_minor = field(r, "amount_minor").ival;
        item.micro = field(r, "amount_micro").ival;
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
    size_t start = s.find_first_not_of(" \t\r\n");
    return start == string::npos ? "" : s.substr(start, s.find_last_not_of(" \t\r\n") - start + 1);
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
            complete = complete && exchange > 0;
            lines.push_back(
                {&t, &*account, Date::parse(t.date).serial(), s.category, raw, amount, amount, 0, exchange > 0, &h});
        }
        Money cumulative = 0, prior = 0;
        auto refund = std::llround(t.refund_minor * cent * (t.rate > 0 ? t.rate : fx));
        for (const auto &s : t.refunds) {
            if (confirmed && s.day > h.as_of)
                continue;
            if (confirmed && account->currency != h.currency && s.rate <= 0)
                complete = false;
            refund += s.base >= 0 ? s.base : std::llround(s.micro * fx);
            complete &= s.base >= 0 || fx > 0;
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
