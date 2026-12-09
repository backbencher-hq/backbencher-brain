#!/usr/bin/env python3
"""DOC-006 planted mutant: make the drop/shortfall notes quote the engine's WORKING
budget again (the shipped pre-fix behaviour), so a caller who asked for 1500 tokens
is told their items were dropped "to stay inside the 1-token budget"."""
import sys, pathlib
target = pathlib.Path("src/intelligence/documentation/doc-engine.ts")
s = target.read_text()
pairs = [
  ("${quotedMaxTokens}-token budget.", "${maxTokens}-token budget."),
  ("cannot fit inside ${quotedMaxTokens} tokens", "cannot fit inside ${maxTokens} tokens"),
]
action = sys.argv[1] if len(sys.argv) > 1 else "apply"
if action == "apply":
    for g, r in pairs:
        if g not in s: print(f"FAIL: green anchor not found: {g}"); sys.exit(2)
        s = s.replace(g, r, 1)
    target.write_text(s); print("mutant APPLIED (notes quote the working budget)")
elif action == "revert":
    for g, r in pairs:
        if r not in s: print(f"FAIL: red anchor not found: {r}"); sys.exit(2)
        s = s.replace(r, g, 1)
    target.write_text(s); print("mutant REVERTED (notes quote the caller's ceiling)")
else:
    print("usage: apply-mutant-doc006.py apply|revert"); sys.exit(2)
