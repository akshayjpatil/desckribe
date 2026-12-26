# Upgrade agent (step 2)

The user's coding assistant is the model. Desckribe supplies the facts and the
checks, so no AI key is needed.

- `desckribe upgrade scan|plan|start|check` do everything that should be exact:
  finding outdated packages, picking companion versions, collecting release
  notes, locating usages, installing on a branch, and comparing the project's
  own checks before and after.
- `skills/upgrade-npm-package/SKILL.md` tells the assistant how to use them and
  how to make the edits.

Step 3 only has to package those two for each assistant.

## Approaches considered

- **Own agent loop with its own model** (needs an API key): works headless, but
  duplicates the assistant the user already has. Better suited to step 4.
- **Instructions only**: nothing to build, but version picking and before/after
  checking are left to the model's memory.
- **Tools plus instructions** (chosen): exact where it can be, the model does
  the reading and editing.

## Rules

Work happens on a new branch. Desckribe never commits, merges or pushes. A
check that already failed before the upgrade is reported as such, and a project
with no checks is reported as unverified, never as passing.
