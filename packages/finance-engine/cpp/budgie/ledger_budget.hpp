#pragma once
#include "budgie/ledger_spending.hpp"

namespace budgie::ledger {
struct Charge {
    int day;
    string name, category;
    Money amount;
    bool valued;
};
inline vector<Charge> charges(const Household &h, Date now, int last, vector<Group> &monthly, bool &averaged) {
    vector<Charge> due;
    for (const auto &r : h.recurring) {
        if (!r.active || (!r.end.empty() && r.end < now.iso()) || r.interval <= 0)
            continue;
        double fx = rate(h, r.currency);
        Money amount = std::llround((r.amount_minor ? r.amount_minor : r.monthly_minor) * cent * (fx ? fx : 1));
        if (h.forecast.is_array()) {
            amount = r.micro;
            fx = r.valued;
        }
        double factor = r.cadence == "WEEK" ? 52. / 12 : r.cadence == "YEAR" ? 1. / 12 : 1;
        monthly.push_back({r.name, std::llround(amount * factor / r.interval), fx > 0});
        averaged |= r.cadence != "MONTH" || r.interval != 1;
        if (h.forecast.is_array())
            continue;
        auto anchor = Date::parse(r.due);
        if (!anchor.year)
            continue;
        int end = r.end.empty() ? last : std::min(last, Date::parse(r.end).serial());
        int step = r.interval * (r.cadence == "YEAR" ? 12 : 1);
        for (int i = 0;; ++i) {
            int day = r.cadence == "WEEK" ? anchor.serial() + 7 * step * i : anchor.shift(step * i).serial();
            if (day > end)
                break;
            if (day >= now.serial())
                due.push_back({day, r.name, r.category, amount, fx > 0});
        }
    }
    for (const auto &f : h.forecast.aval) {
        auto day = Date::parse(f.at("date").sval).serial();
        if (day >= now.serial() && day <= last)
            due.push_back({day, f.at("name").sval, {}, f.at("amount").ival, f.at("valued").bval});
    }
    std::stable_sort(due.begin(), due.end(), [](const Charge &a, const Charge &b) { return a.day < b.day; });
    return due;
}
inline Json recurring(const Household &h, Date now) {
    Json result = facts(), visual = amounts(h);
    bool averaged = false;
    vector<Group> monthly;
    auto due = charges(h, now, now.serial() + 13, monthly, averaged);
    Money total = 0;
    for (auto &c : due) {
        if (!c.valued)
            return unvalued();
        total += c.amount;
        auto row = visual_row(c.name, c.amount);
        row["dueDate"] = Json::str(Date::from(c.day).iso() + (h.forecast.is_array() ? "" : "T00:00:00.000Z"));
        visual["rows"].aval.push_back(row);
    }
    result["due_count_next_14_days"] = Json::str(std::to_string(due.size()));
    result["due_total_minor"] = display(h, total);
    if (!due.empty()) {
        result["due"] = Json::str(Date::from(due.front().day).iso());
        result["name"] = Json::str(due.front().name);
        visual["total"] = Json::integer(total);
        result["visual"] = visual;
    }
    if (std::any_of(monthly.begin(), monthly.end(), [](auto &g) { return !g.valued; })) {
        result["note"] = Json::str("MISSING_MONTHLY_EXCHANGE_RATES");
        return result;
    }
    std::stable_sort(monthly.begin(), monthly.end(), [](auto &a, auto &b) { return a.amount > b.amount; });
    Money sum = 0;
    for (auto &g : monthly) {
        sum += g.amount;
        result["rows"].aval.push_back(
            Json::object({{"name", Json::str(g.title)}, {"per_month_minor", display(h, g.amount)}}));
    }
    result["monthly_total_minor"] = display(h, sum);
    if (monthly.empty())
        result["note"] = Json::str("NO_ACTIVE_RECURRING_EXPENSES");
    else if (averaged)
        result["note"] = Json::str("AVERAGED_FROM_PAST_PAYMENTS");
    return result;
}
struct Allocation {
    string name;
    Money limit, spent = 0, upcoming = 0, reserved = 0, committed = 0;
    int count = 0;
    bool valued = true;
    bool enough = false;
    double projected = 0;
    void project(int elapsed, int left) {
        enough = elapsed >= 3 && count >= 5;
        if (enough)
            projected = spent + upcoming + double(spent - committed) / elapsed * (left - 1);
    }
    int risk() const { return spent > limit ? 0 : enough && projected > limit ? 1 : 2; }
    bool has_ratio() const { return enough && limit > 0; }
    double share() const { return limit > 0 ? double(spent) / limit : 0; }
    void write(const Household &h, Json &row, int left, bool primary) const {
        auto free = limit - spent - upcoming - reserved;
        string status = risk() == 0 ? "OVER" : risk() == 1 ? "AHEAD" : enough ? "ON_TRACK" : "TOO_EARLY";
        row["pace"] = Json::str(status);
        row["limit_minor"] = display(h, limit);
        row["spent_minor"] = display(h, spent);
        row["left_minor"] = display(h, free);
        if (reserved > 0)
            row["reserved_minor"] = display(h, reserved);
        if (upcoming > 0)
            row["upcoming_minor"] = display(h, upcoming);
        if (status == "AHEAD")
            row["projected_over_minor"] = display(h, projected - limit);
        if (primary)
            row["can_spend_per_day_minor"] = display(h, std::floor(double(std::max<Money>(free, 0)) / left));
        else
            row["category"] = Json::str(name);
    }
};
inline void load_projection(const Household &h, const Json &input, Range range, Date now, Allocation &overall,
                            map<string, Allocation> &limits, Money &other) {
    overall.limit = input.at("overallLimit").ival;
    overall.valued = input.at("hasIncomeRates").bval;
    for (const auto &limit : input.at("limits").aval) {
        auto key = limit.at("category").sval;
        limits.emplace(key, Allocation{h.title(key), limit.at("amount").ival});
    }
    auto apply = [&](const string &key, auto add) {
        add(overall);
        if (limits.count(key))
            add(limits.at(key));
    };
    for (const auto &key : input.at("missing").aval)
        apply(key.sval, [](Allocation &a) { a.valued = false; });
    map<string, vector<int>> posted;
    for (const auto &entry : input.at("entries").aval) {
        const auto &key = entry.at("category").sval;
        const auto &source = entry.at("source").sval;
        auto amount = entry.at("amount").ival;
        if (!source.empty())
            posted[source].push_back(Date::parse(entry.at("day").sval).serial());
        if (!limits.count(key))
            other += amount;
        apply(key, [&](Allocation &a) {
            a.spent += amount;
            if (source.empty())
                ++a.count;
            else
                a.committed += amount;
        });
    }
    for (const auto &charge : input.at("charges").aval) {
        int date = Date::parse(charge.at("day").sval).serial();
        const auto &dates = posted[charge.at("source").sval];
        if (date < now.serial() || date > range.last || std::any_of(dates.begin(), dates.end(), [&](int day) {
                return std::abs(day - date) * 2 < charge.at("cadence").dval;
            }))
            continue;
        apply(charge.at("category").sval, [&](Allocation &a) {
            a.upcoming += charge.at("amount").ival;
            a.valued &= charge.at("valued").bval;
        });
    }
    for (const auto &reservation : input.at("reservations").aval)
        apply(reservation.at("category").sval, [&](Allocation &a) { a.reserved += reservation.at("amount").ival; });
}
inline Json budget_status(const Household &h, const vector<Line> &lines, Date now, const Json &args) {
    string needle = utf8_lower(field(args, "budget").sval);
    Json result = facts();
    vector<const Budget *> budgets;
    const Budget *main = nullptr;
    vector<const Budget *> events;
    for (const auto &b : h.budgets)
        if (!b.paused) {
            if (b.end.empty()) {
                if (field(b.projection, "main").bval || (!main && !b.projection.is_object()))
                    main = &b;
                budgets.push_back(&b);
            } else if (b.start <= now.iso() && b.end >= now.iso())
                events.push_back(&b);
        }
    std::stable_sort(events.begin(), events.end(), [](auto *a, auto *b) { return a->start < b->start; });
    budgets.insert(budgets.end(), events.begin(), events.end());
    auto select = [&](const auto &list, bool category) {
        vector<string> exact, partial;
        if (!needle.empty())
            for (auto *item : list) {
                string name = utf8_lower(item->name);
                if (name == needle)
                    exact.push_back(item->name);
                else if (category ? matches(name, needle) : name.find(needle) != string::npos)
                    partial.push_back(item->name);
            }
        return exact.empty() ? partial : exact;
    };
    auto named = select(budgets, false);
    if (named.size() > 1)
        return ambiguous(result, named);
    const Budget *b = main;
    if (!named.empty())
        for (auto *item : budgets)
            if (item->name == named.front())
                b = item;
    if (!b) {
        result["error"] = Json::str("NO_BUDGET_CONFIGURED");
        return result;
    }
    bool event = !b->end.empty();
    Range range = event ? Range{Date::parse(b->start).serial(), Date::parse(b->end).serial()} : month_range(now);
    Allocation overall{b->name, b->limit_minor * cent};
    map<string, Allocation> limits;
    if (b->limits.empty() && !b->category.empty())
        limits.emplace(b->category, Allocation{b->category, overall.limit});
    for (const auto &[name, value] : b->limits)
        limits.emplace(name, Allocation{name, value * cent});
    Money other = 0;
    const auto &input = b->projection;
    if (input.is_object()) {
        range = {Date::parse(input.at("from").sval).serial(), Date::parse(input.at("to").sval).serial()};
        load_projection(h, input, range, now, overall, limits, other);
    } else {
        for (const auto &l : lines) {
            if (l.tx->kind != "EXPENSE" || !range.contains(l.day) || !l.account->owned ||
                (event && !tagged(*l.tx, b->tag)))
                continue;
            auto add = [&](Allocation &a) {
                a.spent += l.budget;
                ++a.count;
                a.valued &= rate(h, l.account->currency) > 0;
            };
            add(overall);
            if (limits.count(l.category))
                add(limits.at(l.category));
            else
                other += l.budget;
        }
        if (!event) {
            vector<Group> monthly;
            bool averaged = false;
            for (auto &charge : charges(h, now, range.last, monthly, averaged)) {
                auto add = [&](Allocation &a) {
                    a.upcoming += charge.amount;
                    a.valued &= charge.valued;
                };
                add(overall);
                if (limits.count(charge.category))
                    add(limits.at(charge.category));
            }
        }
    }
    int elapsed = now.serial() - range.first + 1, left = std::max(1, range.last - now.serial() + 1);
    overall.project(elapsed, left);
    for (auto &item : limits)
        item.second.project(elapsed, left);
    vector<const Allocation *> categories;
    if (input.is_object()) {
        for (const auto &limit : input.at("limits").aval)
            categories.push_back(&limits.at(limit.at("category").sval));
        std::stable_sort(categories.begin(), categories.end(), [](auto *a, auto *b) { return a->risk() < b->risk(); });
        for (auto first = categories.begin(); first != categories.end();) {
            auto last = first + 1;
            if ((*first)->has_ratio()) {
                while (last != categories.end() && (*last)->risk() == (*first)->risk() && (*last)->has_ratio())
                    ++last;
                std::stable_sort(first, last,
                                 [](auto *a, auto *b) { return a->projected / a->limit > b->projected / b->limit; });
            }
            first = last;
        }
    } else {
        for (auto &item : limits)
            categories.push_back(&item.second);
    }
    std::stable_sort(categories.begin(), categories.end(), [](auto *a, auto *b) { return a->share() > b->share(); });
    const Allocation *selected = &overall;
    if (!needle.empty() && named.empty()) {
        auto matched = select(categories, true);
        if (matched.empty()) {
            result["error"] = Json::str("BUDGET_OR_CATEGORY_NOT_FOUND");
            return result;
        }
        if (matched.size() > 1)
            return ambiguous(result, matched);
        selected = *std::find_if(categories.begin(), categories.end(),
                                 [&](const auto *a) { return a->name == matched.front(); });
    }
    if (!selected->valued)
        return unvalued();
    result["periods"] = Json::array({range.json()});
    result["names"] = Json::array({Json::str(b->name)});
    selected->write(h, result, left, true);
    auto visual = amounts(h);
    if (input.is_object())
        visual["symbol"] = input.at("symbol");
    if (!input.is_object() || input.at("base").bval)
        visual["currencyCode"] = Json::str(h.currency);
    auto show = [&](const Allocation &a) {
        visual["rows"].aval.push_back(visual_row(a.name, a.spent, Json::integer(a.limit)));
    };
    show(*selected);
    if (selected == &overall) {
        for (auto *c : categories) {
            Json row = Json::object();
            c->write(h, row, left, false);
            result["rows"].aval.push_back(row);
            show(*c);
        }
        auto otherLimit = field(input, "otherLimit").ival;
        const auto *configured = input.find("hasOtherLimit");
        bool hasLimits = !categories.empty() || (configured ? configured->bval : otherLimit > 0);
        if (hasLimits && (!event || otherLimit > 0))
            visual["other"] = visual_row(localized(h, "other"), other, Json::integer(otherLimit));
    } else
        result["names"].aval.push_back(Json::str(selected->name));
    result["visual"] = visual;
    return result;
}
}
