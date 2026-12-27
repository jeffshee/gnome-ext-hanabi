# The older branches are final

`javascript` (GNOME 45–50) and `legacy` (GNOME 42–44) receive no further
changes; fixes and features land on `main` only. With one maintainer, keeping a
second branch working means doing fixes twice, for GNOME versions that only
move further from the current one.

## Considered options

- **Keep fixing `javascript`.** Possible: that branch runs on headless GNOME 46
  and 48 in containers, so the smoke test could be ported to it. Rejected for
  the ongoing effort, not because it cannot be tested.

## Consequences

- Users on long-term distributions that ship an older GNOME (Ubuntu 24.04 has
  GNOME 46) stay on a branch that no longer gets fixes.
- A bug that exists only on those branches is closed as `wontfix`; one that
  also reproduces on `main` is fixed there.
