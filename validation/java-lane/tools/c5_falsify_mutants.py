"""FALSIFICATION of the C5 guard — three mutants, each of which MUST turn the gate RED.

copy-of-module -> apply mutation -> run gate -> assert RED -> restore.

A gate that passes under a disabled guard proves nothing, so the "REVERT" mutant is
the required falsification: with the guard's action removed the C5 defect returns and
the gate must report it.
"""
import subprocess, shutil, os, sys, hashlib

MOD = 'src/ast/java-static-cross-file-receiver.ts'
GATE = 'script/java-lane/guard-c5-cross-file-receiver.ts'
BAK = '.tmp-java-lane/c5/_module.bak'

os.makedirs(os.path.dirname(BAK), exist_ok=True)
shutil.copy(MOD, BAK)
orig = open(BAK).read()
orig_sha = hashlib.sha256(orig.encode()).hexdigest()


def run():
    p = subprocess.run(['npx', 'tsx', GATE], capture_output=True, text=True)
    return p.returncode, (p.stdout + p.stderr).strip()


def mutate(name, old, new):
    src = open(BAK).read()
    assert src.count(old) == 1, f'{name}: anchor not unique ({src.count(old)})'
    open(MOD, 'w').write(src.replace(old, new))
    rc, outp = run()
    open(MOD, 'w').write(orig)
    status = 'RED  (correct)' if rc != 0 else 'GREEN (MUTANT SURVIVED - GATE IS VACUOUS)'
    print(f'  mutant {name:34s} -> {status}')
    if rc != 0:
        for line in outp.split('\n')[:6]:
            print('       ', line)
    return rc


print('== baseline ==')
rc0, out0 = run()
print(f'  unmutated gate -> {"GREEN" if rc0 == 0 else "RED"}')
print('  ', out0)
if rc0 != 0:
    print('baseline is RED; refusing to continue')
    shutil.copy(BAK, MOD)
    sys.exit(1)

results = []

# M-A: the guard is disabled entirely — the C5 defect returns.
# Pinned: ARM 1 (rebind) and ARM 6 (refusal) must both fail.
results.append(mutate(
    'A disabled (no rebind, no refuse)',
    '      const info = bind.run(cands[0], r.tid, r.id, projectId)\n      if (Number(info?.changes ?? 0) > 0) out.bound++',
    '      void bind; void cands;'))

# M-B: P2 removed — act even when the bound file DOES declare the receiver.
# This is the 80%-destruction mutant: it must fail ARM 3.
results.append(mutate(
    'B no contradiction check (P2 removed)',
    '    if (typesByFile.get(tgtPath)?.get(recv)) { out.consistent++; continue }',
    '    if (typesByFile.get(tgtPath)?.get(recv)) { out.bound++; continue }'))

# M-C: the heritage escape removed — an inherited static is no longer recognised and the row is
# refused as if it were a contradiction. Must fail ARM 5 (and the inheritedMember counter).
results.append(mutate(
    'C no heritage escape (P5 ancestry removed)',
    '      if (inheritedFromSuper) { out.inheritedMember++; continue }',
    '      if (inheritedFromSuper && false) { out.inheritedMember++; continue }'))

shutil.copy(BAK, MOD)
rc_final, out_final = run()
sha_final = hashlib.sha256(open(MOD, 'rb').read()).hexdigest()
print('\n== restored ==')
print(f'  gate -> {"GREEN" if rc_final == 0 else "RED"}')
print('  ', out_final)
print(f'  sha256 restored == original: {sha_final == orig_sha}')

red = sum(1 for r in results if r != 0)
print(f'\nmutants killed: {red}/{len(results)}')
if red != len(results) or rc_final != 0 or sha_final != orig_sha:
    sys.exit(1)
print('FALSIFIED: every mutant is RED, restored module is byte-identical and GREEN.')
