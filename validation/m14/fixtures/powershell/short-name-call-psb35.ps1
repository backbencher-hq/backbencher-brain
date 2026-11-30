# PS-B34 — an OPERATOR ALIAS was refusing a COMMAND NAME: `function F { }` + `F(3)` emitted nothing.
# NOTE ON THE FIXTURE NAME: this file is `-psb35` because `psb34` is already taken by
# `overrides-depth-psb34` (PS34, the `overrides` depth hole). The RECORD is PS-B34, so a reader
# following PS-B34 lands on the right section; only the fixture filename needed to move, and it
# moved rather than the record because the record id is cited and the filename is not.
#
# Found by the final pass's author-side review, one branch over from PS-B33. Same pattern, same
# neighbourhood, same class of miss: the lane was green on every gate while a declared function
# that is called had no edge at all.
#
# `FLOW_KEYWORDS` carried `"f", "r"` because `-f` (format) and `-r` (`-replace`) are PowerShell
# OPERATOR aliases, and the emit guard drops any `calls` target whose lowercased leaf is in that
# set. `F` is a perfectly ordinary identifier, so `function F($x) { return $x * 2 }` followed by
# `$y = F(3)` published NO CALL — the operator refused the command name because the test was on a
# SPELLING rather than on a POSITION.
#
# THE POSITIONAL DISTINCTION THE LIST WAS PROTECTING IS ALREADY STRUCTURAL, and that is why the
# two entries are removed rather than made positional: in OPERATOR position the grammar never
# produces a `command_name` at all. `"{0}" -f $x`, `$a -replace 'x','y'` and `Get-X -f "a"` yield
# either no `command_name` or the cmdlet's own. So removing `f`/`r` from the keyword set cannot
# re-admit an operator as a call, and the corpus proves it — `powershell-keyword-census.ts` reads
# 73 files / 4,297 calls / 0 reserved-word targets after the change.
#
# THE CONTROLS ARE THE HALF THAT MATTERS. A fixture asserting only `calls -> F` would also pass a
# fix that deleted the whole keyword list — which is not the fix. So the operator forms are
# asserted IN THE SAME FILE, in both their binary and flag spellings.

function F($x) { return $x * 2 }
function R { return 0 }

# 1. THE DEFECT: a short-named declared function, called. This published nothing.
$y = F(3)
# 2. A second short name, in command position — `R` must not be read as `-replace`.
R

# CONTROLS — the operator spellings, which must still publish no call.
# 3. `-f` as a BINARY OPERATOR.
$formatted = "{0}" -f 1
# 4. `-replace` as a BINARY OPERATOR.
$replaced = "abc" -replace "a", "z"
# 5. `-f` as a FLAG on a cmdlet: the cmdlet is the call, and `f` is not.
Get-Thing -f "a"
