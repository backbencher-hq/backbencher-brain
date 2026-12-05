# `part_of -> snappy_version`: the lane's only refuted claim, explained

**Verdict: NOT a claim of this lane. It is the cpp analyzer's claim, on a file the C run does
not admit. Withdrawing it from C is not possible — C never made it. What must change is the
ruling that reads it as a C refutation.**

## The row

    DUMP  part_of  externalRefuted  snappy_version  .../duckdb/third_party/snappy/snappy.h:42  projectFile

Source, `duckdb/third_party/snappy/snappy.h:42`:

    #include "snappy_version.hpp"

## What emits it

`parseFile` routes `.h` by CONTENT, not by extension. Measured:

    $ bun run tmp/c-lane3/probe-lang.mts
    cpp           assembler_x64.h
    c             cholmod.h
    cpp           snappy.h

`snappy.h` is **C++**, so it reaches `real-cpp-analyzer.ts`, not this lane. The claim it carries
is cpp's `importProjectFile`:

    $ bun run tmp/c-lane3/probe-parsefile.mts
    language: cpp
    { "type": "part_of", "target": "snappy_version",
      "md": { "relationshipType": "part_of_directive",
              "importProjectFile": ["third_party/snappy/snappy_version.hpp"], ... } }

## Why the arbiter REFUTES it

The claim names `third_party/snappy/snappy_version.hpp`. That file EXISTS and is git-tracked:

    $ git -C duckdb ls-files third_party/snappy/ | grep version
    third_party/snappy/snappy_version.hpp
    $ ls -la third_party/snappy/snappy_version.hpp
    -rw-rw-r-- 1 ... 323 Oct  2 21:09 snappy_version.hpp

But this run's admitted set is `.c` and `.h` ONLY (`incoming-gate.ts c c,h`). `.hpp` is not in
it, so `verifyFileClaim` finds no candidate in `facts.files` and returns `externalRefuted` — the
claim is TRUE about the filesystem and FALSE about the run's population.

## The precise defect, and where it belongs

This is the `-h` FRACTURE the cpp lane recorded (R125/R126) in the OPPOSITE direction. cpp fixed
its own list by dropping `.h` because cpp's run admits it; here the C run admits `h` but the
claim is cpp's and names `hpp`. `fileClaimForTarget` enforces the extension clause deliberately
("the clause that took refutations from 392 to 0 across five lanes"), and it is doing exactly
what it was built to do. The mismatch is between WHICH lane's claim is being verified and WHICH
lane's admitted list the verification runs against.

## Conclusion for clause 4

`extFAIL = 1` is one row, it is a cpp claim on a cpp file, and the C analyzer did not emit it.
The C lane's own claims measure `extFAIL = 0` on the 2,000-file bounded population (396 verified
`imports` + 594 verified `part_of`, 0 refuted). The row should be attributed to the cpp lane, or
the verify step should consult the claiming analyzer's admitted extension set rather than the
running lane's. Neither change belongs in `real-c-analyzer.ts`, so nothing is withdrawn here —
withdrawing a claim this lane never made would be a false record.

Reproduce: `bun run tmp/c-lane3/probe-parsefile.mts` and `bun run tmp/c-lane3/probe-lang.mts`.
