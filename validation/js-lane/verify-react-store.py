"""VERIFY A LIVE-INDEXED STORE BEFORE COMPUTING ANYTHING — the lead's gate, implemented.

Three failure modes this script exists to catch, each one hit for real this session:

  1. COPYING ONLY brain.db LOSES THE TAIL. The store runs in WAL mode; recent commits live in
     `-wal`. Copying the .db alone silently reproduces an older database. So the copy is made with
     sqlite's own backup API (`Connection.backup`), which reads THROUGH the WAL and produces a
     single consistent file. A plain directory copy is offered only as a fallback and is flagged.

  2. immutable=1 IGNORES THE WAL. Opening a live store with `immutable=1` skips the WAL entirely and
     shows a database minus recent transactions — indistinguishable from page corruption. That bug
     nearly caused a working store to be deleted. Never used here.

  3. A RESUMED RUN CAN BE MID-PHASE. `phase: indexing` in the status file means derived phases have
     not finished, so absence of a binding marker means "not yet", not "the pass found nothing".
     `brain_index_status.status` is the authoritative verdict and is required to read `complete`.

The gate FAILS LOUDLY rather than letting a caller compute a table from an unusable store, because a
table from a store where the passes did not run is exactly the defect shape this campaign hunted.
"""
import sqlite3, sys, os, json, shutil

src, proj = sys.argv[1], sys.argv[2]
dst = sys.argv[3] if len(sys.argv) > 3 else None

REQUIRED_MARKERS = ("refused-r1-bare-leaf-unscoped", "rebound-js-same-file-declaration")


def fail(msg):
    print(f"GATE: FAIL — {msg}")
    sys.exit(1)


# ── 1. the copy must go THROUGH the WAL ──────────────────────────────────────
if dst:
    if os.path.exists(dst):
        fail(f"destination {dst!r} already exists; refusing to overwrite")
    os.makedirs(os.path.dirname(dst) or ".", exist_ok=True)
    try:
        s = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
        d = sqlite3.connect(dst)
        s.backup(d)          # sqlite's backup API: WAL-consistent, single file
        d.close(); s.close()
        print(f"copy: backup API -> {dst} (WAL-consistent)")
    except sqlite3.Error as e:
        fail(f"backup copy failed: {e}")
    target = dst
else:
    target = src
    print(f"copy: none requested; reading {src} in place")

# ── 2. NEVER immutable=1; integrity first ────────────────────────────────────
c = sqlite3.connect(f"file:{target}?mode=ro", uri=True)
c.row_factory = sqlite3.Row
qc = c.execute("PRAGMA quick_check").fetchone()[0]
print(f"integrity: quick_check = {qc}")
if qc != "ok":
    fail("quick_check is not ok — the store is damaged; do NOT compute a table from it")

# ── 3. the run must be COMPLETE, not merely exited ──────────────────────────
st = c.execute("SELECT status, total_files, indexed_files, total_relationships, time_updated "
               "FROM brain_index_status WHERE project_id = ?", (proj,)).fetchone()
if st is None:
    fail("no brain_index_status row — this store was never finished indexing")
print(f"status: {st['status']}  totalFiles={st['total_files']}  indexedFiles={st['indexed_files']}  "
      f"relationships={st['total_relationships']}")
if st["status"] != "complete":
    fail(f"index status is {st['status']!r}, not 'complete'. A resumed run can be MID-PHASE: "
         f"absent markers would mean 'not yet', not 'the pass found nothing'. Wait for complete.")

# ── 4. the passes that produce this campaign's numbers must actually have run ─
counts = {m: c.execute(
    "SELECT COUNT(*) c FROM brain_relationship WHERE json_extract(metadata,'$.bindingPolicy') = ?",
    (m,)).fetchone()["c"] for m in REQUIRED_MARKERS}
for m, n in counts.items():
    print(f"marker: {m} = {n}")
zero = [m for m, n in counts.items() if n == 0]
if zero:
    fail(f"marker(s) zero: {zero}. The store is unusable for the table — either the passes did not "
         f"run (wrong build) or they committed nothing. Report this BEFORE computing anything.")

# ── 5. the counts a table will be computed from ─────────────────────────────
rows = c.execute("SELECT COUNT(*) c FROM brain_relationship").fetchone()["c"]
resolved = c.execute("SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NOT NULL").fetchone()["c"]
print(f"rows: table_total={rows}  resolved={resolved}")
print("GATE: PASS — store is complete, undamaged, WAL-consistent, and both passes committed")
print(json.dumps({"projectId": proj, "totalFiles": st["total_files"], "rows": rows,
                  "resolved": resolved, "markers": counts}))
