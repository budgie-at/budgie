#pragma once
#include "budgie/ledger_spending.hpp"

namespace budgie::ledger {
struct Runway {
    bool valued = true, enough = false;
    double income = 0, burn = 0;
};
inline bool crypto(const string &type) { return type == "crypto" || type == "crypto_sync"; }
inline Runway runway(const Household &h, const vector<Line> &lines, Date now) {
    Runway r;
    map<int, std::pair<Money, Money>> history;
    auto offset = [&](Date date) { return (date.year - now.year) * 12 + date.month - now.month; };
    for (auto date : h.runway_months)
        if (offset(date) >= -24 && offset(date) < 0)
            history.try_emplace(offset(date));
    for (auto &line : lines) {
        const auto &type = line.account->type;
        if (!line.account->active || !(liquid(type) || (h.runway_crypto && crypto(type))))
            continue;
        int m = offset(Date::from(line.day));
        if (m >= 0 || m < -24)
            continue;
        r.valued &= line.valued;
        auto &month = history[m];
        (line.tx->kind == "EXPENSE" ? month.second : month.first) += line.net;
    }
    int start = 0, last = -31;
    for (const auto &month : history) {
        if (month.first - last > 6)
            start = month.first;
        last = month.first;
    }
    if (last < -6 || start > -3)
        return r;
    r.enough = true;
    double progress = (now.day - 1.) / now.length(), weightSum = 0;
    for (int m = start; m < 0; ++m) {
        double weight = m == -1 ? progress : std::pow(.5, (-m - 2 + progress) / 6);
        if (m == -24)
            weight *= 1 - progress;
        weightSum += weight;
        r.income += history[m].first * weight;
        r.burn += history[m].second * weight;
    }
    r.income /= weightSum;
    r.burn /= weightSum;
    return r;
}
inline Json plan(const Household &h, const Json &args, Date now, Money saved, const vector<Line> &lines) {
    Json result = facts();
    Money target = json_to_minor(args.at("target")) * cent, missing = target - saved;
    result["target_minor"] = minor(h, target);
    result["saved_now_minor"] = minor(h, saved);
    if (missing <= 0) {
        result["missing"] = Json::str("nothing, the target is already reached");
        return result;
    }
    result["missing_minor"] = minor(h, missing);
    auto deadline = field(args, "months").ival;
    if (deadline) {
        result["deadline_months"] = Json::str(std::to_string(deadline));
        result["required_per_month_minor"] = Json::integer((missing + cent * deadline - 1) / (cent * deadline));
        if (!args.find("monthly"))
            return result;
    }
    Money monthly = json_to_minor(field(args, "monthly")) * cent;
    if (!monthly) {
        auto r = runway(h, lines, now);
        if (!r.valued)
            return unvalued();
        if (!r.enough) {
            result["note"] = Json::str("INSUFFICIENT_HISTORY_FOR_RUNWAY");
            return result;
        }
        monthly = Money(std::floor((r.income - r.burn) / cent)) * cent;
        if (monthly <= 0) {
            result["note"] = Json::str("NOTHING_LEFT_OVER_PER_MONTH_SO_NO_DATE_CAN_BE_GIVEN");
            return result;
        }
        result["note"] = Json::str("ASSUMES_ALL_TYPICAL_MONTHLY_SURPLUS_IS_SAVED");
    }
    Money months = (missing + monthly - 1) / monthly;
    result["saved_per_month_minor"] = minor(h, monthly);
    if (deadline)
        result["meets_deadline"] = Json::str(months <= deadline ? "yes" : "no");
    result["months_needed"] = Json::str(months > 1200 ? "more than 100 years" : std::to_string(months));
    if (months <= 1200)
        result["reached_in"] = Json::str(now.shift(int(months)).iso().substr(0, 7));
    return result;
}
inline Json history(Json result, const Household &h, const vector<Line> &lines, Date now, Money cash, Money savings) {
    auto r = runway(h, lines, now);
    if (!r.valued)
        return unvalued();
    bool tracked = true;
    for (int m = -4; m < 0; m++) {
        auto range = month_range(now, m);
        Money income = 0, expense = 0;
        for (auto &l : lines)
            if (range.contains(l.day)) {
                if (l.tx->kind == "EXPENSE" && !l.valued)
                    return unvalued();
                (l.tx->kind == "EXPENSE" ? expense : income) += l.net;
            }
        if (!expense && !income)
            tracked = false;
    }
    if (tracked) {
        Money sum = 0;
        bool valued = true;
        auto recent = groups(lines, month_range(now, -1), "EXPENSE", {}, "CATEGORY", valued, sum);
        auto before = groups(lines, month_range(now, -4, 3), "EXPENSE", {}, "CATEGORY", valued, sum);
        vector<std::pair<string, double>> growth;
        for (auto &g : recent)
            for (auto &p : before)
                if (g.key == p.key && p.amount > 0 && g.amount > p.amount / 3. * 1.1)
                    growth.emplace_back(g.title, g.amount - p.amount / 3.);
        std::stable_sort(growth.begin(), growth.end(), [](auto &a, auto &b) { return a.second > b.second; });
        for (size_t i = 0; i < growth.size() && i < 3; i++)
            result["rows"].aval.push_back(
                Json::object({{"grew", Json::str(growth[i].first.empty() ? localized(h, "CATEGORY") : growth[i].first)},
                              {"more_minor", display(h, growth[i].second)}}));
    }
    if (!r.enough || (!r.income && !r.burn)) {
        result["note"] = Json::str("INSUFFICIENT_HISTORY_FOR_RUNWAY");
        return result;
    }
    auto ratio = [](double n) {
        std::ostringstream s;
        n = std::max(n, 0.);
        if (std::fmod(n, 1.) == .25)
            s << std::fixed << std::setprecision(0) << std::floor(n) << ".3";
        else
            s << std::fixed << std::setprecision(1) << n;
        return s.str();
    };
    result["runway_scope"] = Json::str(h.runway_crypto ? "active owned bank, cash and crypto accounts"
                                                       : "active owned bank and cash accounts");
    result["monthly_income_minor"] = display(h, r.income);
    result["monthly_spending_minor"] = display(h, r.burn);
    result["monthly_left_over_minor"] = display(h, r.income - r.burn);
    if (r.income >= r.burn)
        result["note"] = Json::str("INCOME_COVERS_SPENDING_SO_MONEY_GROWS_WHILE_INCOME_CONTINUES");
    else {
        double months = std::round(std::max<Money>(cash, 0) / (r.burn - r.income) * 1e6) / 1e6;
        result["months_money_lasts"] = Json::str(months > 60 ? "more than 60.0" : ratio(months));
        if (months <= 60) {
            constexpr int64_t day_ms = 86400000;
            const auto duration = int64_t(months * (30.4375 * day_ms));
            int days = int(h.day_fraction + months * 30.4375);
            for (const auto &[day, midnight] : h.runway_calendar) {
                if (duration < midnight) {
                    days = std::min(days, day - 1);
                    break;
                }
                days = day + int((duration - midnight) / day_ms);
            }
            result["runs_out"] = Json::str(Date::from(now.serial() + days).iso());
        }
    }
    if (r.burn > 0) {
        result["months_without_income"] = Json::str(ratio((cash + savings) / r.burn));
        result["months_without_income_or_savings"] = Json::str(ratio(cash / r.burn));
    }
    return result;
}
inline Json balances(const Household &h, const vector<Line> &lines, Date now, const string &tool, const Json &args) {
    bool account = tool == "ACCOUNT_BALANCES", saving = tool == "SAVINGS_PLAN",
         price = args.find("price") && tool == "MONEY_CHECK";
    Json result = facts();
    Money worth = 0;
    double debt = 0;
    map<string, Money> totals = {{"in_crypto", 0}, {"in_stocks", 0}, {"in_bank_and_cash", 0}, {"in_savings", 0}};
    std::set<string> incomplete;
    struct Row {
        bool active;
        Money value;
        string type;
        Json fields;
    };
    vector<Row> rows;
    for (const auto &a : h.accounts) {
        if (a.ledger_only)
            continue;
        double fx = a.balance_rate >= 0 ? a.balance_rate : rate(h, a.currency);
        Money value = std::llround(a.balance * (fx ? fx : a.unit.empty() ? 1 : 0) / double(cent)) * cent;
        bool missing = !fx && (a.balance || (!account && !price && !saving && a.type == "debt" && a.outstanding > 0));
        string group = liquid(a.type)                               ? "in_bank_and_cash"
                       : a.type == "savings" || a.type == "deposit" ? "in_savings"
                       : a.type == "stocks"                         ? "in_stocks"
                       : crypto(a.type)                             ? "in_crypto"
                                                                    : "";
        if (a.owned) {
            if (a.in_net_worth) {
                worth += value;
                if (missing)
                    incomplete.insert("net_worth");
            }
            if (a.active) {
                if (!group.empty()) {
                    totals[group] += value;
                    if (missing)
                        incomplete.insert(group);
                }
                if (a.type == "debt" &&
                    (a.debt_type == "BORROW" || a.debt_type == "INSTALLMENT" || (a.debt_type.empty() && value < 0)))
                    debt += a.converted_outstanding >= 0 ? a.converted_outstanding : std::abs(value);
            }
            if (missing && !account &&
                (saving  ? a.active && group == "in_savings"
                 : price ? a.active && (group == "in_savings" || group == "in_bank_and_cash")
                         : a.active || a.in_net_worth))
                return unvalued();
        }
        if (account) {
            Json row = Json::object({{"name", Json::str(a.name)}, {"balance_minor", display(h, a.balance)}});
            if (!a.unit.empty()) {
                row.oval.erase("balance_minor");
                row["balance_micro"] = Json::integer(a.balance);
                row["unit"] = Json::str(a.unit);
            }
            if (fx && !a.currency.empty() && a.currency != h.currency)
                row["inBase_minor"] = display(h, value);
            string flags;
            auto flag = [&](const string &name) {
                if (!flags.empty())
                    flags += ", ";
                flags += name;
            };
            if (!a.active)
                flag("inactive");
            if (!a.in_net_worth)
                flag("not in net worth");
            if (!a.owned)
                flag("shared by another person");
            if (!fx)
                flag("not valued in the base currency");
            if (!flags.empty())
                row["flags"] = Json::str(flags);
            if (a.type == "debt")
                row["debt_outstanding_minor"] = display(h, a.outstanding);
            rows.push_back({a.active, std::abs(value), a.type, row});
        }
    }
    Money cash = totals["in_bank_and_cash"], saved = totals["in_savings"];
    if (saving)
        return plan(h, args, now, saved, lines);
    if (price) {
        Money cost = json_to_minor(args.at("price")) * cent, left = cash - cost;
        result["price_minor"] = minor(h, cost);
        result["in_bank_and_cash_minor"] = minor(h, cash);
        result["in_savings_minor"] = minor(h, saved);
        if (left >= 0)
            result["bank_and_cash_after_minor"] = minor(h, left);
        else {
            result["short_in_bank_and_cash_minor"] = minor(h, -left);
            result[left + saved < 0 ? "still_missing_minor" : "savings_after_minor"] = minor(h, std::abs(left + saved));
        }
        return result;
    }
    if (!incomplete.count("net_worth"))
        result["net_worth_minor"] = display(h, worth);
    if (account && rows.empty()) {
        result["note"] = Json::str("NO_ACCOUNTS_FOUND");
        return result;
    }
    for (auto &[key, value] : totals)
        if (!incomplete.count(key))
            result[key + "_minor"] = display(h, value);
    if (account) {
        std::stable_sort(rows.begin(), rows.end(), [](const Row &a, const Row &b) {
            if (a.active != b.active)
                return a.active;
            if (a.value != b.value)
                return a.value > b.value;
            return a.type < b.type;
        });
        for (auto &row : rows)
            result["rows"].aval.push_back(row.fields);
        return result;
    }
    if (debt) {
        result["debts_owed_minor"] = display(h, debt);
        result["left_if_debts_paid_minor"] = display(h, cash + saved - debt);
    }
    return history(result, h, lines, now, cash + (h.runway_crypto ? totals["in_crypto"] : 0), saved);
}
}
