#pragma once
#include "budgie/ledger_household.hpp"

namespace budgie::ledger {
inline bool is_cyrillic(uint32_t cp) {
    static constexpr uint32_t boundaries[] = {
        1024, 1157, 1159, 1328, 7296, 7307, 7467, 7468, 7544, 7545, 11744, 11776, 42560, 42656, 65070, 65072, 122928,
        122990, 123023, 123024
    };
    return in_unicode_ranges(cp, boundaries);
}

inline bool has_cyrillic(const string &word) {
    size_t pos = 0;
    uint32_t cp;
    while (utf8_next(word, pos, cp))
        if (is_cyrillic(cp))
            return true;
    return false;
}
inline bool latin_word(const string &word) {
    static constexpr uint32_t boundaries[] = {
        65, 91, 97, 123, 170, 171, 186, 187, 192, 215, 216, 247, 248, 697, 736, 741, 7424, 7462, 7468, 7517, 7522,
        7526, 7531, 7544, 7545, 7615, 7680, 7936, 8305, 8306, 8319, 8320, 8336, 8349, 8490, 8492, 8498, 8499, 8526,
        8527, 8544, 8585, 11360, 11392, 42786, 42888, 42891, 42973, 42993, 43008, 43824, 43867, 43868, 43877, 43878,
        43882, 64256, 64263, 65313, 65339, 65345, 65371, 67456, 67462, 67463, 67505, 67506, 67515, 122624, 122655,
        122661, 122667
    };
    size_t pos = 0;
    uint32_t cp;
    while (utf8_next(word, pos, cp))
        if (!in_unicode_ranges(cp, boundaries))
            return false;
    return !word.empty();
}
inline vector<string> words(const string &s) {
    vector<string> result;
    string word;
    size_t pos = 0;
    uint32_t c = 0;
    while (utf8_next(s, pos, c)) {
        if (is_unicode_letter_or_number(c))
            utf8_append(word, c);
        else if (!word.empty()) {
            result.push_back(word);
            word.clear();
        }
    }
    if (!word.empty())
        result.push_back(word);
    return result;
}
inline std::u16string utf16_units(const string &s) {
    std::u16string units;
    size_t pos = 0;
    uint32_t cp;
    while (utf8_next(s, pos, cp)) {
        if (cp >= 0x10000) {
            cp -= 0x10000;
            units.push_back(0xd800 + (cp >> 10));
            cp = 0xdc00 + (cp & 0x3ff);
        }
        units.push_back(char16_t(cp));
    }
    return units;
}
inline std::u16string stem(const string &s) {
    auto units = utf16_units(s);
    return units.size() < 5 ? u"" : units.substr(0, std::max<size_t>(4, units.size() - 2));
}
inline bool matches(const string &name, const string &needle) {
    auto lower = utf8_lower(name);
    if (lower.find(needle) != string::npos)
        return true;
    auto tokens = words(lower), search = words(needle);
    for (const auto &w : search) {
        auto prefix = stem(w);
        if (std::none_of(tokens.begin(), tokens.end(), [&](const string &t) {
                return t.find(w) != string::npos || (!prefix.empty() && utf16_units(t).find(prefix) == 0);
            }))
            return false;
    }
    return !search.empty();
}
struct Match {
    string source, name, key = {};
    bool exact(const Household &h, const string &needle) const {
        return utf8_lower(name) == needle || (h.english.count(key) && h.english.at(key) == needle);
    }
    bool accepts(const Line &line) const {
        if (source == "category")
            return key == line.category;
        if (source == "account")
            return key == line.account->key ||
                   std::find(line.tx->transfer_accounts.begin(), line.tx->transfer_accounts.end(), key) !=
                       line.tx->transfer_accounts.end();
        if (source == "tag")
            return tagged(*line.tx, key);
        return true;
    }
};
inline vector<Match> resolve(const Household &h, const string &needle, bool exact_only = false) {
    if (needle.empty())
        return {};
    vector<string> categories = h.categories, tags = h.tags, accounts;
    if (h.titles.empty()) {
        map<string, int> counts;
        auto add = [](vector<string> &list, const string &name) {
            if (!name.empty() && std::find(list.begin(), list.end(), name) == list.end())
                list.push_back(name);
        };
        for (const auto &[child, parent] : h.parents) {
            add(categories, parent);
            add(categories, child);
        }
        for (const auto &t : h.transactions) {
            if (t.splits.empty()) {
                add(categories, t.category);
                counts[t.category]++;
            }
            for (const auto &s : t.splits) {
                add(categories, s.category);
                counts[s.category]++;
            }
            for (const auto &tag : t.tags)
                add(tags, tag);
        }
        for (const auto &b : h.budgets) {
            add(categories, b.category);
            add(tags, b.tag);
            for (const auto &limit : b.limits)
                add(categories, limit.first);
        }
        for (const auto &r : h.recurring)
            add(categories, r.category);
        std::stable_sort(categories.begin(), categories.end(),
                         [&](const string &a, const string &b) { return counts[a] > counts[b]; });
    }
    for (const auto &a : h.accounts)
        if (a.searchable)
            accounts.push_back(a.key);
    vector<Match> exact, partial;
    auto search = [&](const string &source, const vector<string> &names) {
        vector<Match> direct, stems;
        for (const auto &key : names) {
            auto name = h.title(key);
            string lower = utf8_lower(name);
            const auto alias = h.english.count(key) ? h.english.at(key) : "";
            if (lower == needle || alias == needle)
                exact.push_back({source, name, key});
            else if (lower.find(needle) != string::npos || alias.find(needle) != string::npos)
                direct.push_back({source, name, key});
            else if (matches(name, needle) || matches(alias, needle)) {
                auto terms = h.search_terms.find(key);
                const auto includes = [&](const std::u16string &part) {
                    return terms != h.search_terms.end() &&
                           std::any_of(terms->second.begin(), terms->second.end(), [&](const string &term) {
                               return utf16_units(term).find(part) != std::u16string::npos;
                           });
                };
                if (includes(utf16_units(needle))) {
                    direct.push_back({source, name, key});
                    continue;
                }
                for (const auto &w : words(needle)) {
                    const auto prefix = stem(w);
                    if (!prefix.empty() && (utf16_units(lower).find(prefix) != std::u16string::npos ||
                                            utf16_units(alias).find(prefix) != std::u16string::npos || includes(prefix))) {
                        stems.push_back({source, name, key});
                        break;
                    }
                }
            }
        }
        if (partial.empty())
            partial = direct.empty() ? stems : direct;
    };
    search("category", categories);
    search("tag", tags);
    search("account", accounts);
    return exact.empty() && !exact_only ? partial : exact;
}
inline Json ambiguous(Json result, const vector<string> &names) {
    result["error"] = Json::str("AMBIGUOUS_FILTER_ASK_USER");
    for (size_t i = 0; i < names.size() && i < 3; i++)
        result["rows"].aval.push_back(Json::object({{"candidate", Json::str(names[i])}}));
    return result;
}
inline string localized(const Household &h, const string &key) {
    static const map<string, vector<string>> names = {
        {"CATEGORY", {"Uncategorized", "Ohne Kategorie", "Без категорії", "Sans catégorie", "Sin categoría"}},
        {"TAG", {"Untagged", "Ohne Tag", "Без мітки", "Sans étiquette", "Sin etiqueta"}},
        {"MERCHANT",
         {"Unknown merchant", "Unbekannter Händler", "Невідомий продавець", "Commerçant inconnu",
          "Comercio desconocido"}},
        {"other", {"Other", "Sonstiges", "Інше", "Autres", "Otros"}}};
    return names.at(key)[h.locale == "de" ? 1 : h.locale == "uk" ? 2 : h.locale == "fr" ? 3 : h.locale == "es" ? 4 : 0];
}
struct Group {
    string title;
    Money amount = 0;
    bool valued = true;
    string key = {};
};
inline vector<Group> groups(const vector<Line> &lines, Range range, const string &kind, const Match &match,
                            const string &by, bool &complete, Money &sum) {
    map<string, Group> raw;
    for (const auto &line : lines) {
        auto &t = *line.tx;
        if (!range.contains(line.day) || t.kind != kind || !match.accepts(line))
            continue;
        sum += line.net;
        complete &= line.valued;
        auto add = [&](const string &key) {
            auto &g = raw[key];
            g.key = key;
            g.title = by == "MERCHANT" ? key : line.household->title(key);
            g.amount += line.net;
            g.valued &= line.valued;
        };
        if (by == "TAG" && t.transfer_fee && t.tags.empty())
            continue;
        if (by == "TAG" && !t.tags.empty()) {
            for (const auto &tag : t.tags)
                add(tag);
        } else if (by == "ACCOUNT")
            add(t.account);
        else if (by == "CATEGORY")
            add(line.category);
        else if (by == "MERCHANT")
            add(t.title.empty() ? t.comment : t.title);
        else
            add("");
    }
    vector<Group> sorted;
    for (const auto &pair : raw)
        if (pair.second.amount || by == "MERCHANT")
            sorted.push_back(pair.second);
    if (by == "MERCHANT")
        std::reverse(sorted.begin(), sorted.end());
    else if (!lines.empty() && !lines.front().household->titles.empty()) {
        std::stable_sort(sorted.begin(), sorted.end(),
                         [](const Group &a, const Group &b) { return a.key.size() < b.key.size(); });
        if (by == "TAG")
            std::reverse(sorted.begin(), sorted.end());
    }
    auto descending = [](const Group &a, const Group &b) { return a.amount > b.amount; };
    std::stable_sort(sorted.begin(), sorted.end(), descending);
    if (by != "MERCHANT")
        return sorted;
    vector<Group> merged;
    map<string, size_t> by_name;
    for (auto &g : sorted) {
        g.title = trim(g.title);
        auto [position, inserted] = by_name.emplace(utf8_lower(g.title), merged.size());
        if (inserted)
            merged.push_back(std::move(g));
        else {
            auto &group = merged[position->second];
            group.amount += g.amount;
            group.valued &= g.valued;
        }
    }
    std::stable_sort(merged.begin(), merged.end(), descending);
    return merged;
}
inline Json find_transactions(const Household &h, const vector<Line> &lines, const Json &args, Range range,
                              bool plan = false) {
    bool largest = field(args, "largest").bval;
    auto query = field(args, "query").sval;
    int limit = largest ? 1 : args.find("limit") ? int(args.at("limit").ival) : 5;
    struct Hit {
        const Transaction *tx;
        const Account *account;
        Money amount = 0, base = 0;
        bool valued = true;
    };
    vector<Hit> hits;
    for (const auto &line : lines) {
        auto &t = *line.tx;
        if (!range.contains(line.day))
            continue;
        if (largest) {
            if (t.kind != "EXPENSE" || (t.fee && !t.purchase_fee))
                continue;
            if (!line.valued)
                return unvalued();
        } else if (t.fee || (!icontains_utf8(t.title, query) && !icontains_utf8(t.comment, query)))
            continue;
        if (hits.empty() || (hits.back().tx != &t && (!largest || t.id.empty() || hits.back().tx->id != t.id)))
            hits.push_back({&t, line.account});
        auto &hit = hits.back();
        hit.amount += largest ? line.net : line.native;
        hit.base += line.gross;
        hit.valued &= line.gross_valued;
    }
    std::reverse(hits.begin(), hits.end());
    std::stable_sort(hits.begin(), hits.end(), [&](const Hit &a, const Hit &b) {
        if (largest && a.amount != b.amount)
            return a.amount > b.amount;
        if (a.tx->time != b.tx->time)
            return a.tx->time > b.tx->time;
        return a.tx->date > b.tx->date;
    });
    Json result = facts();
    result["periods"] = Json::array({range.json()});
    for (const auto &hit : hits) {
        if (largest && hit.amount <= 0)
            continue;
        if (int(result.at("rows").aval.size()) >= limit) {
            if (!largest)
                result["note"] = Json::str("MORE_TRANSACTIONS_AVAILABLE");
            break;
        }
        auto &t = *hit.tx;
        string name = t.title.empty() ? t.comment : t.title;
        if (largest) {
            name = trim(name);
            if (name.empty())
                name = localized(h, "MERCHANT");
        }
        Json row = Json::object(
            {{"date", Json::str(t.date)},
             {"type", Json::str(utf8_lower(t.kind))},
             {"title", Json::str(name)},
             {plan ? "amount" : "amount_minor", plan ? Json::integer(hit.amount) : display(h, hit.amount)}});
        if (!largest && !hit.account->unit.empty()) {
            row.oval.erase("amount_minor");
            row["amount_micro"] = Json::integer(hit.amount);
            row["unit"] = Json::str(hit.account->unit);
        }
        if (!largest && hit.valued && !hit.account->currency.empty() && hit.account->currency != h.currency)
            row["inBase_minor"] = display(h, hit.base);
        result["rows"].aval.push_back(row);
    }
    if (result.at("rows").aval.empty())
        result["note"] = Json::str("NO_MATCHING_TRANSACTIONS");
    return result;
}
inline Json trend(const Household &h, const vector<Line> &lines, Date now, Match match, Json result) {
    Json months = Json::array();
    Money spent = 0, income = 0, peak = 0;
    string peak_month;
    for (int m = -5; m <= 0; ++m) {
        auto range = month_range(now, m);
        Money expense = 0, earned = 0, allExpense = 0, allIncome = 0;
        bool activity = false;
        for (const auto &l : lines)
            if (range.contains(l.day)) {
                bool credit = l.tx->kind == "EXPENSE";
                (credit ? allExpense : allIncome) += l.net;
                activity |= !l.valued;
                if (!match.accepts(l) || (!credit && !match.name.empty()))
                    continue;
                if (!l.valued)
                    return unvalued();
                (credit ? expense : earned) += l.net;
            }
        if (months.aval.empty() && !activity && !allIncome && !allExpense)
            continue;
        if (months.aval.empty())
            result["periods"] = Json::array({month_range(now, m, 1 - m).json()});
        string month = now.shift(m).iso().substr(0, 7);
        months.aval.push_back(Json::object(
            {{"month", Json::str(month)}, {"expense", Json::integer(expense)}, {"income", Json::integer(earned)}}));
        result["rows"].aval.push_back(
            Json::object({{"month", Json::str(month)}, {"spent_minor", display(h, expense)}}));
        if (m < 0) {
            if (peak_month.empty() || expense > peak) {
                peak = expense;
                peak_month = month;
            }
            spent += expense;
            income += earned;
        }
    }
    auto &rows = result["rows"].aval;
    std::reverse(rows.begin(), rows.end());
    if (rows.empty())
        result["note"] = Json::str("NO_MATCHING_TRANSACTIONS");
    if (rows.size() > 1) {
        double count = rows.size() - 1, avg = spent / count, earned = income / count;
        result["average_spent_per_month_minor"] = display(h, avg);
        result["peak_month"] = Json::str(peak_month);
        result["peak_spent_minor"] = display(h, peak);
        if (match.name.empty()) {
            result["average_income_per_month_minor"] = display(h, earned);
            result["average_left_over_per_month_minor"] = display(h, earned - avg);
            if (earned > 0)
                result["left_over_share"] =
                    Json::str(std::to_string(Money(std::floor((earned - avg) / earned * 100 + .5))) + "% of income");
        }
        result["visual"] = Json::object({{"kind", Json::str("MONTHS")},
                                         {"months", months},
                                         {"symbol", Json::str(symbol(h))},
                                         {"average", number(avg)},
                                         {"showIncome", Json::boolean(match.name.empty())}});
    }
    return result;
}
inline Json spending(const Household &h, const vector<Line> &lines, Date now, const string &tool, const Json &args,
                     Range range, Range previous, Json &scope, bool plan = false) {
    bool compare = tool == "COMPARE_PERIODS", summary = tool == "SPENDING_SUMMARY";
    string kind = field(args, "kind").sval == "INCOME" ? "INCOME" : "EXPENSE";
    string by = summary && args.find("groupBy") ? args.at("groupBy").sval : "CATEGORY";
    auto needle = utf8_lower(field(args, "filter").sval);
    auto candidates = resolve(h, needle);
    Json result = facts();
    result["periods"] = Json::array({range.json()});
    scope["filter"] = Json::str(needle);
    scope["kind"] = Json::str(kind);
    scope["by"] = Json::str(by);
    Match match = candidates.empty() ? Match{} : candidates.front();
    bool explicitMerchant = by == "MERCHANT", merchant = false, complete = true;
    vector<Group> selected;
    Money sum = 0;
    if (summary && (explicitMerchant || (!needle.empty() && !match.exact(h, needle)))) {
        Money unused = 0;
        bool valued = true;
        auto all = groups(lines, range, kind, {}, "MERCHANT", valued, unused);
        bool exact = false;
        bool stems = !explicitMerchant || has_cyrillic(needle);
        for (auto &g : all) {
            string name = utf8_lower(g.title);
            if (!needle.empty() && name == needle) {
                selected = {g};
                exact = true;
                break;
            }
            if (needle.empty() ? g.amount != 0 || !g.valued
                : stems        ? matches(name, needle)
                               : name.find(needle) != string::npos)
                selected.push_back(g);
        }
        merchant =
            exact || candidates.empty() || (explicitMerchant && candidates.size() == 1 && match.source != "category");
        if (!merchant && candidates.size() == 1 && match.source == "category" && !match.exact(h, needle)) {
            auto starts = [&](const string &title) {
                for (auto &w : words(utf8_lower(title)))
                    if (w.find(needle) == 0)
                        return true;
                return false;
            };
            bool latin = explicitMerchant && latin_word(needle);
            if (!starts(match.name) && (icontains_utf8(match.name, needle) || latin)) {
                selected.erase(
                    std::remove_if(selected.begin(), selected.end(), [&](const Group &g) { return !starts(g.title); }),
                    selected.end());
                merchant = latin || !selected.empty();
            }
        }
        if (merchant) {
            by = "MERCHANT";
            if (!needle.empty() && selected.empty()) {
                result["error"] = Json::str("FILTER_NOT_FOUND");
                return result;
            }
            match = {"merchant", !needle.empty() && selected.size() == 1 ? selected.front().title : ""};
            for (const auto &g : selected) {
                sum += g.amount;
                complete &= g.valued;
            }
        }
    }
    if (!merchant) {
        if (candidates.size() > 1) {
            vector<string> names;
            for (const auto &c : candidates)
                names.push_back(c.name + " (" + c.source + ")");
            return ambiguous(result, names);
        }
        if (!needle.empty() && candidates.empty()) {
            result["error"] = Json::str("FILTER_NOT_FOUND");
            return result;
        }
        if (explicitMerchant)
            by = "CATEGORY";
    }
    scope["by"] = Json::str(by);
    scope["source"] = Json::str(match.source);
    if (!match.key.empty())
        scope["key"] = Json::str(match.key);
    if (!match.name.empty()) {
        result["names"] = Json::array({Json::str(match.name)});
        scope["filter"] = Json::str(match.name);
    }
    if (tool == "SPENDING_TREND")
        return trend(h, lines, now, match, result);
    if (!merchant)
        selected = groups(lines, range, kind, match, by, complete, sum);
    if (!complete)
        return unvalued();
    result["kind"] = Json::str(utf8_lower(kind));
    if (compare) {
        Money prior = 0;
        auto before = groups(lines, previous, kind, match, by, complete, prior);
        if (!complete)
            return unvalued();
        result["periods"].aval.push_back(previous.json());
        result["current_minor"] = display(h, sum);
        result["previous_minor"] = display(h, prior);
        result["change_minor"] = display(h, sum - prior);
        auto percent = prior > 0 ? Money(std::floor(double(sum - prior) / prior * 100 + .5)) : 0;
        string digits = std::to_string(std::abs(percent));
        for (int i = int(digits.size()) - 3; i > 0; i -= 3)
            digits.insert(i, ",");
        result["change_percent"] = Json::str(prior > 0 ? (percent > 0   ? "+"
                                                          : percent < 0 ? "-"
                                                                        : "") +
                                                             digits + "%"
                                                       : "n/a");
        if (match.name.empty()) {
            for (auto &g : before) {
                auto it = std::find_if(selected.begin(), selected.end(),
                                       [&](const Group &other) { return other.key == g.key; });
                if (it == selected.end())
                    selected.push_back({g.title, -g.amount, true, g.key});
                else
                    it->amount -= g.amount;
            }
            std::stable_sort(selected.begin(), selected.end(),
                             [](const Group &a, const Group &b) { return std::abs(a.amount) > std::abs(b.amount); });
            for (const auto &g : selected)
                if (g.amount && result.at("rows").aval.size() < 4)
                    result["rows"].aval.push_back(Json::object(
                        {{"category", Json::str(g.title.empty() ? localized(h, "CATEGORY") : g.title)},
                         {plan ? "change" : "change_minor", plan ? Json::integer(g.amount) : display(h, g.amount)}}));
        }
        return result;
    }
    if (merchant && !needle.empty())
        result["group_by"] = Json::str("MERCHANT");
    result["total_minor"] = display(h, sum);
    if (selected.empty())
        result["note"] = Json::str("NO_MATCHING_TRANSACTIONS");
    Json visual = amounts(h);
    visual["total"] = Json::integer(sum);
    for (auto &g : selected) {
        string title = trim(g.title);
        if (title.empty())
            title = localized(h, by);
        result["rows"].aval.push_back(
            Json::object({{"name", Json::str(title)}, {"amount_minor", display(h, g.amount)}}));
        visual["rows"].aval.push_back(visual_row(title, g.amount));
    }
    if (selected.size() > 1 || (by == "CATEGORY" && !selected.empty()))
        result["visual"] = visual;
    if (by == "CATEGORY" && kind == "EXPENSE" && needle.empty() && field(args, "period").sval == "THIS_MONTH" &&
        sum > 0 && !selected.empty() && selected.front().amount > 0 && selected.front().amount <= sum)
        result["topCategoryShare"] = number(double(selected.front().amount) / sum);
    return result;
}
}
