# Triage in this repo

What `/triage` needs to know about Hanabi on top of the generic rules in
`issue-tracker.md` and `triage-labels.md`.

## Older GNOME versions

`main` is the only branch that changes. `javascript` (GNOME 45–50) and
`legacy` (GNOME 42–44) are frozen.

For a bug labelled `gnome 45-50` or `gnome 42-44`, or reported on one of those
branches:

- It reproduces on `main`: relabel it `gnome 50+` and triage it as usual.
- It cannot be confirmed on `main`: `needs-info`, asking the reporter to retest
  on `main` with GNOME 50 or later.
- It exists only on a frozen branch, or the reporter cannot move to GNOME 50 or
  later: `wontfix`, with a comment that fixes land on `main`, which supports
  GNOME 50 and later.

## Standing requests

Two requests keep coming back and are open, not rejected: publishing on
extensions.gnome.org, and Wallpaper Engine support. Keep their issues open,
point new requests to them, and leave statements about plans to the maintainer.

- Hanabi has never been listed on extensions.gnome.org, whatever older closed
  issues suggest.
- Wallpaper Engine support happens outside this repo.

## Reproducing a bug

`make smoke` is the only automated environment: GNOME Shell on the supported
versions, headless, one virtual monitor, software rendering. Reproduce a bug
there by extending `tests/smoke/headless.sh`.

A bug that depends on a real GPU or driver, a second monitor, suspend, or a
specific other extension that is not packaged for the container stays
unconfirmed. Report it as unconfirmed with the reason, and ask the reporter for
what is missing from this list:

- GNOME Shell version and distribution, including whether it is an immutable
  one (Silverblue, Bazzite)
- Hanabi branch and commit, and how it was installed
- the output of `gnome-extensions info hanabi-extension@jeffshee.github.io`
- GPU and driver
- number of monitors and their scaling
- other enabled extensions (`gnome-extensions list --enabled`)
- the log while the bug happens, with **Preferences → Developer → Debug mode**
  on: `journalctl -b -o cat /usr/bin/gnome-shell`

When the extension does not show up or will not enable, the cause is open:
a wrong branch for the GNOME version, an install that did not land where the
shell looks, a shell that was not restarted, an immutable desktop. Start from
the `gnome-extensions info` output, which says whether the shell finds the
extension and in which state, and ask for the rest before naming a cause.

## Outside pull requests

- Read the whole diff before running any of it. The build runs on the host,
  outside the container: when a PR changes build scripts (`build.js`,
  `meson.build`, `Makefile`, `tools/`), package manifests or `.github/`, stop
  and report to the maintainer.
- Verify the PR merged onto current `main`, with the checks in `AGENTS.md`.
- `ready-for-agent` on a PR means the diff needs finishing. Push onto the
  contributor's branch when the PR allows maintainer edits
  (`gh pr view <n> --json maintainerCanModify`); otherwise open a new PR from a
  branch that contains their commits, and mention the original.
- `ready-for-human` on a PR means it is ready for the maintainer to merge. The
  maintainer merges with a merge commit.

## Other labels

| Label         | Apply when                                                   |
| ------------- | ------------------------------------------------------------ |
| `gnome 50+`   | Last confirmed on GNOME 50 or later (`main`)                 |
| `gnome 45-50` | Last confirmed on GNOME 45–50 (`javascript` branch)          |
| `gnome 42-44` | Last confirmed on GNOME 42–44 (`legacy` branch)              |
| `renderer`    | The cause is in the renderer process (`src/renderer/`)       |
| `duplicate`   | Same request as another issue; close with "Duplicate of #n." |
