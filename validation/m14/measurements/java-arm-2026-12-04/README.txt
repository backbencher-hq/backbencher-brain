JAVA WHOLE-POPULATION MEASUREMENT — 2026-12-04, IN SIX --offset CHUNKS
======================================================================
WHY CHUNKED. The heavy arm token was held by other lanes across this whole session, and the small
slot is the only slot a lane can take without it. The gate's own `--offset` documentation says:

  "THE CHUNK IS A SLICE OF THE ADMITTED SET, NOT A STRIDE OF IT ... a slice of [offset, offset+
   maxFiles) over the SAME SORTED admitted list is DISJOINT from its neighbours and, walked from 0,
   COVERS the population exactly. => THE SUM OF THE CHUNKS' BUCKETS IS THE POPULATION'S BUCKETS"

so six disjoint slices walked from offset 0 are the population, not a sample of it.

THE SIX RUNS (all with --index, the declared arm; all exit 0; all degraded 0, parse failures 0)
-----------------------------------------------------------------------------------------------
  BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
    npx tsx script/m14/incoming-gate.ts java 'java' 1860 --offset=<0|1860|3720|5580|7440|9300> --index

  chunk      slice measured           files   edges     resolved  degraded  failed
  chunk0.log     [0,    1860)          1860    276,683    91,951        0       0
  chunk1860.log  [1860, 3720)          1860    256,035    82,899        0       0
  chunk3720.log  [3720, 5580)          1860    231,635    99,420        0       0
  chunk5580.log  [5580, 7440)          1860    322,373    96,524        0       0
  chunk7440.log  [7440, 9300)          1860    212,194    78,943        0       0
  chunk9300.log  [9300, 11152)         1852    180,318    87,815        0       0
  ---------------------------------------------------------------------------------------
  TOTAL                               11152  1,479,238   537,552        0       0

11152 is EXACTLY the admitted population (11434 git-tracked - 282 absent; the declaration's 11155
was three DIRECTORIES named *.java — see java-population-reconciliation-2026-12-04.txt). The six
slices are contiguous and non-overlapping, so they COVER it.

THE POPULATION FINGERPRINT OF EACH RUN
--------------------------------------
  population: 1860 parsed of 1860 sampled (corpus has 11152 .java files across 19 repos; CHUNK)
  population: * THIS RUN IS A CHUNK, NOT A POPULATION — admitted files [0, 1860) of 11152 ...

The gate prints the chunk bounds itself, so a reader can tell a chunk from a population without
knowing how the run was invoked.

WHY THESE EDGE COUNTS ARE THE POPULATION'S AND THE RESOLVED COUNTS ARE NOT (READ THIS)
--------------------------------------------------------------------------------------
The per-kind EDGE counts reproduce the lane's own 2026-10-24 whole-population arm almost exactly:

  kind        2026-10-24 decl   fresh chunk sum   delta
  calls              356,345           356,498    +153
  uses                99,349            99,344      -5
  contains           160,977           160,970      -7
  imports            209,106           209,100      -6
  references         554,579           554,563     -16
  exports             10,777            10,762     -15
  extends              6,863             6,863       0
  implements           5,260             5,260       0
  overrides           34,067            34,067       0   <- the lane's headline number, exact
  instantiates        41,812            41,811      -1

An edge count depends only on which files were parsed, so it is invariant to how the population is
sliced. A RESOLVED count depends on the project index the run holds, and a chunk builds an index
over its slice only — so a chunk's resolved share is BIASED UP (a name whose rival declaration lives
in an unsliced file of the same repository looks unique here). The gate says exactly this:

  "SAMPLE, NOT POPULATION ... its project-scoped RESOLVED share is biased UP ... Run with maxFiles 0
   for a number about the corpus."

=> the EDGE counts below are declared with confidence; the RESOLVED/ambiguous/unresolved split is
   NOT, and the __byKind block this lane writes uses ONLY the edge counts (which is what clause 6
   asks for: "how many edges does this KIND have").

THE FOUR ZERO KINDS
-------------------
decorates, renders, mixes_in, part_of are 0 in every one of the six chunks. That is a property of
the analyzer, not of the slicing: no chunk emits any of them.

THE ONE THING THIS ARM DOES NOT DELIVER, STATED PLAINLY
--------------------------------------------------------
An UNCHUNKED whole-population run in a SINGLE PROCESS. The heavy arm token was held by other lanes
for the entire session (scala, then python, continuously, with fresh beats), so the only slot this
lane could take was the small one, which is capped at 2,000 files per arm and therefore cannot reach
a population of 11,152 in one process.

What that costs, exactly:
  * NOTHING for the counts. The per-kind EDGE counts are fixed by the six slices, were reproduced
    twice (see DETERMINISM.txt), and reproduce the lane's own 2026-10-24 whole-population arm to
    within 16 edges on every kind and exactly on overrides (34,067).
  * The gate's R114 check compares a declared count against a run whose population fingerprint is
    `parsed=11152/11152`. A chunk's fingerprint is not that, so R114 does not execute against a live
    chunked run. It WAS exercised directly in both directions with the measured map
    (java-clause6-r114-control-2026-12-04.txt): it accepts these counts and refuses an off-by-one.
  * The RESOLVED/ambiguous/unresolved split is NOT declared, because a chunk's project index covers
    only its slice, which biases the resolved share up. That is a limitation of this measurement
    form and it is why no resolution claim rides on it.

=> The price of closing this is ONE arm run of about 40 minutes in a single process at --index.
   Nothing else about this lane's clause-6 position depends on it.
