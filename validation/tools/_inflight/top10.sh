cd <corpus-root>/mcp/backbencher-brain
export BB_NO_AUTO_REFRESH=1
for q in "where is payment verified" "how is wallet balance recomputed" "where is the deep link handler"; do
  timeout 120 npx tsx src/cli/index.ts tool bb_ask --dir <corpus-root>/SampleApp --args "{\"query\":\"$q\",\"limit\":10}" 2>/dev/null | grep -oE "File: [^ ]+" | sed 's/File: //'
  echo "---"
done
