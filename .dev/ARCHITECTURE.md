# Architecture – ioBroker.keenergy

## Overview

The adapter talks to a KEBA KeEnergy Web HMI (heat pump controller, e.g. M-TEC) via its local
HTTP API. The set of variables is not hardcoded: it is derived from the Web HMI's own mask tree
(`DetailMask.xml`), the XML that describes the screens of the Web HMI.

## Source layout

| Path | Purpose |
|---|---|
| `src/main.ts` | adapter class: lifecycle, state creation, polling, writes, deleted states |
| `src/lib/Client.ts` | axios wrapper (base URL, timeout) |
| `src/lib/KebaClient.ts` | HTTP endpoints of the Web HMI (`/var/readWriteVars`, `/var/readAllUnits`, `/var/readAllFormats`, `/readMaskTree`, `/dateTime`) |
| `src/lib/Keba.ts` | connection check, language/system unit detection, units/formats, batched reads, writes |
| `src/lib/MaskTreeParser.ts` | parses `DetailMask.xml` (xmldom + xpath.js) into the list of readable/writable variables |
| `src/lib/conditionChecker.ts` | evaluates `visibleValue` expressions of the mask tree (`(val=0)\|(val=1)` …) |
| `src/lib/KebaStateTransformer.ts` | variable → ioBroker object (type, role, unit, states, min/max), name → ID |
| `src/lib/KebaMiddleware.ts` | ID ↔ variable name mapping, value (de)normalization, read/write of states |
| `src/lib/globalUtils.ts` | global access to adapter, config and log |
| `admin/jsonConfig.json` | instance configuration |

## Data flow

1. `onReady`: `info.connection = false`; `checkConnection()` (`/dateTime`). Without a
   connection the adapter stays idle.
2. `createStates()`: optional removal of existing `APPL.*` states (`reloadAllStates`), then
   `getStateConfigurations()`:
   - language (`systemLanguage`) and system unit (`systemUnit`) – from the config or detected,
   - mask tree → visible nodes filtered by `displayLevel <= maxDisplayLevel` and their
     `visibleVar` conditions; writable if `readOnly="false"` and `inputLevel <= maxInputLevel`,
   - units and formats (enum texts) in the selected language.
   Objects are created with `setObjectNotExists`; writable states are subscribed.
3. Polling every `updateInterval` seconds: `checkConnection()`, batched `readVars`, missing
   objects are created, values written with `ack: true`.
4. Write (`ack: false`): `writeState()` → `/var/readWriteVars?action=set`, then the value is
   read back and confirmed with `ack: true`.
5. Deleted state: object and value are recreated.
6. `onUnload` clears the interval.

## ID mapping

Variable names like `APPL.CtrlAppl.sParam.heatCircuit[0].values.setValue` become state IDs by
replacing `[n].` with `.n.` (`KebaStateTransformer.transformNameToId`). The middleware keeps
both directions in `_nameToId` / `_idToName`.

## Decisions and constraints

- Values from the Web HMI are always strings; `numeric` → `parseFloat`, `bool` → `'true'`.
- Reads are batched (`Keba.readVars`, 50 variables per request).
- `noImplicitAny: false` because xmldom / xpath.js have no type definitions.
