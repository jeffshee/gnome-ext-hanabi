# Hanabi

Live wallpaper for GNOME Shell: an extension (`src/*.ts`) that runs inside the
`gnome-shell` process, and a renderer (`src/renderer/`) that runs as a separate
GTK4 process and plays the video. They talk over D-Bus (`src/dbus.ts`).

Commands: `make help`. Background: `docs/dev.md`.

## Done means

A change is done when these four pass and a pull request is open:

    make typecheck && make lint && make build && make smoke

`make smoke` runs the built extension on headless GNOME Shell in containers,
once per supported version.

For a bug fix, get the smoke test red on the bug first, then green with the
fix: add the reproduction to `tests/smoke/headless.sh` when it fits in a
container. The test reads Hanabi's debug log lines, so when you change a log
message, grep `tests/smoke/` for it.

The smoke test has one virtual monitor and software rendering. End the PR
description with what the reviewer should try on a real desktop (overview,
lock screen, second monitor, a real media player).

## Inside gnome-shell

Extension code shares the main loop of the user's desktop: a blocking call
freezes the whole session.

- Keep calls to other processes asynchronous. D-Bus proxies live in the
  wrapper classes in `src/dbus.ts`, built with its `makeProxy()` helper; pass
  it a callback so the proxy is created asynchronously (`MprisWrapper` is the
  model).
- `disable()` undoes everything `enable()` did: signals, timeouts, overrides,
  the renderer process. GNOME turns extensions off and on in quick bursts;
  after any sequence exactly one renderer runs.
- Other extensions patch the same Shell functions. Install overrides directly
  in `enable()`, so GNOME's enable order decides who wraps whom
  (`src/gnomeShellOverride.ts`).

## GNOME versions

`main` supports the versions in `shell-version` in `src/metadata.json.in`: the
current GNOME release and the one before, Wayland only. Every change works on
all of them. `main` is the only branch that changes; `javascript` and `legacy`
hold older GNOME versions and are frozen.

- Detect the API, not the version number: `Boolean(Shell.GLSLEffect)`.
- Put shared logic in a base class and each version's API in a small subclass;
  `src/roundedCornersEffect.ts` is the model. Create version-specific GObject
  classes inside a function: GJS throws at registration when a class defines a
  vfunc its parent lacks.
- Mark old-version code with a comment naming the version, so it can be
  deleted when that version is dropped.
- The type definitions describe the older supported version. For an API that
  exists only in the newer one, declare a small local interface.

## Commits and pull requests

- Subject: `feat|fix|change|update|docs|test|revert: lowercase summary`.
- New source files get the license header (`docs/dev.md`, License Headers).
- Translations come from Weblate; leave `src/po/*.po` to it.
- Work on a branch and open a PR that follows
  `.github/pull_request_template.md`. The maintainer merges, tags and
  releases.
- When finishing someone else's PR, add commits on top of theirs so their
  authorship stays in the history.
- Keep comments on issues and PRs to one or two sentences. Comments that
  `/triage` posts follow its own templates.

## Agent skills

### Issue tracker

Issues and outside pull requests are tracked on GitHub. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Triage in this repo

Older GNOME versions, standing requests, reproducing bugs, outside pull requests, and the repo's other labels. See `docs/agents/triage.md`.
