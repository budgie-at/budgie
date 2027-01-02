set -eu
binary=$(mktemp)
trap 'rm -f "$binary"' EXIT
"${CXX:-c++}" -std=c++17 -O2 -Icpp tests/run_tool_json.cpp -o "$binary"
"$binary"
