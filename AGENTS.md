# AGENTS.md

Guidance for coding agents and developers working on `ioBroker.keenergy`.
`CLAUDE.md` is local only (git-ignored) and contains just `@AGENTS.md`.

## 1. What this is

An ioBroker adapter (Node/TypeScript) for the KEBA KeEnergy Web HMI (heat pump controller,
e.g. M-TEC). It reads the Web HMI's mask tree (`DetailMask.xml`) to find out which variables
exist, creates one state per variable below `APPL.*`, polls the values via the local HTTP API
and writes changes on writable states back to the device. No cloud access.

## 2. Commands

```bash
npm ci                     # install (legacy-peer-deps=false via .npmrc)
npm run build              # compile src/ to build/ (build-adapter ts)
npm run check              # tsc --noEmit
npm run lint               # eslint (0 errors required, warnings allowed)
npm test                   # unit/wiring tests + package tests
npx mocha --config test/mocharc.custom.json --grep "<test name>"                 # filter by test name
npx mocha --require test/mocha.setup.js --require ts-node/register test/<file>.test.ts   # single file
npm run build && npm run test:integration                          # integration test (harness)
```

## 3. Tests

- All tests live in `test/` (`test/**/*.test.ts`), the structure mirrors `src/`. The glob is
  defined only in `test/mocharc.custom.json` (`sh` has no `globstar`, a `**` glob in an npm
  script silently matches one level only). mocha merges positional files with that `spec`, so
  `--config test/mocharc.custom.json <file>` still runs everything – use `--grep` or bypass the
  config as shown under Commands.
- chai 4 + chai-as-promised 7 + sinon-chai 3, set up in `test/mocha.setup.js`.
- Wiring test for `main.ts`: `utils.unit.createMocks()` / `createAsserts()` + `proxyquire`
  (`tests.unit` is deprecated).
- Mock quirks: `terminate()` throws; `*Async` stubs are separate stubs;
  `setTimeout`/`clearTimeout`/`delay`/`delObjectAsync` must be added manually.
- No real network requests: HTTP clients are stubbed with `sinon`/`proxyquire`, the
  integration test uses a local `node:http` mock under `test/integration/`.
- Shared helpers in `test/helpers/`, fixtures in `test/fixtures/`.
- Repo specifics:
  - `test/helpers/fakeKeba.ts` – fake controller behind `axios.defaults.adapter`, serves
    `test/fixtures/DetailMask.xml`, `vars.json`, `units.json`, `formats.json`.
  - `test/lib/*.test.ts` – parser, condition checker, transformer, middleware, client.
  - `test/integration/mock-keba.js` – HTTP mock of the Web HMI for the harness.
  - Tests blocked by known bugs are `it.skip` with a comment (see `.dev/DEVELOPMENT.md`).

## 4. Dev environment

`@iobroker/dev-server` (not a devDependency, run via `npx --yes @iobroker/dev-server <cmd>`),
state under `.dev-server/default/` (git-ignored).

- `npx @iobroker/dev-server watch` – build, install and run with hot reload; admin on
  `http://localhost:8081`.
- js-controller and admin are on `latest` in `.dev-server/default/package.json`.
- Node 22 (`.nvmrc`).

## 5. Architecture

- `src/main.ts` – lifecycle: connection check, `createStates()`, polling every
  `updateInterval` s, write-back on `ack: false`, recreation of deleted states.
- `src/lib/KebaMiddleware.ts` – ID ↔ variable name, value (de)normalization, read/write.
- `src/lib/MaskTreeParser.ts` + `conditionChecker.ts` – which variables are visible/writable
  (display level, input level, `visibleVar` conditions).
- `src/lib/Keba.ts` / `KebaClient.ts` / `Client.ts` – HTTP API of the Web HMI.
- Admin UI: JSON config in `admin/jsonConfig.json`, translations in `admin/i18n/`.

Details: `.dev/ARCHITECTURE.md`.

## 6. Changelog and release

- New entries only below `### **WORK IN PROGRESS**` in `README.md`, tags `[FIX]`, `[ENH]`,
  `[TASK]`, one bullet per change. Do not rewrite existing entries (they must match
  `io-package.json` → `common.news`).
- Pushing a `v*` tag runs the `deploy` job: publish to npm via trusted publishing (OIDC, no
  `NPM_TOKEN`) and create a GitHub release. The package must list this repository and
  `test-and-release.yml` as trusted publisher on npmjs.com.
- `npm run release` (release-script with plugins `iobroker`, `license`, `manual-review`) sets
  the version, `news` and builds before committing. Check the machine translations in
  `common.news` during the manual review step.
- Repo specifics: `build/` is versioned, run the release with `--all`. Older changelog entries
  use the `(jb-io)` author prefix instead of tags – leave them as they are.

## 7. Toolchain pitfalls

- `legacy-peer-deps` must be `false` (`.npmrc`), otherwise peer deps of
  `@iobroker/eslint-config` / `@iobroker/adapter-core` are missing from the lock file.
- Stay on chai 4 / chai-as-promised 7 / sinon-chai 3 (newer versions are ESM-only).
- ESLint stays on 9 (required by `@iobroker/eslint-config`); Prettier is configured but not
  enforced by lint yet. Rules with findings in existing code are set to `warn` in
  `eslint.config.mjs`.
- The integration test runs against `build/` – always build first.
- `tsconfig.json` keeps `"noImplicitAny": false` (xmldom / xpath.js without types), otherwise
  `check` and `build` fail.
- `axios` / `lodash` are imported in `src/` but only listed as devDependencies (they come in
  transitively via js-controller) – to be moved to `dependencies` in a later round.

## 8. CI troubleshooting

See `../CI-TROUBLESHOOTING.md`. Recurring root cause: `~/.npmrc` sets
`legacy-peer-deps=true`, so local installs differ from CI. Verify with
`npm ci --legacy-peer-deps=false` and
`NPM_CONFIG_LEGACY_PEER_DEPS=false npm run test:integration`.

## 9. Commits

- English commit messages with a `[FIX]` / `[ENH]` / `[TASK]` prefix.
- No AI attribution (no `Co-Authored-By` trailer, no "Generated with" lines).
