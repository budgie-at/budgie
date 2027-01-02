#pragma once
#include "budgie/ledger_spending.hpp"

namespace budgie::ledger {
inline string month_name(Date d) {
    static constexpr const char *names[] = {"January", "February", "March",     "April",   "May",      "June",
                                            "July",    "August",   "September", "October", "November", "December"};
    return names[d.month - 1];
}
inline string label(Range range) {
    auto a = Date::from(range.first), b = Date::from(range.last);
    auto short_day = [](Date d) { return month_name(d).substr(0, 3) + " " + std::to_string(d.day); };
    string value = short_day(a);
    if (a.year != b.year)
        value += ", " + std::to_string(a.year);
    if (range.first != range.last)
        value += " – " + (a.month == b.month && a.year == b.year ? std::to_string(b.day) : short_day(b));
    return value + ", " + std::to_string(b.year);
}
inline string display_title(const string &name) {
    static constexpr uint32_t separators[] = {
        0x0,    0x21,   0x3c,   0x3d,   0x3e,   0x3f,   0x7f,   0xa1,    0xad,    0xae,    0x600,   0x606,   0x61c,   0x61d,
        0x6dd,  0x6de,  0x70f,  0x710,  0x890,  0x892,  0x8e2,  0x8e3,   0x1680,  0x1681,  0x180e,  0x180f,  0x2000,  0x2010,
        0x2028, 0x2030, 0x205f, 0x2065, 0x2066, 0x2070, 0x3000, 0x3001,  0xfeff,  0xff00,  0xfff9,  0xfffc,  0x110bd, 0x110be,
        0x110cd, 0x110ce, 0x13430, 0x13440, 0x1bca0, 0x1bca4, 0x1d173, 0x1d17b, 0xe0001, 0xe0002, 0xe0020, 0xe0080};
    string title;
    size_t pos = 0;
    uint32_t cp;
    bool separated = false;
    for (int count = 0; count < 60 && utf8_next(name, pos, cp);) {
        if (in_unicode_ranges(cp, separators)) {
            separated = count > 0;
            continue;
        }
        if (separated) {
            title += ' ';
            separated = false;
            if (++count == 60)
                break;
        }
        utf8_append(title, cp);
        count++;
    }
    return title;
}
struct Actual {
    Money income = 0, expense = 0;
    bool valued = true, active = false;
    Money savings() const { return income - expense; }
};
inline Json insight(const Household &h, const vector<Line> &lines, Date now, const string &tool, const Json &args,
                    const Json &request, Range current, Range prior, Json &info) {
    info = Json::object({{"outcome", field(request, "kind")}});
    auto notice = [&](const string &outcome, const string &text) {
        info["outcome"] = Json::str(outcome);
        Json result = facts();
        result["insightText"] = Json::str(text);
        return result;
    };
    auto clarify = [&] {
        return notice("CLARIFY",
                      "Please ask the full question again with the month or months. For a spending cut, include "
                      "one category and the percentage to reduce it by.");
    };
    auto incomplete = [&] {
        return notice("INCOMPLETE", "Some amounts could not be valued. I can’t calculate savings reliably.");
    };
    auto kind = field(request, "kind").sval;
    if (field(request, "today").sval != now.iso() || field(args, "kind").sval == "INCOME")
        return clarify();
    auto actual = [&](Range range) {
        Actual a;
        for (auto &line : lines)
            if (range.contains(line.day)) {
                a.active = true;
                a.valued &=
                    line.valued &&
                    (line.account->currency.empty() || line.account->currency == h.currency || line.tx->rate > 0 ||
                     (!line.tx->splits.empty() &&
                      std::all_of(line.tx->splits.begin(), line.tx->splits.end(), [](auto &s) { return s.rate > 0; })));
                (line.tx->kind == "EXPENSE" ? a.expense : a.income) += line.net;
            }
        return a;
    };
    auto money = [&](Money amount, bool sign = false) {
        Money cents = round_display(h, std::abs(amount), cent);
        string integer = std::to_string(cents / 100);
        for (int i = int(integer.size()) - 3; i > 0; i -= 3)
            integer.insert(i, ",");
        return (amount < 0           ? "-"
                : sign && amount > 0 ? "+"
                                     : "") +
               symbol(h) + integer + "." + std::to_string(100 + cents % 100).substr(1);
    };
    Json result = facts(), visual = amounts(h);
    visual["currencyCode"] = Json::str(h.currency);
    auto row = [&](const string &title, Money value, bool sign = false) {
        auto item = visual_row(title, value);
        item["formatted"] = Json::str(money(value, sign));
        visual["rows"].aval.push_back(item);
    };
    if (tool == "SPENDING_TREND") {
        if (kind != "HISTORY" || args.find("filter"))
            return clarify();
        current.last = now.serial();
        string heading = "Actual savings (income minus spending)\n" + label(current) + " · " + h.currency;
        if (field(request, "afterCut").bval)
            heading += "\nExcludes the hypothetical cut.";
        string text = heading;
        Json points = Json::array();
        for (int m = -5; m <= 0; ++m) {
            auto range = month_range(now, m);
            bool partial = range.last > now.serial();
            if (partial)
                range.last = now.serial();
            auto data = actual(range);
            if (!data.valued)
                return incomplete();
            auto date = Date::from(range.first);
            string title = month_name(date) + " " + std::to_string(date.year) + (partial ? " (month to date)" : "");
            text += "\n" + title + " · " + (data.active ? money(data.savings()) : "No activity recorded");
            if (data.active)
                points.aval.push_back(Json::object({{"date", Json::str(date.iso())},
                                                    {"label", Json::str(title)},
                                                    {"amount", Json::integer(data.savings())},
                                                    {"formatted", Json::str(money(data.savings()))},
                                                    {"partial", Json::boolean(partial)}}));
        }
        info["afterCut"] = Json::boolean(field(request, "afterCut").bval);
        if (points.aval.empty())
            return notice("NO_HISTORY", text);
        info["history"] = points;
        for (auto &point : info["history"].aval) {
            point.oval.erase("label");
            point.oval.erase("formatted");
        }
        result["periods"] = Json::array({current.json()});
        if (points.aval.size() == 6)
            result["visual"] = Json::object({{"kind", Json::str("SAVINGS")},
                                             {"symbol", Json::str(symbol(h))},
                                             {"summary", Json::str(heading)},
                                             {"points", points}});
        result["insightText"] = Json::str(text);
        return result;
    }
    if (tool == "SPENDING_SUMMARY") {
        auto percent = field(request, "percent").ival;
        auto filter = utf8_lower(field(args, "filter").sval);
        current.last = std::min(current.last, now.serial());
        if (kind != "CUT" || percent < 1 || percent > 100 || filter.empty() ||
            (args.find("groupBy") && args.at("groupBy").sval != "CATEGORY") || current.first > current.last ||
            Date::from(current.first).day != 1 ||
            current.last != std::min(month_range(Date::from(current.first)).last, now.serial()))
            return clarify();
        static const map<string, vector<string>> restaurants = {
            {"en", {"restaurants", "restaurants & cafes", "restaurant"}},
            {"uk", {"ресторани", "ресторани та кафе", "ресторан", "ресторанах", "ресторанів"}},
            {"de", {"restaurants", "restaurants & cafés", "restaurant"}},
            {"fr", {"restaurants", "restaurants & cafés", "restaurant"}},
            {"es", {"restaurantes", "restaurantes & cafés", "restaurante"}}};
        auto found = resolve(h, filter, true);
        vector<string> names{filter};
        if (found.empty() && restaurants.count(h.locale)) {
            const auto &aliases = restaurants.at(h.locale);
            if (filter == aliases.front() || std::find(aliases.begin() + 2, aliases.end(), filter) != aliases.end())
                for (const auto &alias : {aliases[0], aliases[1]}) {
                    if (alias == filter)
                        continue;
                    names.push_back(alias);
                    auto matches = resolve(h, alias, true);
                    found.insert(found.end(), matches.begin(), matches.end());
                }
        }
        if (found.size() != 1 || found.front().source != "category")
            return notice(
                "UNKNOWN_CATEGORY",
                "I couldn’t identify one expense category. Repeat the question with the exact category name.");
        string name = display_title(found.front().name);
        Money selected = 0;
        for (auto &line : lines)
            if (current.contains(line.day) && line.tx->kind == "EXPENSE") {
                const auto merchant = utf8_lower(trim(line.tx->title.empty() ? line.tx->comment : line.tx->title));
                if (std::find(names.begin(), names.end(), merchant) != names.end())
                    return notice(
                        "AMBIGUOUS_CATEGORY",
                        "That name matches both a merchant and an expense category. I can’t calculate this cut.");
                if (line.category == found.front().key)
                    selected += line.net;
            }
        auto data = actual(current);
        if (!data.valued)
            return incomplete();
        if (selected <= 0) {
            info["title"] = Json::str(name);
            info["from"] = current.json().aval[0];
            info["to"] = current.json().aval[1];
            return notice("NO_SPENDING", label(current) + "\n" + name + "\nNo net spending to reduce.");
        }
        auto safe = [](Money value) { return std::abs(value) <= 9007199254740991LL; };
        if (!safe(selected) || selected % cent)
            return incomplete();
        info["percent"] = Json::integer(percent);
        Money reduction = std::llround(double(selected) / cent * percent / 100) * cent, net = data.savings(),
              projected = net + reduction;
        if (!safe(data.income) || !safe(data.expense) || !safe(net) || !safe(projected))
            return incomplete();
        string scenario = std::to_string(percent) + "% less spending on " + name + ", all else unchanged.";
        string text =
            reduction
                ? "You would save " + money(reduction) + " more, bringing net savings to " + money(projected) + "."
                : "After rounding, the cut would add " + money(0) + ". Net savings would stay at " + money(net) + ".";
        result["insightText"] =
            Json::str(text + "\n" + scenario + "\n\n" + label(current) + "\nOriginal category spending · " +
                      money(selected) + "\nActual savings · " + money(net));
        result["names"] = Json::array({Json::str(name)});
        result["periods"] = Json::array({current.json()});
        visual["tableSummary"] = Json::str(scenario + "\n" + label(current) + " · " + h.currency);
        row("Original category spending", selected);
        row("Actual savings", net);
        row("Additional savings", reduction, true);
        row("Hypothetical savings", projected);
        result["visual"] = visual;
        return result;
    }
    if ((kind != "CHANGE" && kind != "NOTABLE") || args.find("filter") || current.unit != 1 || prior.unit != 1 ||
        current.first == prior.first || current.last > now.serial() || prior.last > now.serial())
        return clarify();
    auto a = actual(current), b = actual(prior);
    if (!a.valued || !b.valued)
        return incomplete();
    if (!a.active || !b.active) {
        info["missing"] = Json::array();
        if (!a.active)
            info["missing"].aval.push_back(current.json());
        if (!b.active)
            info["missing"].aval.push_back(prior.json());
        return notice("NO_COMPARISON", string("No comparison possible. No income or spending recorded") +
                                           (a.active ? "" : "\n" + label(current)) +
                                           (b.active ? "" : "\n" + label(prior)));
    }
    Money income = a.income - b.income, expense = a.expense - b.expense, delta = income - expense;
    bool deficit = a.savings() < 0 || b.savings() < 0,
         unequal = current.last - current.first != prior.last - prior.first;
    bool same = current.incomplete && !unequal && Date::from(prior.first).shift(1).serial() == current.first;
    info["savings"] = Json::integer(a.savings());
    info["previousSavings"] = Json::integer(b.savings());
    info["incomeChange"] = Json::integer(income);
    info["spendingChange"] = Json::integer(expense);
    info["samePointLastMonth"] = Json::boolean(same);
    info["unequal"] = Json::boolean(unequal);
    auto change = [&](Money n) {
        return n ? (n > 0 ? " rose by " : " fell by ") + money(std::abs(n)) : string(" was unchanged");
    };
    string text = !income && !expense ? "Net savings, income and spending were unchanged"
                  : !delta            ? "Net savings stayed the same"
                  : deficit           ? "Net savings" + change(delta)
                                      : "You saved " + money(std::abs(delta)) + (delta > 0 ? " more" : " less");
    if (same)
        text += deficit || !delta ? " compared with the same period last month" : " than at this point last month";
    if (income || expense)
        text += ". Income" + change(income) + " and spending" + change(expense);
    text += ".\n\nSavings\n" + label(current) + " · " + money(a.savings()) + "\n" + label(prior) + " · " +
            money(b.savings());
    string length = unequal ? "\nThe periods cover different numbers of days." : "";
    text += length;
    Json scope = Json::object();
    auto movers = spending(h, lines, now, tool, args, current, prior, scope, true);
    info["movers"] = field(movers, "rows");
    auto titled = [&](const string &name, const string &untitled) {
        auto title = display_title(name);
        return title.empty() ? localized(h, untitled) : title;
    };
    if (!field(movers, "rows").aval.empty())
        text += "\n\nLargest spending changes by category";
    for (auto &item : field(movers, "rows").aval)
        text += "\n" + titled(item.at("category").sval, "CATEGORY") + " · " + money(item.at("change").ival, true);
    if (kind == "NOTABLE") {
        auto purchase = find_transactions(h, lines, Json::object({{"largest", Json::boolean(true)}}), current, true);
        for (auto &item : field(purchase, "rows").aval) {
            info["purchase"] = item;
            info["purchase"].oval.erase("type");
            auto d = Date::parse(item.at("date").sval);
            text += "\nLargest purchase after refunds (included in spending)\n" + month_name(d) + " " +
                    std::to_string(d.day) + ", " + std::to_string(d.year) + " · " + titled(item.at("title").sval, "MERCHANT") + " · " +
                    money(item.at("amount").ival);
        }
    } else {
        visual["tableSummary"] = Json::str("Savings · " + h.currency + length);
        row(label(current), a.savings());
        row(label(prior), b.savings());
        row("Change in savings", delta, true);
        row("Change in income", income, true);
        row("Change in spending", expense, true);
        result["visual"] = visual;
    }
    result["periods"] = Json::array({current.json(), prior.json()});
    result["insightText"] = Json::str(text);
    return result;
}
}
