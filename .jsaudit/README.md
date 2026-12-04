# JS residual audit — probes

Fixtures are built into `.jsaudit/corpus/<fixture>` as throwaway git repos, then measured by the
REAL gate (`script/m14/incoming-gate.ts`) via `--repo=<fixture> --json`. Nothing here edits the
analyzer; every claim is produced by running the instrument.

    ./.jsaudit/mkcorpus.sh .jsaudit/corpus <name> .jsaudit/src/<name>
    ./.jsaudit/measure.sh <name>

`measure.sh` prints the gate's own per-type pipeline column table for that fixture.

Probes:
- `shape*.mts`           — analyzer edge/symbol shape
- `inherit-probe.mts`    — does the owner channel see class heritage for JS?
- `supertypes-control.mts` — NEGATIVE CONTROL: plant `superTypes`, re-run the channel
- `bootstrap-probe.mts`  — the real-corpus case that motivated it
