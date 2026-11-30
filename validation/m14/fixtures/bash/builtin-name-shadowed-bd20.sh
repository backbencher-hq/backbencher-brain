#!/usr/bin/env bash
# BD20: a DECLARATION outranks a BUILTIN NAME.
#
# `if (SHELL_BUILTINS.has(cmdName)) return` is a bare SPELLING test. Suppressing a real
# builtin is right — `cd` is not a project symbol. But bash resolves a FUNCTION before a
# builtin, so a file that declares `test()` SHADOWS it and every call to it is a call to
# that declaration:
#
#     test() { echo SHADOWED; }
#     test            -> SHADOWED        (verified by RUNNING bash)
#
# The name match dropped 51 call sites over the whole admitted population, all of them
# real edges to a declaration in the edge's own file:
#   test   1 file   35 sites  (duckdb/test/sqlite/validate_tags_usage.sh:40 declares it)
#   help   6 files  14 sites  (docker/hack/vendor.sh:77 declares it, called at :93)
#   popd   1 file    1 site
#   pushd  1 file    1 site
#
# This fixture pins BOTH halves:
#   REQUIRE  a call to a shadowed name emits `calls`, marked isFunctionCall, NOT external
#   FORBID   a call to a builtin that this file does NOT shadow stays suppressed

# --- shadowed declarations: these calls MUST emit edges ----------------------
test() {
  echo "shadowed test"
}

help() {
  echo "shadowed help"
}

# --- calls to the shadowed names --------------------------------------------
test "an argument"
help

# --- an unshadowed builtin: no edge -----------------------------------------
cd /tmp
echo "unshadowed builtins stay suppressed"
