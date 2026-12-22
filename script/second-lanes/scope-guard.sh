#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────────────────────
# SCOPE GUARD — refuse a commit that stages files outside the path you say you own.
#
# ## The defect this exists for, measured three times
#
#   ours -> theirs:  one `git add` of mine picked up `validation/r-lane/…` (caught, unstaged)
#   theirs -> ours:  `827894d1b` "r: the GO runbook"   swept 6 of my second-lanes files
#   theirs -> ours:  `7b165a7a2` "verify chain: …"     swept 6 of my second-lanes files again
#
# Both directions lost the same thing: the COMMIT MESSAGE stopped describing the COMMIT. No content was
# lost, but the next reader bisects the wrong change, and `git show` on "r: the GO runbook" reports
# clojure analyzer guards.
#
# A rule in prose has now failed three times, which is the same count that produced the index mutex.
# So this is a mechanism: it reads the STAGED set and exits non-zero when it finds a path outside the
# scopes you declare.
#
# ## Usage
#
#   script/second-lanes/scope-guard.sh [prefix ...]
#
# With no prefixes, the default owned scopes of this workstream are used. Exit 0 = every staged path is
# inside a declared scope. Exit 1 = at least one is not, and it is named.
# ─────────────────────────────────────────────────────────────────────────────────────────────
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$HERE"

# The scopes this workstream is allowed to write. A lane adds its own analyzer/helper/page to this list
# when the owner assigns it; nothing else belongs to us.
if [ "$#" -gt 0 ]; then
  SCOPE=("$@")
else
  SCOPE=(
    "docs/second-lanes"
    "validation/second-lanes"
    "script/second-lanes"
    "src/ast/real-clojure-analyzer.ts"
    "src/ast/real-solidity-analyzer.ts"
    "src/ast/real-php-analyzer.ts"
    "src/ast/real-erlang-analyzer.ts"
    "src/ast/real-lua-analyzer.ts"
    "src/ast/real-julia-analyzer.ts"
    "src/ast/real-graphql-analyzer.ts"
    "src/ast/real-protobuf-analyzer.ts"
    "src/ast/real-objective-c-analyzer.ts"
    "src/ast/real-scala-analyzer.ts"
    "src/ast/import-resolution.ts"
    # R10 grants each lane "its `<lang>-*.ts` helpers". The list above enumerated the ANALYZER files only,
    # so a legitimate new helper (solidity-external-declaration.ts, S2-13) was refused by the guard that
    # exists to catch FOREIGN paths. A guard narrower than the rule it enforces turns correct work away.
    "src/ast/clojure-*.ts"
    "src/ast/solidity-*.ts"
    "src/ast/php-*.ts"
    "src/ast/erlang-*.ts"
    "src/ast/lua-*.ts"
    "src/ast/julia-*.ts"
    "src/ast/graphql-*.ts"
    "src/ast/protobuf-*.ts"
    "src/ast/objective-c-*.ts"
    "src/ast/scala-*.ts"
    "docs/analyzers/clojure.md"
    "docs/analyzers/solidity.md"
    "docs/analyzers/php.md"
    "docs/analyzers/erlang.md"
    "docs/analyzers/lua.md"
    "docs/analyzers/julia.md"
    "docs/analyzers/graphql.md"
    "docs/analyzers/protobuf.md"
    "docs/analyzers/objective-c.md"
    "docs/analyzers/scala.md"
  )
fi

staged=$(git diff --cached --name-only)
if [ -z "$staged" ]; then
  echo "scope-guard: nothing staged"
  exit 0
fi

outside=()
while IFS= read -r f; do
  [ -z "$f" ] && continue
  ok=0
  for p in "${SCOPE[@]}"; do
    # A scope entry may be a LITERAL path, a DIRECTORY prefix, or a GLOB (`src/ast/solidity-*.ts`).
    # The first version quoted the pattern, so a glob matched only its own text — which made the
    # `<lang>-*.ts` grant from R10 unusable and refused a legitimate helper. `case` globs an UNQUOTED
    # pattern, so the two prefix forms are spelled with variables and the glob is passed through.
    case "$f" in
      "$p") ok=1; break ;;
      "$p"/*) ok=1; break ;;
      $p) ok=1; break ;;
    esac
  done
  [ "$ok" -eq 0 ] && outside+=("$f")
done <<< "$staged"

total=$(printf '%s\n' "$staged" | grep -c . || true)
if [ "${#outside[@]}" -eq 0 ]; then
  echo "scope-guard: OK — all ${total} staged path(s) inside a declared scope"
  exit 0
fi

echo "scope-guard: REFUSED — ${#outside[@]} of ${total} staged path(s) are OUTSIDE this workstream:" >&2
for f in "${outside[@]}"; do echo "    $f" >&2; done
echo "" >&2
echo "  Two agents share this index. Unstage them and re-commit with named paths only:" >&2
echo "    git restore --staged <path>" >&2
echo "  (R13: never 'git add -A' / 'git add .' / 'git commit -a'.)" >&2
exit 1
