#!/usr/bin/env python3
"""DOC-014 mutant: remove the file-mode refusal (restore the pre-fix behaviour).

apply  -> replaces the refusal block's guard with one that never fires
revert -> restores the file from the sibling .orig copy
"""
import sys, shutil, os
TARGET = os.path.join(os.path.dirname(__file__), "../../../../../src/intelligence/documentation/doc-engine.ts")
TARGET = os.path.abspath(TARGET)
ORIG = TARGET + ".doc014.orig"
GUARD = '''  if (mode === "file") {
    const raw = String(request.target ?? "")
    const forms = normalizeTarget(raw)
    if (scope.files.length === 0) {'''
MUTANT = '''  if (mode === "file") {
    const raw = String(request.target ?? "")
    const forms = normalizeTarget(raw)
    if (false) {'''

action = sys.argv[1] if len(sys.argv) > 1 else "apply"
if action == "apply":
    shutil.copyfile(TARGET, ORIG)
    src = open(TARGET).read()
    if GUARD not in src:
        print("MUTANT: guard shape not found — refusing to write"); sys.exit(2)
    open(TARGET, "w").write(src.replace(GUARD, MUTANT, 1))
    print("MUTANT APPLIED (file-mode refusal disabled)")
elif action == "revert":
    if not os.path.exists(ORIG):
        print("MUTANT: no .orig copy to restore"); sys.exit(2)
    shutil.copyfile(ORIG, TARGET); os.remove(ORIG)
    print("MUTANT REVERTED (fix restored)")
else:
    print("usage: apply-mutant-doc014.py apply|revert"); sys.exit(2)
