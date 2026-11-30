#!/usr/bin/env bash
# BD22: the trap-handler path had its OWN copy of the builtin guard, and BD20 fixed
# only the main path.
#
# `if (SHELL_BUILTINS.has(firstToken)) continue` appeared twice in this analyzer: once
# for an ordinary command, once inside the `;`-split trap-handler walk. BD20 taught the
# first one that a DECLARATION outranks a builtin name. The second copy was missed, so a
# trap handler naming a function the file declares was dropped with no edge at all.
#
# Bash resolves a function before a builtin, and a trap handler is a real call site, so
# `trap 'help' INT` in a file defining `help()` IS a call to that declaration.
#
# REQUIRE: the shadowed handler emits `calls` with viaTrap and isFunctionCall true
# FORBID:  a handler naming a genuine builtin (`trap 'echo hi'`) emits nothing

help() {
  echo "a function that shadows the help builtin"
}

cleanup() {
  echo "an ordinary handler"
}

trap 'cleanup' EXIT
trap 'help' INT
trap 'help; cleanup' TERM
trap 'echo suppressed' HUP
