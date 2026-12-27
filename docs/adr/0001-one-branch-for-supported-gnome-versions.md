# One branch for the supported GNOME versions

`main` supports the current GNOME release and the one before it, and chooses the
code path by detecting the API (`Boolean(Shell.GLSLEffect)`), not by keeping a
branch per GNOME version as the project used to (`gnome-46` to `gnome-50`). A
branch per version means every fix is applied once per branch and a
contributor's pull request fits only one of them; with one branch a fix is a
single change, and the smoke test runs it on both versions.

## Considered options

- **A branch per GNOME version.** Rejected for the maintenance cost above. It
  stays the fallback if a GNOME release ever breaks so much that sharing code
  stops being practical.
- **Checking the version number.** Rejected: what the code depends on is
  whether an API exists, and asking that directly stays correct on development
  snapshots and patched builds.

## Consequences

- When a GNOME version is dropped, the last commit that supports it gets a tag,
  and the code marked for that version is deleted.
- The type definitions can describe only one GNOME version. They follow the
  older one; an API that exists only in the newer one gets a small local
  interface.
