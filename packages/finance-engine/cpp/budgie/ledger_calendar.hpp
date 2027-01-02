#pragma once
#include "budgie/json.hpp"
#include <algorithm>
#include <cstdio>

namespace budgie::ledger {
struct Date {
    int year, month, day;
    static int days_before(int year) {
        int y = year - 1;
        return y * 365 + y / 4 - y / 100 + y / 400;
    }
    int length() const {
        static constexpr int lengths[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
        return lengths[month - 1] + (month == 2 && days_before(year + 1) - days_before(year) == 366);
    }
    int serial() const {
        int n = days_before(year) + day - 1;
        for (int m = 1; m < month; ++m)
            n += Date{year, m, 1}.length();
        return n;
    }
    static Date from(int n) {
        int y = int(n / 365.2425) + 1;
        while (days_before(y) > n)
            --y;
        while (days_before(y + 1) <= n)
            ++y;
        Date d{y, 1, n - days_before(y) + 1};
        while (d.day > d.length()) {
            d.day -= d.length();
            ++d.month;
        }
        return d;
    }
    Date shift(int months) const {
        int index = year * 12 + month - 1 + months;
        Date d{index / 12, index % 12 + 1, day};
        d.day = std::min(d.day, d.length());
        return d;
    }
    std::string iso() const {
        char s[40];
        std::snprintf(s, sizeof(s), "%04d-%02d-%02d", year, month, day);
        return s;
    }
    static Date parse(const std::string &s) {
        Date d{};
        if (s.size() != 10 || std::sscanf(s.c_str(), "%4d-%2d-%2d", &d.year, &d.month, &d.day) != 3 || d.year < 100 ||
            d.month < 1 || d.month > 12 || d.day < 1 || d.day > d.length() || d.iso() != s)
            return {};
        return d;
    }
};
struct Range {
    int first = 0, last = 0;
    int unit = -1;
    bool incomplete = false;
    bool contains(int date) const { return first <= date && date <= last; }
    Json json() const { return Json::array({Json::str(Date::from(first).iso()), Json::str(Date::from(last).iso())}); }
};
inline Range month_range(Date date, int offset = 0, int count = 1) {
    date.day = 1;
    return {date.shift(offset).serial(), date.shift(offset + count).serial() - 1};
}
inline Range calendar(Date now, int unit, bool previous) {
    if (unit == 0) {
        int monday = now.serial() / 7 * 7 - (previous ? 7 : 0);
        return {monday, monday + 6};
    }
    now.month = (now.month - 1) / unit * unit + 1;
    return month_range(now, previous ? -unit : 0, unit);
}
inline const Json &field(const Json &obj, const std::string &name) {
    static const Json empty;
    const auto *value = obj.find(name);
    return value ? *value : empty;
}
inline Range period(const Json &input, Date now, bool compare = false) {
    Range range;
    const int today = now.serial();
    if (field(input, "period").sval == "LAST_N_DAYS" && field(input, "days").is_int()) {
        const auto days = input.at("days").ival;
        if (days >= 1 && days <= 366)
            return {today - int(days) + 1, today};
    }
    if (input.is_object()) {
        range.first = Date::parse(field(input, "from").sval).serial();
        range.last = Date::parse(field(input, "to").sval).serial();
        if (range.first <= 0 || range.last < range.first)
            return {};
    } else {
        static const std::map<std::string, int> units = {{"WEEK", 0}, {"MONTH", 1}, {"QUARTER", 3}, {"YEAR", 12}};
        auto pos = input.sval.find('_');
        auto it = units.find(input.sval.substr(pos + 1));
        auto prefix = input.sval.substr(0, pos);
        if (it == units.end() || (prefix != "THIS" && prefix != "LAST"))
            return {};
        range = calendar(now, it->second, prefix == "LAST");
    }
    if (compare) {
        for (int unit : {0, 1, 3, 12}) {
            Range full = calendar(Date::from(range.first), unit, false);
            if (full.first == range.first && full.last == range.last)
                range.unit = unit;
        }
    }
    if ((compare || input.is_object()) && range.first <= today && range.last > today) {
        range.last = today;
        range.incomplete = true;
    }
    return range;
}
}
