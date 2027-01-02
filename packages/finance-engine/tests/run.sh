set -eu
binary=$(mktemp)
trap 'rm -f "$binary"' EXIT
"${CXX:-c++}" -std=c++17 -O2 -ffp-contract=off -Wall -Wextra -Werror -Icpp tests/run_tool_json.cpp -o "$binary"
gzip -dc tests/golden.jsonl.gz | "$binary"
