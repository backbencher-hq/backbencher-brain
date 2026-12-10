#!/usr/bin/env bash
# LATENCY AUDIT SWEEP — compiled dist only (bin/bb -> dist/cli/index.js)
# Sequential runs, ms precision, output size + truncation declarations captured.
export BB_NO_AUTO_REFRESH=1
cd <corpus-root>/mcp/backbencher-brain || exit 1
D=<corpus-root>/SampleApp
OUT=<corpus-root>/mcp/backbencher-brain/validation/tools-future/raw/sweep.jsonl
: > "$OUT"
ts() { date +%s%3N; }

one() { # name run idx args
  local name="$1" run="$2" args="$3"
  local t0 t1 rc ms
  local so; so=$(mktemp); local se; se=$(mktemp)
  t0=$(ts)
  timeout 300 node bin/bb tool "$name" --dir "$D" --args "$args" >"$so" 2>"$se"
  rc=$?
  t1=$(ts)
  ms=$(( t1 - t0 ))
  local outlen errlen
  outlen=$(wc -c <"$so"); errlen=$(wc -c <"$se")
  # pull the tool's own self-reported clock when present
  local selft
  selft=$(grep -o 'this call: total=[0-9]*ms[^)]*)' "$so" 2>/dev/null | head -1 | sed 's/[^0-9]//g' | head -c 12)
  printf '{"tool":"%s","run":%s,"ms":%s,"rc":%s,"outlen":%s,"errlen":%s,"self_ms":%s,"args":%s,"trunc":{"hit":%s},"err":"%s"}\n' \
    "$name" "$run" "$ms" "$rc" "$outlen" "$errlen" "${selft:-null}" \
    "$(printf '%s' "$args" | sed 's/"/\\"/g; s/^/"/; s/$/"/')" \
    "$(grep -qiE 'truncat|timeBudgetExhausted' "$so" && echo true || echo false)" \
    "$(head -c 160 "$se" | tr '\n' ' ' | sed 's/"/\\"/g')" >> "$OUT"
  rm -f "$so" "$se"
}

echo "=== BASELINE: bb --version (module load) ===" >&2
for i in $(seq 10); do
  t0=$(ts); node bin/bb --version >/dev/null 2>&1; t1=$(ts)
  printf '{"tool":"__baseline_version","run":%s,"ms":%s}\n' "$i" "$(( t1-t0 ))" >> "$OUT"
done
echo "=== BASELINE: node -e 0 (bare) ===" >&2
for i in $(seq 5); do
  t0=$(ts); node -e "0" >/dev/null 2>&1; t1=$(ts)
  printf '{"tool":"__baseline_node","run":%s,"ms":%s}\n' "$i" "$(( t1-t0 ))" >> "$OUT"
done

# tool | default-args json
run3() {
  local name="$1" args="$2"
  echo "=== $name ===" >&2
  for r in 1 2 3; do one "$name" "$r" "$args"; done
}

run3 bb_health          '{}'
run3 bb_search          '{"query":"dispose"}'
run3 bb_ask             '{"query":"how does dispose work"}'
run3 bb_patterns        '{}'
run3 bb_security        '{}'
run3 bb_analyze         '{"mode":"stats"}'
run3 bb_graph           '{"symbol":"dispose"}'
run3 bb_impact          '{"symbol":"dispose"}'
run3 bb_cross_language  '{"symbol":"dispose"}'
run3 bb_annotations     '{}'
run3 bb_migrate         '{"symbolNames":["dispose"],"targetLanguage":"rust"}'
run3 bb_doc             '{"mode":"symbol","target":"dispose"}'
run3 bb_visualize       '{"scope":"symbol","target":"dispose"}'
run3 bb_edit            '{"mode":"update","symbolName":"dispose","filePath":"lib/services/mms/mms_realtime.dart","lineStart":318,"dryRun":true,"newContent":"void dispose() {}"}'
run3 bb_index           '{"path":"lib/services/mms/mms_realtime.dart"}'
run3 bb_annotate        '{"symbol":"dispose","path":"lib/services/mms/mms_realtime.dart","body":"latency audit probe","toolIdentity":"latency-audit"}'

echo "=== DONE ===" >&2
