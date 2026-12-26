# Development

Common development tasks are available via `make`:

| Command         | Description                                      |
| --------------- | ------------------------------------------------ |
| `make build`    | Build the TypeScript sources                     |
| `make typecheck`| Type-check without emitting                      |
| `make test`     | Run the Node test suite                          |
| `make install`  | Build and install the extension                  |
| `make enable`   | Enable the extension                             |
| `make disable`  | Disable the extension                            |
| `make lint`     | Run ESLint                                       |
| `make lint-fix` | Run ESLint with auto-fix                         |
| `make log`      | Follow the GNOME Shell log                       |
| `make pot`      | Regenerate the translation template              |
| `make merge-po` | Regenerate `.pot` and merge into all `.po` files |

Run `make help` to see all available targets.

## Testing

### Node tests

```bash
npm test        # or: make test
```

These tests run on plain Node.js (no GNOME/GJS required) and cover Shell
version selection, `metadata.json.in`, D-Bus proxy construction, and the
structure of the two rounded-corners effect implementations. They are
source-level checks: `GObject.registerClass` is stubbed, so they do **not**
prove that GNOME accepts the vfunc registrations, and they do not exercise
painting or Shell integration.

### Headless smoke test

After `make install`, run the local runtime gate on a GNOME 50 or 51 host:

```bash
tests/smoke/headless.sh
```

It starts a private `gnome-shell --headless` session, enables the extension,
checks that it reaches `ACTIVE`, verifies the renderer/effect logs, and
exercises disable/re-enable. A tiny test video is generated with GStreamer;
set `HANABI_TEST_VIDEO` to use an existing file instead.

The script is hermetic: before any `gsettings`, `gnome-shell`, or
`gnome-extensions` command it exports `LC_ALL=C`,
`GSETTINGS_BACKEND=keyfile`, and temporary `XDG_CONFIG_HOME`,
`XDG_DATA_HOME`, `XDG_CACHE_HOME`, `XDG_STATE_HOME`, and `XDG_RUNTIME_DIR`,
then runs everything inside a private `dbus-run-session`. The extension and
its GSettings schema are copied into the temporary data dir, so the private
shell does not use the real `~/.local/share/gnome-shell` or
`~/.local/share/glib-2.0/schemas`.

`dbus-run-session` alone is not enough; without the keyfile backend GSettings
can still write the real `~/.config/dconf/user`. The script hashes the real
dconf database, `~/.local/share/gnome-shell`, `~/.cache/gnome-shell`,
`~/.local/state/gnome-shell`, and `~/.config/glib-2.0` before and after, and
fails if anything changes. Concurrent activity in the real GNOME session can
cause a false failure; rerun the test in that case.

CI cannot run GNOME Shell, so runtime support claims also require the
ad hoc GJS registration checks on GNOME 50 and 51, plus the manual
visual/integration checklist (overview, border, lock screen, prefs,
auto-pause, multi-monitor).

## Release

Pushing a `v*` tag triggers the [`build.yml`](../.github/workflows/build.yml)
workflow, which builds the zip and publishes a GitHub Release with it attached.

1. Bump `version:` in [`meson.build`](../meson.build) (a plain integer,
   incremented by 1 — GNOME uses it to detect updates), commit, and merge.
2. Tag the release commit and push:

   ```bash
   git tag -a v1.0.0 -m "Release 1.0.0"
   git push origin v1.0.0
   ```

To re-cut, delete the tag (and its Release) first:

```bash
git tag -d v1.0.0                    # local
git push origin :refs/tags/v1.0.0    # remote
```

Install the published zip with:

```bash
gnome-extensions install hanabi-extension@jeffshee.github.io.shell-extension.zip
```

## License Headers

License headers in `src/` are managed with [licensure](https://github.com/chasinglogic/licensure). Configuration is in [`.licensure.yml`](../.licensure.yml).

To check that all files have correct headers:

```bash
licensure --project --check
```

To apply or update headers in-place:

```bash
licensure --project --in-place
```
