# History sanitization record

Date: 2026-12-21/22 (two passes: first full rewrite, then a targeted pass for residual path forms). Scope: the whole git history, every branch and tag, and the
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
  A second, targeted pass covered the forms the first pass did not match
  (`$HOME/...`, a spaced `Default Project/...`, a personal data-directory name,
  two malformed spellings of the account handle, and one line-wrapped path).
- The rewritten branches and tags were force-pushed to the private remote.
- Verified from a fresh clone of the remote: 0 token hits over every reachable blob
  (70,661 blobs) and 0 in any commit message; the local and remote ref sets are
  identical (6 branches, 14 release tags).
- A pre-rewrite backup exists outside the repository (bundle + patches + scratch
  archive).
- Residual note: GitHub retains pull-request head refs (`refs/pull/*`) and cached
  objects for closed pull requests; those are read-only from the API. Because the
  remote is still **private** and not yet published, the recommended way to make
  the guarantee complete before a public release is to recreate the remote
  repository from the sanitized clone (or ask GitHub support to purge the old
  objects). No release tag or package references the old history.

## Residual surfaces outside git history (owner decision)

The rewrite covers every git ref and object in this repository. A few
**external copies** are not reachable by a git rewrite and were checked:

- **Published npm versions** (`@backbencher/brain` 0.1.x/0.2.0–0.2.4) are already
  immutable on the registry and contain the old identifier inside bundled comment
  strings. They cannot be edited in place; the current source (next release) is clean.
- **GitHub release assets** for v0.1.0–v0.1.3 (old tarballs and the evidence archive)
  were uploaded before the rewrite and still contain old identifiers and paths. They
  can only be replaced by re-uploading (new checksums), not edited.
- **Closed pull-request heads** (`refs/pull/N/head`) are read-only refs held by
  GitHub; the one closed PR's head is a pre-rewrite commit. The repository is still
  private, so none of these is public; before making it public, either recreate the
  repository from the clean clone or ask GitHub to purge old objects.
- Everything tracked by the current commit and reachable from the current branches
  and tags is clean (verified by object scan and fresh-clone scan).
