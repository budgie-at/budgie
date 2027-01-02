#pragma once

#include <cerrno>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <iomanip>
#include <map>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace budgie {

struct Json {
    enum class Kind { Null, Bool, Int, Double, String, Array, Object };

    Kind kind = Kind::Null;
    bool bval = false;
    int64_t ival = 0;
    double dval = 0.0;
    std::string raw_num;
    std::string sval;
    std::vector<Json> aval;
    std::map<std::string, Json> oval;

    Json() = default;
    static Json null_val() { return Json{}; }
    static Json boolean(bool v) { Json j; j.kind = Kind::Bool; j.bval = v; return j; }
    static Json integer(int64_t v) { Json j; j.kind = Kind::Int; j.ival = v; j.dval = static_cast<double>(v); j.raw_num = std::to_string(v); return j; }
    static Json floating(double v, std::string raw = "") {
        if (!std::isfinite(v)) throw std::runtime_error("json: non-finite number");
        Json j; j.kind = Kind::Double; j.dval = v; j.raw_num = std::move(raw); return j;
    }
    static Json str(std::string v) { Json j; j.kind = Kind::String; j.sval = std::move(v); return j; }
    static Json array(std::vector<Json> v = {}) { Json j; j.kind = Kind::Array; j.aval = std::move(v); return j; }
    static Json object(std::map<std::string, Json> v = {}) { Json j; j.kind = Kind::Object; j.oval = std::move(v); return j; }

    bool is_null() const { return kind == Kind::Null; }
    bool is_bool() const { return kind == Kind::Bool; }
    bool is_int() const { return kind == Kind::Int; }
    bool is_number() const { return kind == Kind::Int || kind == Kind::Double; }
    bool is_string() const { return kind == Kind::String; }
    bool is_array() const { return kind == Kind::Array; }
    bool is_object() const { return kind == Kind::Object; }

    const Json* find(const std::string& key) const {
        if (kind != Kind::Object) return nullptr;
        auto it = oval.find(key);
        return it == oval.end() ? nullptr : &it->second;
    }

    const Json& at(const std::string& key) const {
        const Json* p = find(key);
        if (!p) throw std::runtime_error("json: missing key '" + key + "'");
        return *p;
    }

    Json& operator[](const std::string& key) {
        if (kind != Kind::Object) { kind = Kind::Object; oval.clear(); }
        return oval[key];
    }

    static std::string canonical_decimal(std::string_view raw) {
        bool neg = false;
        std::size_t i = 0;
        if (i < raw.size() && raw[i] == '-') { neg = true; ++i; }
        std::string digits;
        int64_t exp10 = 0;
        bool seen_dot = false;
        while (i < raw.size() && raw[i] != 'e' && raw[i] != 'E') {
            if (raw[i] == '.') {
                seen_dot = true;
            } else {
                digits.push_back(raw[i]);
                if (seen_dot) --exp10;
            }
            ++i;
        }
        if (i < raw.size() && (raw[i] == 'e' || raw[i] == 'E')) {
            ++i;
            int64_t e_sign = 1;
            if (i < raw.size() && raw[i] == '-') { e_sign = -1; ++i; }
            else if (i < raw.size() && raw[i] == '+') { ++i; }
            int64_t e_val = 0;
            while (i < raw.size()) {
                if (e_val < 1000000) e_val = e_val * 10 + (raw[i] - '0');
                ++i;
            }
            exp10 += e_sign * e_val;
        }
        std::size_t lead = 0;
        while (lead < digits.size() && digits[lead] == '0') ++lead;
        digits.erase(0, lead);
        if (digits.empty()) return "0";
        while (!digits.empty() && digits.back() == '0') {
            digits.pop_back();
            ++exp10;
        }
        return (neg ? "-" : "") + digits + "e" + std::to_string(exp10);
    }

    static bool exact_number_equal(const Json& a, const Json& b) {
        if (!a.is_number() || !b.is_number()) return false;
        if (a.is_int() && b.is_int()) return a.ival == b.ival;
        std::string ra = a.raw_num.empty() ? a.dump() : a.raw_num;
        std::string rb = b.raw_num.empty() ? b.dump() : b.raw_num;
        return canonical_decimal(ra) == canonical_decimal(rb);
    }

    bool strict_equal(const Json& other) const {
        if (is_number() && other.is_number()) return exact_number_equal(*this, other);
        if (kind != other.kind) return false;
        switch (kind) {
            case Kind::Null: return true;
            case Kind::Bool: return bval == other.bval;
            case Kind::String: return sval == other.sval;
            case Kind::Array:
                if (aval.size() != other.aval.size()) return false;
                for (std::size_t i = 0; i < aval.size(); ++i) {
                    if (!aval[i].strict_equal(other.aval[i])) return false;
                }
                return true;
            case Kind::Object:
                if (oval.size() != other.oval.size()) return false;
                for (const auto& [k, v] : oval) {
                    auto it = other.oval.find(k);
                    if (it == other.oval.end() || !v.strict_equal(it->second)) return false;
                }
                return true;
            default: return false;
        }
    }

    void dump_to(std::string& out) const {
        switch (kind) {
            case Kind::Null: out.append("null"); break;
            case Kind::Bool: out.append(bval ? "true" : "false"); break;
            case Kind::Int: out.append(std::to_string(ival)); break;
            case Kind::Double: {
                if (!raw_num.empty()) {
                    out.append(raw_num);
                } else {
                    std::ostringstream oss;
                    oss << std::setprecision(15) << dval;
                    out.append(oss.str());
                }
                break;
            }
            case Kind::String: dump_string(sval, out); break;
            case Kind::Array:
                out.push_back('[');
                for (std::size_t i = 0; i < aval.size(); ++i) {
                    if (i) out.push_back(',');
                    aval[i].dump_to(out);
                }
                out.push_back(']');
                break;
            case Kind::Object:
                out.push_back('{');
                bool first = true;
                for (const auto& [k, v] : oval) {
                    if (!first) out.push_back(',');
                    first = false;
                    dump_string(k, out);
                    out.push_back(':');
                    v.dump_to(out);
                }
                out.push_back('}');
                break;
        }
    }

    std::string dump() const {
        std::string out;
        dump_to(out);
        return out;
    }

    static void dump_string(std::string_view s, std::string& out) {
        out.push_back('"');
        static constexpr char kHex[] = "0123456789abcdef";
        for (unsigned char c : s) {
            switch (c) {
                case '"': out.append("\\\""); break;
                case '\\': out.append("\\\\"); break;
                case '\b': out.append("\\b"); break;
                case '\f': out.append("\\f"); break;
                case '\n': out.append("\\n"); break;
                case '\r': out.append("\\r"); break;
                case '\t': out.append("\\t"); break;
                default:
                    if (c < 0x20u) {
                        out.append("\\u00");
                        out.push_back(kHex[(c >> 4) & 0xfu]);
                        out.push_back(kHex[c & 0xfu]);
                    } else {
                        out.push_back(static_cast<char>(c));
                    }
            }
        }
        out.push_back('"');
    }

    static Json parse(std::string_view input) {
        Parser p{input, 0};
        Json v = p.parse_value(0);
        p.skip_ws();
        if (p.pos != p.s.size()) throw std::runtime_error("json: trailing content");
        return v;
    }

private:
    struct Parser {
        std::string_view s;
        std::size_t pos;

        void skip_ws() {
            while (pos < s.size() && (s[pos] == ' ' || s[pos] == '\t' || s[pos] == '\r' || s[pos] == '\n')) ++pos;
        }

        Json parse_value(int depth) {
            if (depth > 64) throw std::runtime_error("json: max depth exceeded");
            skip_ws();
            if (pos >= s.size()) throw std::runtime_error("json: unexpected eof");
            char c = s[pos];
            if (c == '{') return parse_object(depth + 1);
            if (c == '[') return parse_array(depth + 1);
            if (c == '"') return Json::str(parse_string());
            if (c == 't') { expect("true"); return Json::boolean(true); }
            if (c == 'f') { expect("false"); return Json::boolean(false); }
            if (c == 'n') { expect("null"); return Json::null_val(); }
            if (c == '-' || (c >= '0' && c <= '9')) return parse_number();
            throw std::runtime_error("json: unexpected token");
        }

        void expect(std::string_view lit) {
            if (s.substr(pos, lit.size()) != lit) throw std::runtime_error("json: bad literal");
            pos += lit.size();
        }

        static uint32_t parse_hex4(std::string_view s, std::size_t& pos) {
            if (pos + 4 > s.size()) throw std::runtime_error("json: truncated \\u escape");
            uint32_t v = 0;
            for (int i = 0; i < 4; ++i) {
                char c = s[pos++];
                v <<= 4;
                if (c >= '0' && c <= '9') v |= static_cast<uint32_t>(c - '0');
                else if (c >= 'a' && c <= 'f') v |= static_cast<uint32_t>(c - 'a' + 10);
                else if (c >= 'A' && c <= 'F') v |= static_cast<uint32_t>(c - 'A' + 10);
                else throw std::runtime_error("json: invalid hex digit");
            }
            return v;
        }

        static void append_utf8(std::string& out, uint32_t cp) {
            if (cp < 0x80u) out.push_back(static_cast<char>(cp));
            else if (cp < 0x800u) {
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

        std::string parse_string() {
            if (s[pos] != '"') throw std::runtime_error("json: expected '\"'");
            ++pos;
            std::string out;
            while (pos < s.size()) {
                unsigned char c = static_cast<unsigned char>(s[pos++]);
                if (c == '"') return out;
                if (c < 0x20u) throw std::runtime_error("json: unescaped control char");
                if (c != '\\') { out.push_back(static_cast<char>(c)); continue; }
                if (pos >= s.size()) throw std::runtime_error("json: unterminated escape");
                char e = s[pos++];
                switch (e) {
                    case '"': out.push_back('"'); break;
                    case '\\': out.push_back('\\'); break;
                    case '/': out.push_back('/'); break;
                    case 'b': out.push_back('\b'); break;
                    case 'f': out.push_back('\f'); break;
                    case 'n': out.push_back('\n'); break;
                    case 'r': out.push_back('\r'); break;
                    case 't': out.push_back('\t'); break;
                    case 'u': {
                        uint32_t cp = parse_hex4(s, pos);
                        if (cp >= 0xd800u && cp <= 0xdbffu) {
                            if (pos + 2 > s.size() || s[pos] != '\\' || s[pos + 1] != 'u')
                                throw std::runtime_error("json: lone high surrogate");
                            pos += 2;
                            uint32_t lo = parse_hex4(s, pos);
                            if (lo < 0xdc00u || lo > 0xdfffu) throw std::runtime_error("json: bad low surrogate");
                            cp = 0x10000u + (((cp - 0xd800u) << 10) | (lo - 0xdc00u));
                        } else if (cp >= 0xdc00u && cp <= 0xdfffu) {
                            throw std::runtime_error("json: lone low surrogate");
                        }
                        append_utf8(out, cp);
                        break;
                    }
                    default: throw std::runtime_error("json: invalid escape");
                }
            }
            throw std::runtime_error("json: unterminated string");
        }

        Json parse_number() {
            std::size_t start = pos;
            if (s[pos] == '-') ++pos;
            if (pos >= s.size()) throw std::runtime_error("json: invalid number");
            if (s[pos] == '0') {
                ++pos;
                if (pos < s.size() && s[pos] >= '0' && s[pos] <= '9')
                    throw std::runtime_error("json: leading zero");
            } else if (s[pos] >= '1' && s[pos] <= '9') {
                while (pos < s.size() && s[pos] >= '0' && s[pos] <= '9') ++pos;
            } else {
                throw std::runtime_error("json: invalid number");
            }
            bool is_float = false;
            if (pos < s.size() && s[pos] == '.') {
                is_float = true;
                ++pos;
                if (pos >= s.size() || s[pos] < '0' || s[pos] > '9')
                    throw std::runtime_error("json: empty fraction");
                while (pos < s.size() && s[pos] >= '0' && s[pos] <= '9') ++pos;
            }
            if (pos < s.size() && (s[pos] == 'e' || s[pos] == 'E')) {
                is_float = true;
                ++pos;
                if (pos < s.size() && (s[pos] == '+' || s[pos] == '-')) ++pos;
                if (pos >= s.size() || s[pos] < '0' || s[pos] > '9')
                    throw std::runtime_error("json: empty exponent");
                while (pos < s.size() && s[pos] >= '0' && s[pos] <= '9') ++pos;
            }
            std::string raw(s.substr(start, pos - start));
            if (!is_float) {
                char* end = nullptr;
                errno = 0;
                long long v = std::strtoll(raw.c_str(), &end, 10);
                if (errno == 0 && end == raw.c_str() + raw.size()) {
                    Json j = Json::integer(static_cast<int64_t>(v));
                    j.raw_num = raw;
                    return j;
                }
            }
            char* end = nullptr;
            double d = std::strtod(raw.c_str(), &end);
            if (!std::isfinite(d) || end != raw.c_str() + raw.size())
                throw std::runtime_error("json: out-of-range number");
            return Json::floating(d, std::move(raw));
        }

        Json parse_array(int depth) {
            ++pos;
            std::vector<Json> arr;
            skip_ws();
            if (pos < s.size() && s[pos] == ']') { ++pos; return Json::array(std::move(arr)); }
            while (true) {
                arr.push_back(parse_value(depth));
                skip_ws();
                if (pos >= s.size()) throw std::runtime_error("json: unterminated array");
                if (s[pos] == ']') { ++pos; return Json::array(std::move(arr)); }
                if (s[pos] != ',') throw std::runtime_error("json: expected ',' or ']'");
                ++pos;
            }
        }

        Json parse_object(int depth) {
            ++pos;
            std::map<std::string, Json> obj;
            skip_ws();
            if (pos < s.size() && s[pos] == '}') { ++pos; return Json::object(std::move(obj)); }
            while (true) {
                skip_ws();
                if (pos >= s.size() || s[pos] != '"') throw std::runtime_error("json: expected object key");
                std::string key = parse_string();
                skip_ws();
                if (pos >= s.size() || s[pos] != ':') throw std::runtime_error("json: expected ':'");
                ++pos;
                Json val = parse_value(depth);
                if (!obj.emplace(std::move(key), std::move(val)).second)
                    throw std::runtime_error("json: duplicate object key");
                skip_ws();
                if (pos >= s.size()) throw std::runtime_error("json: unterminated object");
                if (s[pos] == '}') { ++pos; return Json::object(std::move(obj)); }
                if (s[pos] != ',') throw std::runtime_error("json: expected ',' or '}'");
                ++pos;
            }
        }
    };
};

}  // namespace budgie
