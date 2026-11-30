# PS-B29 — a RANGE LITERAL is not a command, and 224 `calls` rows named one.
#
# PowerShell's range operator is `..`: `1..3` is the array 1, 2, 3. The pinned grammar has NO
# `range_expression` in the tree for the BARE spelling — measured, `foreach ($i in 1..3) { }`
# parses as `foreach_statement > pipeline > pipeline_chain > command > command_name "1..3"`,
# and `$a = 0..255` parses the same text as a `command` sitting on the assignment's
# right-hand side. So a range reaches the generic command branch, and
# `isPlausibleSymbolName` permits `.` (a DECLARED name may contain one), so the branch
# published `calls -> 1..3` — a call to a callee no symbol can have.
#
# It was found by the PSD10 claim census rather than by any fixture, and the way it surfaced
# is the interesting part. The census asks, of every unclaimed command-position `calls` row,
# "would the arbiter VERIFY an externality claim on this?" — and 224 of the 325 candidates
# verified. That looked like the widening PSD10 refused finally paying off. It was the
# opposite: a project declaring nothing of a spelling is not evidence the spelling is
# external, it is evidence the spelling is NOT A NAME. The verified count was the defect
# announcing itself.
#
# The guard tests the name, not the edge type: two or more consecutive dots, at least one
# digit, and NO letter or underscore anywhere (see `looksLikeRangeLiteral`). That shape
# cannot collide with a dotted type path (`System.IO.Path` carries letters), with a
# `.NET`-nested generic, or with a Verb-Noun cmdlet.
#
# THE CONTROLS ARE THE OTHER HALF. A guard that silenced the whole branch would fix the
# defect and delete the lane's `calls` channel, so every case below pairs a range with the
# ordinary form beside it.

# A range in `foreach` — the shape the grammar turns into a bare `command`.
foreach ($i in 1..3) {
    Write-Host $i
}

# A range on an assignment's right-hand side — the SAME text, a different parent.
$ports = 8000..8010

# A range whose endpoint is a VARIABLE. The call edge must go; the READ of `$limit` must
# stay, because that read is the real fact on the line and it is what a fix-by-silencing
# would also remove.
$limit = 4
foreach ($n in 1..$limit) {
    Write-Host $n
}

# AN INDEXED range: `$a[1..5]` is an element access whose KEY is a range. Nothing may be
# published for the range, and the key read is the element-access case's job.
$slots = 0..255
$slice = $slots[1..5]

# CONTROLS — the ordinary forms a too-wide guard would take with it.
# 1. A declared function call.
function Get-Probe { return 1 }
Get-Probe
# 2. A Verb-Noun cmdlet (the hyphen, not the dot, is its shape).
Write-Host "probe"
# 3. A dotted MEMBER call — the `.` that a dots-based guard could mistake for a range.
$slots.Count
# 4. A dotted STATIC/member target on a statement of its own.
[System.Math]::Max(1, 2)

# PS-B30 — a DOTTED NUMERIC RUN in command position. `isPlausibleSymbolName` permits `.`, so
# `1.2.3.4` published `calls -> 1.2.3.4`: numeric-literal recovery promoted to a callee, the
# same class as PS-B24's member leaf. `hasLetter` already withheld the EXTERNAL CLAIM on these
# rows — which is why they arrived at the PSD10 census as unclaimed-and-verifiable — but the
# EDGE stayed, so the graph still named a callee nothing can declare.
$version = 1.2.3.4
