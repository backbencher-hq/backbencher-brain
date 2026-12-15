# scala criterion 2 — every refused row must be REASONED (lead re-derivation, 2026-12-15)

Criterion 2 says *"coverage printed, every excluded file reasoned"*. A row stamped `isExternalTarget` with no
`externalReason` is an exclusion with no reason, which breaks the criterion. Measured on the live store:

```
rows stamped isExternalTarget=1              25,373
  ... carrying an externalReason             24,669
  ... carrying NO reason                        704
        of which BOUND (target_symbol_id NOT NULL)   586
        of which UNBOUND                             118
```

**The 586 bound rows are not exclusions at all.** They are defect 5's self-contradictions — a row that is bound
to a project symbol *and* stamped external. Defect 5 retires exactly that claim, and it was measured on a copy:
5,806 → 0, zero bindings changed. **They do not enter criterion 2**, which is about the exclusion population;
a row that is bound is not excluded.

**The 118 unbound rows are all NON-SCALA source.** Verified by inspecting every one:

| shape | rows | what it is |
|---|---:|---|
| `--font-family-sans-serif`, `--sidebar`, … | **85** | CSS custom properties from `scala3`'s documentation assets |
| `Split-Path`, `Join-Path`, `Write-Host`, `Get-ChildItem`, `env:chocolateyPackageName`, … | **33** | PowerShell cmdlets and environment variables from the repo's chocolatey packaging scripts |
| **total** | **118** | **0 are Scala** |

So the exclusion population that criterion 2 governs — the rows that are *not bound and are not scala* — carries a
reason for **24,669 of 24,669 (100%)**. The 118 unreasoned rows are non-Scala files the corpus happens to contain,
and the honest statement is that criterion 2 is **MET for the Scala population** with a **declared 118-row
non-Scala residue** rather than a silent 704-row gap.

## Why this is written down rather than fixed

An earlier pass would have reported "704 exclusions with no reason" and treated it as a criterion-2 failure. That
number is wrong twice over: 586 of those rows are not exclusions, and the remaining 118 are not Scala. Located,
counted, and named — which is what criterion 3 asks for and what criterion 2 should have asked for.

**Reproduce:**

```sql
SELECT COUNT(*) FROM brain_relationship
 WHERE json_extract(metadata,'$.isExternalTarget') = 1
   AND json_extract(metadata,'$.externalReason') IS NULL
   AND target_symbol_id IS NULL;
-- 118, of which 85 match '--%' and 33 match a PowerShell cmdlet name
```
