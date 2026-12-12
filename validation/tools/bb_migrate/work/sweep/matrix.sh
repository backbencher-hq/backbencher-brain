#!/usr/bin/env bash
# MODE x OPTION MATRIX (done-gate 2) — every selector, both formats, the refusals,
# and the union/dedup rules. Each row: exit code + a fact read back from the answer.
set -u
cd <corpus-root>/mcp/backbencher-brain
export BB_NO_AUTO_REFRESH=1
D=<corpus-root>/bettercap
run() { BB_DATA_DIR=$PWD/.bbdata-readonly node bin/bb tool bb_migrate --dir "$D" --args "$1" 2>&1; }
row() { printf '%-52s %s\n' "$1" "$2"; }

out=$(run '{"symbolNames":["ParamType"],"targetLanguage":"rust","format":"json"}'); e=$?
plans=$(echo "$out" | python3 -c "import json,sys;d=json.load(sys.stdin);print(len(d['plans']))" 2>/dev/null)
row "symbolNames + rust/json" "exit=$e plans=$plans"

out=$(run '{"symbolName":"ParamType","targetLanguage":"rust","format":"json"}'); e=$?
row "symbolName (legacy alias)" "exit=$e plans=$(echo "$out" | python3 -c "import json,sys;print(len(json.load(sys.stdin)['plans']))" 2>/dev/null)"

out=$(run '{"paths":["session/module_param.go"],"targetLanguage":"python","format":"json"}'); e=$?
row "paths + python" "exit=$e plans=$(echo "$out" | python3 -c "import json,sys;print(len(json.load(sys.stdin)['plans']))" 2>/dev/null)"

out=$(run '{"symbolIds":["4c7590f1cba319aac298a50453c0ec440f2dc857:session/module_param.go:ParamType:15"],"targetLanguage":"rust","format":"json"}'); e=$?
row "symbolIds + rust" "exit=$e plans=$(echo "$out" | python3 -c "import json,sys;print(len(json.load(sys.stdin)['plans']))" 2>/dev/null)"

out=$(run '{"paths":["session"],"targetLanguage":"rust","format":"text"}'); e=$?
row "format=text" "exit=$e has_methodology=$(echo "$out" | grep -c '^methodology:')"

out=$(run '{"paths":["session"],"targetLanguage":"rust"}'); e=$?
row "format default (absent) -> text" "exit=$e has_methodology=$(echo "$out" | grep -c '^methodology:')"

# union, not replacement: paths cohort + one symbol named inside it
out=$(run '{"paths":["session/module_param.go"],"symbolNames":["Description"],"targetLanguage":"rust","format":"json"}'); e=$?
row "paths UNION symbolNames" "exit=$e $(echo "$out" | python3 -c "import json,sys;d=json.load(sys.stdin);t=d['truncation'];print('requested=%s returned=%s dedup=%s'%(t['requested'],t['returned'],t['deduplicated']))" 2>/dev/null)"

# an absolute path inside the project is accepted
out=$(run '{"paths":["<corpus-root>/bettercap/session/module_param.go"],"targetLanguage":"rust","format":"json"}'); e=$?
row "absolute path inside project" "exit=$e plans=$(echo "$out" | python3 -c "import json,sys;print(len(json.load(sys.stdin)['plans']))" 2>/dev/null)"

# refusals
out=$(run '{"symbolNames":[""],"targetLanguage":"rust"}'); row "blank entry in symbolNames" "exit=$? refused=$(echo "$out" | grep -c 'blank entry')"
out=$(run '{"paths":["session"],"targetLanguage":"  "}'); row "whitespace targetLanguage" "exit=$? refused=$(echo "$out" | grep -c 'non-empty language')"
out=$(run '{"targetLanguage":"rust"}'); row "no selector at all" "exit=$? refused=$(echo "$out" | grep -c 'requires one of')"
out=$(run '{"paths":["nope/x"],"targetLanguage":"rust"}'); row "unmatched path" "exit=$? refused=$(echo "$out" | grep -c 'no indexed file matches')"
out=$(run '{"symbolIds":["p:x.go:Nope:1"],"targetLanguage":"rust"}'); row "fabricated symbolId" "exit=$? refused=$(echo "$out" | grep -c 'no indexed symbol carries')"
out=$(run '{"symbolNames":["session"],"targetLanguage":"rust","format":"json"}'); e=$?
row "ambiguous name -> candidates" "exit=$e cands=$(echo "$out" | python3 -c "import json,sys;d=json.load(sys.stdin);print(len(d['unsupported'][0].get('candidates',[])))" 2>/dev/null)"
out=$(run '{"symbolNames":["ZzNoSuchSymbolZz"],"targetLanguage":"rust","format":"json"}'); e=$?
row "name matching nothing (in-band)" "exit=$e reason=$(echo "$out" | python3 -c "import json,sys;d=json.load(sys.stdin);print(d['unsupported'][0]['unsupportedReason'] if d['unsupported'] else 'none')" 2>/dev/null)"
out=$(run '{"symbolNames":["ParamType","ZzNoSuchSymbolZz"],"targetLanguage":"rust"}'); e=$?
row "MIXED one real + one absent (declared)" "exit=$e says=$(echo "$out" | grep -c 'refused: 1 of 2 requested')"
out=$(run '{"paths":["session"],"targetLanguage":"klingon","format":"json"}'); e=$?
row "unknown target refused by name" "exit=$e plans=$(echo "$out" | python3 -c "import json,sys;d=json.load(sys.stdin);print(len(d['plans']))" 2>/dev/null) reason=$(echo "$out" | python3 -c "import json,sys;d=json.load(sys.stdin);print(d['unsupported'][0]['unsupportedReason'])" 2>/dev/null)"
