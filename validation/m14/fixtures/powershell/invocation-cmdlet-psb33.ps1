# PS-B33 — a cmdlet invoked through `&` was published as NOTHING, and a regex decided it.
#
# Found by the FINAL PASS's author-side review, not by a gate, which is the part worth keeping.
# Two separate defects lived on four lines of the invocation-operator branch:
#
#   1. THE EDGE WAS MISSING. The branch carried a comment saying "the oracle does not publish
#      `calls` for cmdlet invocations, so skip them here to avoid fabricating edges the oracle
#      cannot match". That was FALSE and falsifiable with one probe: `derivePowershellEdges`
#      publishes `calls -> Get-ChildItem` for the generic spelling AND for `& Get-ChildItem`
#      alike. So the analyzer emitted the edge in command position and silently dropped the
#      same call spelled through the invocation operator — two branches, two answers, one fact.
#      MEASURED: `& <Verb-Noun>` is 9 sites across 3 corpus files (Receive-Job 7, Get-Command 1,
#      Test-FileCatalog 1). Small; every one was a call the graph did not have.
#
#   2. A REGEX DECIDED A FACT, against the file's own stated policy, and the lane's zero-regex
#      gate was FAILING at HEAD because of it — `1 regex operation / 1 stored literal` — while
#      the page's contract table read "ZERO — 0 regex operations, 0 stored regex literals".
#      So the doc and its enforcing gate disagreed, and nobody had run the gate. The predicate
#      is now `looksLikeCmdletName`, a character loop, and the gate PASSES at 0/0.
#
# The controls are the ones that separate "cmdlet" from every neighbouring shape: a DECLARED
# function through `&` (a real in-project call, which must stay), a bare program (`locale`), an
# executable with a suffix (`foo.exe`), and the same cmdlet in COMMAND POSITION — because the
# defect was the DISAGREEMENT between the two spellings, and a fixture that tested only `&`
# could be satisfied by breaking command position instead.

function Build { return 1 }

# 1. A cmdlet through the invocation operator. THE DEFECT: this published nothing while the
#    identical call without `&` published `calls -> Get-ChildItem`.
& Get-ChildItem -Path .
# 2. The same cmdlet in COMMAND POSITION — the control that the two spellings now agree.
Get-ChildItem -Path .

# 3. A DECLARED function through `&`. An in-project call, and it must not be swept up by any
#    "cmdlets are external" reasoning — `Build` has no hyphen, so it is not a cmdlet name.
& Build
# 4. The same declared function in command position.
Build

# 5. A BARE PROGRAM through `&` — no hyphen, not a cmdlet, still a call (`& locale`).
& locale
# 6. An EXECUTABLE NAME with a suffix — a program the same way, and it must not be mistaken
#    for a cmdlet by its capital letter.
& foo.exe
