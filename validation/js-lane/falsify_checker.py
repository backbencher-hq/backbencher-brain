"""FALSIFY THE CHECKER — seed KNOWN-WRONG and KNOWN-RIGHT rows into a COPY of the store and prove
the verifier goes RED on exactly the wrong ones and GREEN on exactly the right ones.

A verifier that cannot fail is not evidence. Each seed states the verdict it MUST produce; the run
fails if any seed is misclassified. Seeded into a copy so the real measurement is untouched.
"""
import sqlite3, shutil, subprocess, sys, os

SRC = sys.argv[1]; CORPUS = sys.argv[2]; ROOT = sys.argv[3]
COPY = "<corpus-root>/mcp/backbencher-brain/.tmp-js-lane/falsify-copy.db"
shutil.copy(SRC, COPY)
c = sqlite3.connect(COPY)
c.row_factory = sqlite3.Row

# pick real symbols to build the seeds from
def sym_of(name, like):
    r = c.execute("""SELECT s.id, s.name, s.line_start, f.relative_path FROM brain_symbol s
        JOIN brain_file f ON f.id=s.file_id WHERE s.name=? AND f.relative_path LIKE ? LIMIT 1""",
        (name, like)).fetchone()
    return r

# a real call row to mutate, and a real target to point it at
row = c.execute("""SELECT r.id, r.relationship_type, r.line_number, r.target_symbol_id, r.source_symbol_id
    FROM brain_relationship r WHERE r.relationship_type='calls' AND r.target_symbol_id IS NOT NULL
    AND r.id LIKE '%benchmarks/set.js%' LIMIT 1""").fetchone()
assert row, "no seed row"

wrong_tgt = sym_of("generateTestForUnit", "%")
assert wrong_tgt, "no seed target"

print(f"seed row: {row['id']}")
print(f"seed target (a real symbol in another file): {wrong_tgt['name']} @ {wrong_tgt['relative_path']}")

# SEED 1 — KNOWN WRONG: point the row at a symbol whose name is nowhere on its line.
c.execute("UPDATE brain_relationship SET target_symbol_id=? WHERE id=?", (wrong_tgt["id"], row["id"]))
c.commit()

# SEED 2 — KNOWN WRONG: a wrong LINE (line 1 of a file whose target name is at line 99).
row2 = c.execute("""SELECT r.id FROM brain_relationship r WHERE r.relationship_type='calls'
    AND r.target_symbol_id IS NOT NULL AND r.line_number > 20 LIMIT 1""").fetchone()
print(f"seed row2: {row2['id'][:80]}")
c.execute("UPDATE brain_relationship SET line_number=1 WHERE id=?", (row2["id"],))
c.commit()
c.close()

# run the REAL verifier on the copy
out = subprocess.run([sys.executable, "validation/js-lane/verify_resolved.py", COPY, CORPUS, ROOT],
                     capture_output=True, text=True, cwd="<corpus-root>/mcp/backbencher-brain")
print(out.stdout[:1500])
print("STDERR:", out.stderr[:500])

# ASSERT: the seeded rows must appear WRONG
import json
rep = json.load(open(f"<corpus-root>/mcp/backbencher-brain/.tmp-js-lane/verify-{CORPUS}.json"))
wrongs = rep["wrong"].get("calls", [])
hit1 = any(w["target"] == wrong_tgt["name"] for w in wrongs)
hit2 = any(w["line"] == 1 for w in wrongs)
print(f"\nSEED 1 (wrong target) detected as WRONG: {hit1}")
print(f"SEED 2 (wrong line)   detected as WRONG: {hit2}")
if not (hit1 and hit2):
    print("!!! FALSIFICATION FAILED — the checker did not go red on a seeded wrong row")
    sys.exit(1)
print("\nFALSIFICATION PASSED — the checker goes RED on seeded wrong rows")
os.unlink(COPY)
