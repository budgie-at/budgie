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
    std::string currency = {}, debt_type = {};
};
struct Split {
    std::string category;
    int64_t amount_minor = 0;
    double rate = 0;
};
struct Transaction {
    std::string id, date, kind, account, title, category;
    std::vector<std::string> tags;
    std::string mcc;
    int64_t amount_minor = 0, refund_minor = 0;
    std::vector<Split> splits = {};
    double rate = 0;
    std::string comment = {};
    int64_t net_minor() const { return amount_minor - refund_minor; }
};
struct Budget {
    std::string name, category;
    int64_t limit_minor = 0;
    std::map<std::string, int64_t> limits = {};
    bool paused = false;
    std::string start = {}, end = {}, tag = {};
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
    for (const auto &a : field(j, "accounts").aval)
        h.accounts.push_back({a.at("name").sval, utf8_casefold(a.at("type").sval), a.at("balance_minor").ival,
                              enabled(a, "active"), enabled(a, "owned"), enabled(a, "in_net_worth"),
                              field(a, "currency").sval, field(a, "debt_type").sval});
    for (const auto &t : field(j, "transactions").aval) {
        Transaction tx;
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
            tx.splits.push_back({field(s, "category").sval, s.at("amount_minor").ival, field(s, "rate").dval});
        h.transactions.push_back(tx);
    }
    for (const auto &b : field(j, "budgets").aval) {
        Budget budget{b.at("name").sval, field(b, "category").sval, b.at("limit_minor").ival};
        for (const auto &[name, limit] : field(b, "limits").oval)
            budget.limits[name] = limit.ival;
        budget.paused = field(b, "paused").bval;
        budget.start = field(b, "start").sval;
        budget.end = field(b, "end").sval;
        budget.tag = field(b, "tag").sval;
        h.budgets.push_back(budget);
    }
    for (const auto &r : field(j, "recurring").aval) {
        RecurringItem item{r.at("name").sval, field(r, "monthly_minor").ival, r.at("due").sval, enabled(r, "active")};
        if (r.find("cadence"))
            item.cadence = r.at("cadence").sval;
        if (r.find("interval"))
            item.interval = int(r.at("interval").ival);
        item.amount_minor = field(r, "amount_minor").ival;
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
inline Json minor(double micro) { return Json::integer(std::llround(micro / cent)); }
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
    static const map<string, string> symbols = {{"EUR", "€"}, {"USD", "$"},   {"UAH", "₴"},   {"GBP", "£"},
                                                {"JPY", "¥"}, {"CHF", "CHF"}, {"CAD", "CA$"}, {"PLN", "zł"}};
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
inline Json error(const string &code) { return Json::object({{"error", Json::str(code)}}); }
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
};
inline vector<Line> entries(const Household &h) {
    vector<Line> lines;
    for (const auto &t : h.transactions) {
        if (t.kind != "INCOME" && t.kind != "EXPENSE")
            continue;
        auto account =
            std::find_if(h.accounts.begin(), h.accounts.end(), [&](const Account &a) { return a.name == t.account; });
        if (account == h.accounts.end() || account->type == "debt")
            continue;
        const auto fx = rate(h, account->currency);
        auto splits = t.splits;
        if (splits.empty())
            splits.push_back({t.category, t.amount_minor, t.rate});
        Money total = 0, native = 0;
        size_t begin = lines.size();
        bool complete = true;
        for (const auto &s : splits) {
            auto exchange = s.rate > 0 ? s.rate : fx;
            Money raw = s.amount_minor * cent;
            Money amount = std::llround(std::llround(raw * exchange) / double(cent)) * cent;
            native += raw;
            total += amount;
            complete = complete && exchange > 0;
            lines.push_back(
                {&t, &*account, Date::parse(t.date).serial(), s.category, raw, amount, amount, 0, exchange > 0});
        }
        Money cumulative = 0, prior = 0;
        auto refund = std::llround(t.refund_minor * cent * (t.rate > 0 ? t.rate : fx));
        for (size_t i = begin; i < lines.size(); ++i) {
            auto &line = lines[i];
            if (t.refund_minor && total) {
                cumulative += line.gross;
                Money subtotal = std::llround((cumulative - double(refund) * cumulative / total) / cent) * cent;
                line.net = subtotal - prior;
                prior = subtotal;
                line.valued = complete && (t.rate > 0 || fx > 0);
            }
            Money discount = native ? Money((long double)t.refund_minor * cent * line.native / native) : 0;
            line.budget = std::llround((line.native - discount) * (fx > 0 ? fx : 1));
        }
    }
    return lines;
}
}
}
