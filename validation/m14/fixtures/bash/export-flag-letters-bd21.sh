#!/usr/bin/env bash
# BD21: the declaration FLAG SCAN matched WHOLE WORDS, so a legal COMBINED flag was invisible.
#
# `declare -ax A`, `typeset -rx R` and `declare -gx G` all export, and all emitted
# NOTHING because the scan compared `child.text === "-x"`. Bash accepts the letters in
# any order and any combination, so the test belongs on the LETTERS, not the word.
#
# SCOPE, verified against bash and NOT assumed: a `local -x` inside a function reaches a
# child spawned INSIDE that function but never the module surface —
#     f(){ local -x FV=1; bash -c 'echo inside=[$FV]'; }   -> inside=[1]
#     f; bash -c 'echo after=[$FV]'                        -> after=[]
# so it is not a module export and this fixture REQUIRES that it emits nothing. The
# fixture harness's own export invariant enforces the same rule from the other side, and
# it caught a first version of this fix that widened the scan to `local`.
#
# REQUIRE: -ax, -rx, -gx each emit `exports`
# FORBID:  local -x (function-local, not module surface) · -a without x · readonly

# --- combined flags that DO export ------------------------------------------
declare -ax COMBINED_ARRAY_EXPORTED=(a b c)

typeset -rx COMBINED_READONLY_EXPORTED=1

declare -gx COMBINED_GLOBAL_EXPORTED=2

# --- NOT module exports ------------------------------------------------------
declare -a ARRAY_PLAIN=(x y)

readonly READONLY_PLAIN=3

f_local_only() {
  local -x FUNCTION_LOCAL_EXPORTED=4
  echo "$FUNCTION_LOCAL_EXPORTED"
}

# --- a plain export still works ---------------------------------------------
export PLAIN_EXPORTED=5
