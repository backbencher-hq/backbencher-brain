#!/usr/bin/env bash
# BD19: `-f` names a FUNCTION; it does not export one.
#
# `typeset -f NAME` and `declare -f NAME` PRINT a definition and report whether it
# exists. They export nothing. The analyzer treated a bare `-f` as "this is a function
# export" and published `exports -> NAME` for both, which was a FABRICATION: the edge
# asserted an interface the script never declared.
#
# Found by validation/m14/fixtures/bash/probe-bash-fabrication-check.mts over the whole
# admitted population, in exactly two files:
#   ohmyzsh/plugins/safe-paste/safe-paste.plugin.zsh:49
#   ohmyzsh/plugins/zsh-interactive-cd/zsh-interactive-cd.plugin.zsh:146
# — and by no fixture, mutant or inventory check, because none of them asked.
#
# The export claim requires `-f` AND `-x` together (`-fx`, `-xf`) or the `export`
# keyword. Verified against bash itself, not a manual:
#   typeset -f f  -> child cannot call f   (NOT exported)
#   typeset -fx f -> child can call f      (exported)

# --- existence TESTS: must emit NO exports edge -------------------------------
if typeset -f probe_fn > /dev/null; then
  echo "exists"
fi
typeset -f another_probe >/dev/null && echo yes
declare -f third_probe >/dev/null

# --- REAL exports: must emit their edge --------------------------------------
export -f real_exported_fn

typeset -fx typeset_exported_fn

declare -fx declare_exported_fn

typeset -xf reversed_order_fn

# --- neighbouring flags that are NOT exports ---------------------------------
typeset -p PRINT_ATTRS_VAR=1
declare -a ARRAY_VAR
declare -g GLOBAL_VAR=2
readonly READONLY_VAR=3

real_exported_fn() { echo real; }
typeset_exported_fn() { echo typeset; }
declare_exported_fn() { echo declare; }
reversed_order_fn() { echo reversed; }

probe_fn() { echo probe; }
another_probe() { echo another; }
third_probe() { echo third; }
