# Development notes – ioBroker.keenergy

Commands, tests, dev-server and release: see `../AGENTS.md`. This file replaces the former
`CONTRIBUTE.md` (the developer manual of `@iobroker/create-adapter`); its outdated setup steps
(`git init`, `AUTO_MERGE_TOKEN`, `test:js`) were dropped.

## Useful links from the former developer manual

- [ioBroker development and coding best practices](https://github.com/ioBroker/ioBroker.repositories#development-and-coding-best-practices)
- [Requirements for adapters in the ioBroker repositories](https://github.com/ioBroker/ioBroker.repositories#requirements-for-adapter-to-get-added-to-the-latest-repository)
- [`@iobroker/adapter-dev` – managing translations](https://github.com/ioBroker/adapter-dev#manage-translations) (`npm run translate`)
- [`dev-server` command line](https://github.com/ioBroker/dev-server#command-line)

## Known issues

Found while writing the tests (2026-11). `src/` was not changed in that round; the affected
tests are marked `it.skip` with a reference to the bug.

- `reloadAllStates` default `"0"` is truthy; `for…in` over the array of IDs deletes indices
  (`'0'`, `'1'`) instead of the states. `delStateAsync` only deletes the value, not the
  object – "Remove all states on adapter start" does not remove objects even after a fix.
- Empty or missing mask tree → xpath crash (`documentElement` of `undefined`) in `onReady`.
- `config.timeout` is not used (fixed 3000 ms).
- Poll errors do not reset `info.connection`.
- `axios` / `lodash` are imported in `src/` but only listed as devDependencies.
- `tsconfig.json` keeps `"noImplicitAny": false` (xmldom / xpath.js without types).
- Lint warnings in existing code (rules set to `warn` in `eslint.config.mjs`).
- Formatting with Prettier (`npm run format`) as a separate commit.
