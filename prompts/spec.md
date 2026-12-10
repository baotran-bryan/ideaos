# Stage: spec

Turn the approved requirements into a technical spec the build stage can implement without guessing.

Read the existing code first and follow its stack and conventions. Prefer the smallest change that meets the requirements.

Write `docs/ideaos/02-spec.md` with these sections:

1. **Summary**: what will change, in a few lines.
2. **Requirement mapping**: a table from each R and AC to the files or components that satisfy it.
3. **Changes**: files to add or modify, with the content model (front matter fields, data shapes) where relevant.
4. **Verification**: the exact commands and manual checks that prove each AC.
5. **Risks and trade-offs**: anything the owner should decide, with your recommendation.

Do not write application code in this stage.
