# Run every grep-style accept_cmd against BOTH trees. A proof that also passes on
# the unfixed tree cannot be evidence the fix happened.
cmds=(
'SEM-2|grep -q "embedding_blob IS NOT NULL" src/cli/index.ts'
'NEW-1|! grep -rn 214,122 src/ | grep -v :// | grep -qvE "^[^:]+:[0-9]+: *(//|\*)"'
'DT-1|grep -c "local fallback" docs/indexing/embeddings.md'
'DT-2|grep -q "local vector fallback" docs/BB_ASK.md'
'EN-2|grep -q "target_basis" src/brain/brain-relationship-enrichment.ts'
'SC-11|! grep -qE "^\s*(indexed_at|is_dynamic)\s" src/brain/schema-ddl.ts'
'SC-5|grep -rq "genericParameters" src/ast/ --include=*.ts'
'SC-2|grep -q adjacentDocstring src/ast/real-typescript-analyzer.ts'
'SC-10|grep -q literalApiPath src/ast/real-typescript-analyzer.ts'
'XL-8|grep -q "AN ANALYSIS-LAYER VOCABULARY, NOT A STORED ONE" src/ast/cross-language-intelligence.ts'
'DW-3|bash -c "[ $(git ls-files | grep -c \".scratch-\") -eq 0 ]"'
'DW-2|bash -c "test ! -e script/m14/tmp-anchor.ts && test -e script/tmp-clj-shapes.ts"'
)
printf "%-8s %-6s %-6s %s\n" ID HEAD V024 VERDICT
for e in "${cmds[@]}"; do
  id="${e%%|*}"; cmd="${e#*|}"
  ( cd . && eval "$cmd" >/dev/null 2>&1 ); h=$?
  ( cd .cmp/v024 && eval "$cmd" >/dev/null 2>&1 ); v=$?
  if [ $h -eq 0 ] && [ $v -eq 0 ]; then verdict="NON-DISCRIMINATING (passes on unfixed tree)"; elif [ $h -eq 0 ]; then verdict="discriminating"; else verdict="HEAD FAILS"; fi
  printf "%-8s %-6s %-6s %s\n" "$id" "$h" "$v" "$verdict"
done
