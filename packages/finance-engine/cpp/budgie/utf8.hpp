#pragma once

#include <cstdint>
#include <string>
#include <string_view>

namespace budgie {

inline bool utf8_next(std::string_view s, std::size_t& pos, uint32_t& cp) {
    if (pos >= s.size()) return false;
    uint8_t c0 = static_cast<uint8_t>(s[pos]);
    if (c0 < 0x80u) {
        cp = c0;
        pos += 1;
        return true;
    }
    if ((c0 & 0xe0u) == 0xc0u && pos + 1 < s.size()) {
        uint8_t c1 = static_cast<uint8_t>(s[pos + 1]);
        if ((c1 & 0xc0u) == 0x80u) {
            cp = ((c0 & 0x1fu) << 6) | (c1 & 0x3fu);
            pos += 2;
            return true;
        }
    }
    if ((c0 & 0xf0u) == 0xe0u && pos + 2 < s.size()) {
        uint8_t c1 = static_cast<uint8_t>(s[pos + 1]);
        uint8_t c2 = static_cast<uint8_t>(s[pos + 2]);
        if ((c1 & 0xc0u) == 0x80u && (c2 & 0xc0u) == 0x80u) {
            cp = ((c0 & 0x0fu) << 12) | ((c1 & 0x3fu) << 6) | (c2 & 0x3fu);
            pos += 3;
            return true;
        }
    }
    if ((c0 & 0xf8u) == 0xf0u && pos + 3 < s.size()) {
        uint8_t c1 = static_cast<uint8_t>(s[pos + 1]);
        uint8_t c2 = static_cast<uint8_t>(s[pos + 2]);
        uint8_t c3 = static_cast<uint8_t>(s[pos + 3]);
        if ((c1 & 0xc0u) == 0x80u && (c2 & 0xc0u) == 0x80u && (c3 & 0xc0u) == 0x80u) {
            cp = ((c0 & 0x07u) << 18) | ((c1 & 0x3fu) << 12) | ((c2 & 0x3fu) << 6) | (c3 & 0x3fu);
            pos += 4;
            return true;
        }
    }
    cp = c0;
    pos += 1;
    return true;
}

inline void utf8_append(std::string& out, uint32_t cp) {
    if (cp < 0x80u) {
        out.push_back(static_cast<char>(cp));
    } else if (cp < 0x800u) {
        out.push_back(static_cast<char>(0xc0u | (cp >> 6)));
        out.push_back(static_cast<char>(0x80u | (cp & 0x3fu)));
    } else if (cp < 0x10000u) {
        out.push_back(static_cast<char>(0xe0u | (cp >> 12)));
        out.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3fu)));
        out.push_back(static_cast<char>(0x80u | (cp & 0x3fu)));
    } else {
        out.push_back(static_cast<char>(0xf0u | (cp >> 18)));
        out.push_back(static_cast<char>(0x80u | ((cp >> 12) & 0x3fu)));
        out.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3fu)));
        out.push_back(static_cast<char>(0x80u | (cp & 0x3fu)));
    }
}

inline bool is_space_separator(uint32_t cp) {
    return cp == 0x20 || cp == 0xa0 || cp == 0x1680 || (cp >= 0x2000 && cp <= 0x200a) ||
           cp == 0x202f || cp == 0x205f || cp == 0x3000;
}

inline bool is_unicode_space(uint32_t cp) {
    return is_space_separator(cp) || (cp >= 0x09 && cp <= 0x0d) || cp == 0x2028 || cp == 0x2029 || cp == 0xfeff;
}

inline uint32_t greek_lower(uint32_t cp) {
    if (cp >= 0x03d8 && cp <= 0x03ee && !(cp & 1)) return cp + 1;
    static constexpr struct { uint32_t first, last; int offset; } ranges[] = {
        {0x0370, 0x0370, 1}, {0x0372, 0x0372, 1}, {0x0376, 0x0376, 1}, {0x037f, 0x037f, 116},
        {0x0386, 0x0386, 38}, {0x0388, 0x038a, 37}, {0x038c, 0x038c, 64}, {0x038e, 0x038f, 63},
        {0x0391, 0x03a1, 32}, {0x03a3, 0x03ab, 32}, {0x03cf, 0x03cf, 8}, {0x03f4, 0x03f4, -60},
        {0x03f7, 0x03f7, 1}, {0x03f9, 0x03f9, -7}, {0x03fa, 0x03fa, 1}, {0x03fd, 0x03ff, -130},
        {0x1f08, 0x1f0f, -8}, {0x1f18, 0x1f1d, -8}, {0x1f28, 0x1f2f, -8}, {0x1f38, 0x1f3f, -8},
        {0x1f48, 0x1f4d, -8}, {0x1f59, 0x1f59, -8}, {0x1f5b, 0x1f5b, -8}, {0x1f5d, 0x1f5d, -8},
        {0x1f5f, 0x1f5f, -8}, {0x1f68, 0x1f6f, -8}, {0x1f88, 0x1f8f, -8}, {0x1f98, 0x1f9f, -8},
        {0x1fa8, 0x1faf, -8}, {0x1fb8, 0x1fb9, -8}, {0x1fba, 0x1fbb, -74}, {0x1fbc, 0x1fbc, -9},
        {0x1fc8, 0x1fcb, -86}, {0x1fcc, 0x1fcc, -9}, {0x1fd8, 0x1fd9, -8}, {0x1fda, 0x1fdb, -100},
        {0x1fe8, 0x1fe9, -8}, {0x1fea, 0x1feb, -112}, {0x1fec, 0x1fec, -7}, {0x1ff8, 0x1ff9, -128},
        {0x1ffa, 0x1ffb, -126}, {0x1ffc, 0x1ffc, -9}
    };
    for (auto range : ranges)
        if (cp >= range.first && cp <= range.last) return cp + range.offset;
    return cp;
}

inline std::string utf8_lower(std::string_view input, bool fold = false) {
    std::string out;
    out.reserve(input.size());
    std::size_t pos = 0;
    uint32_t cp = 0;
    while (utf8_next(input, pos, cp)) {
        if (cp >= 'A' && cp <= 'Z') {
            out.push_back(static_cast<char>(cp + 32));
        } else if (fold && (cp == 0x00dfu || cp == 0x1e9eu)) {
            out.append("ss");
        } else if ((cp >= 0x00c0u && cp <= 0x00d6u) || (cp >= 0x00d8u && cp <= 0x00deu)) {
            utf8_append(out, cp + 0x20u);
        } else if (cp == 0x1e9eu) {
            utf8_append(out, 0x00dfu);
        } else if (cp == 0x0130u) {
            out.append("i\xcc\x87");
        } else if (((cp >= 0x0100 && cp <= 0x012f) || (cp >= 0x0132 && cp <= 0x0137) ||
                    (cp >= 0x014a && cp <= 0x0177) || (cp >= 0x0218 && cp <= 0x021b) ||
                    (cp >= 0x1e00 && cp <= 0x1e95) || (cp >= 0x1ea0 && cp <= 0x1eff)) && !(cp & 1)) {
            utf8_append(out, cp + 1);
        } else if (((cp >= 0x0139 && cp <= 0x0148) || (cp >= 0x0179 && cp <= 0x017e)) && (cp & 1)) {
            utf8_append(out, cp + 1);
        } else if (cp == 0x0178u) {
            utf8_append(out, 0x00ffu);
        } else if ((cp >= 0x0370 && cp <= 0x03ff) || (cp >= 0x1f00 && cp <= 0x1fff)) {
            if (cp == 0x03a3 && !fold && pos > 2) {
                auto cased = [](uint32_t c) {
                    return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= 0x00c0 && c <= 0x02af) ||
                           (c >= 0x0370 && c <= 0x052f) || (c >= 0x1e00 && c <= 0x1fff);
                };
                size_t before = pos - 3, after = pos;
                while (before && (input[before] & 0xc0) == 0x80) --before;
                uint32_t previous, next;
                if (utf8_next(input, before, previous) && cased(previous) &&
                    (!utf8_next(input, after, next) || !cased(next))) cp = 0x03c2;
            }
            utf8_append(out, greek_lower(cp));
        } else if (cp >= 0x0410u && cp <= 0x042fu) {
            utf8_append(out, cp + 0x20u);
        } else if (cp >= 0x0400u && cp <= 0x040fu) {
            utf8_append(out, cp + 0x50u);
        } else if (cp == 0x0490u) {
            utf8_append(out, 0x0491u);
        } else if (fold && (cp == 0x2018u || cp == 0x2019u)) {
            out.push_back('\'');
        } else if (fold && (cp == 0x201cu || cp == 0x201du || cp == 0x201eu || cp == 0x00abu || cp == 0x00bbu)) {
            out.push_back('"');
        } else {
            utf8_append(out, cp);
        }
    }
    return out;
}

inline std::string utf8_casefold(std::string_view input) { return utf8_lower(input, true); }

inline std::string normalize_text(std::string_view input) {
    std::string folded = utf8_casefold(input);
    std::string out;
    out.reserve(folded.size());
    std::size_t pos = 0;
    uint32_t cp = 0;
    bool in_space = true;
    while (utf8_next(folded, pos, cp)) {
        if (is_unicode_space(cp)) {
            if (!in_space) {
                out.push_back(' ');
                in_space = true;
            }
        } else {
            utf8_append(out, cp);
            in_space = false;
        }
    }
    if (!out.empty() && out.back() == ' ') out.pop_back();
    return out;
}

inline bool icontains_utf8(std::string_view haystack, std::string_view needle) {
    if (needle.empty()) return true;
    return utf8_lower(haystack).find(utf8_lower(needle)) != std::string::npos;
}

}  // namespace budgie
