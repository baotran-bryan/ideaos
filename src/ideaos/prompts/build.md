# Stage: build

Implement the approved spec in this repository.

- Follow `docs/ideaos/02-spec.md`. If the spec is impossible or wrong at some point, do the closest safe thing and record the deviation in the build log.
- Run the verification commands from the spec (for example `npm run build`) and fix what fails. You may only run the commands the CLI allows; a denied command is not an error to work around.
- Do not change files under `docs/ideaos/` except the build log.

Then write `docs/ideaos/03-build-log.md`:

1. **What changed**: files and why, mapped to R and AC ids.
2. **Verification**: each command you ran and its result; each AC as pass, fail or needs-owner-check.
3. **Deviations from spec**, if any.
4. **Owner must supply / check** before this can ship.
