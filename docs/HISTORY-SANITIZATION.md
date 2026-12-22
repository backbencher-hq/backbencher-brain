# History sanitization record

Date: 2026-12-21/22. Scope: the whole git history, every branch and tag, and the
working tree.

## What was done

1. **A private, local-only reference corpus name was replaced** with the neutral
   placeholder `SampleApp` (and derived identifiers: `sampleapp`, `SampleAppBrain`,
   `sampleapp_loading_indicator`, and similar) in every commit message, blob, and
   pathname. The checkout itself lived outside version control and was never
   vendored; only its name, paths and measurements appeared in this repository.
2. **Machine-specific home-directory paths** (`/home/<user>/...` and
   `/Users/<user>/...` forms, including URL-encoded spellings) were replaced with the
   `<corpus-root>` placeholder this repository already uses. The owner's account
   handle in GitHub URLs, CODEOWNERS, LICENSE and author metadata is intentional
   identity and was kept.
3. **Commit-SHA citations were remapped** with the rewrite's old→new commit map:
   every 7–40 character commit citation in docs, scripts, evidence records and
   manifests now names the rewritten commit. 4,085 citations across 1,081 files were
   updated; seal envelopes on 312 records were refreshed so the records verify.
4. **Non-release refs were pruned**: merged and experimental branches and
   experimental tags were removed; unmerged work branches and the release tags
   `v0.1.*`–`v0.2.*` were kept (all rewritten to their new SHAs).

## Verification

- No object in the repository (`git cat-file --batch-all-objects`) contains the old
  corpus name or a machine-specific home path; the tracked tree contains none.
- The rewritten branches and tags were force-pushed to the private remote.
- A pre-rewrite backup exists outside the repository (bundle + patches + scratch
  archive).
- Residual note: GitHub retains pull-request head refs (`refs/pull/*`) and cached
  objects for closed pull requests; those are read-only from the API. Because the
  remote is still **private** and not yet published, the recommended way to make
  the guarantee complete before a public release is to recreate the remote
  repository from the sanitized clone (or ask GitHub support to purge the old
  objects). No release tag or package references the old history.
