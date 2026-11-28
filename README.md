![Logo](admin/keenergy.png)
# ioBroker.keenergy

[![NPM version](https://img.shields.io/npm/v/iobroker.keenergy.svg)](https://www.npmjs.com/package/iobroker.keenergy)
[![Downloads](https://img.shields.io/npm/dm/iobroker.keenergy.svg)](https://www.npmjs.com/package/iobroker.keenergy)
![Number of Installations](https://iobroker.live/badges/keenergy-installed.svg)
![Current version in stable repository](https://iobroker.live/badges/keenergy-stable.svg)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)

[![NPM](https://nodei.co/npm/iobroker.keenergy.png?downloads=true)](https://nodei.co/npm/iobroker.keenergy/)

**Tests:** ![Test and Release](https://github.com/jb-io/ioBroker.keenergy/workflows/Test%20and%20Release/badge.svg)

## keenergy adapter for ioBroker

Adapter for KEBA KeEnergy Web HMI - Remote Control

![M-TEC](./doc/mtec.png)

**This adapter connects to your KeEnergy Web HMI in your local network (no cloud access!) and provides the states in your ioBroker.
You can also change certain states if allowed by definition of your Web HMI.**

## Requirements

- KEBA KeEnergy Web HMI (e.g. M-TEC heat pumps) reachable via HTTP on the local network
- Node.js >= 22
- js-controller >= 6.0.11, admin >= 7.6.20

## Configuration

![Configuration](./doc/settings.png)

### Host

This can either be an IP address or a hostname to the webinterface of your Web HMI

### Connection timeout

**UNIT:** milliseconds

Each connection has a timeout that must not be exceeded.
Large timeouts may block your system. Too small timeouts may break your connections before Web HMI could respond.

You can adapt this timeout depending on your network speed.

**Note:** the setting is currently not applied, requests use a fixed timeout of 3000 ms.

### Update interval

**UNIT:** seconds

All states are updated in a periodical interval.
Specifying to small intervals may overload either your ioBroker or your Web HMI. Larger intervals have the consequence that your data may be outdated.

### Language

The language is used to get the descriptions of the objects.

### System Unit

The system unit is used to describe the units of your data.

### Max display level / Max input level

Each data point contains a display level or a max input level to be protected from unauthorized access.
The display level defines the read access to the data whereas the input level decides for the write access.

The following user levels are known:
* (1) Easy
* (2) Customer
* (3) Servicetengineer
* (4) Serviceadmin
* (10) Manufacturer
* (99) Developer

### Remove all states on adapter start

By setting this option, all data points are removed on restarting your adapter.
This may be helpful if the system unit or language has changed or for debugging purpose.

## States

| State | Type | Description |
|---|---|---|
| `info.connection` | boolean | Web HMI reachable |
| `APPL.*` | number / boolean / string | Variables of the Web HMI, e.g. `APPL.CtrlAppl.sParam.options.hasSolar`. Array indices become path segments (`…[0].…` → `….0.…`). |

Which variables are created is taken from the Web HMI's own mask tree (`DetailMask.xml`),
filtered by the configured display level. Names, units and value lists come from the Web HMI
in the configured language and system unit. States are writable if the variable is writable on
the Web HMI and the configured input level allows it; written values are read back from the
device and confirmed with `ack: true`.

## Changelog
<!--
    Placeholder for the next version (at the beginning of the line):
    ### **WORK IN PROGRESS**
-->

### **WORK IN PROGRESS**
* [TASK] Harmonize project structure, tooling and tests
* [TASK] Require js-controller >= 6.0.11 and admin >= 7.6.20
* [TASK] Test on Node.js 22.x, 24.x and 26.x, publish to npm via trusted publishing and update the Dependabot configuration

### 0.2.1 (2024-09-18)
* (jb-io) bugfix missing dependencies

### 0.2.0 (2024-09-18)
* (jb-io) refactored code to typescript
* (jb-io) update dependencies

### 0.1.1 (2022-10-02)
* (jb-io) prepare adapter for public usage

### 0.1.0
* (jb-io) first working release

### 0.0.1
* (jb-io) initial release

## License

[Licensed under GPLv3](LICENSE) Copyright (c) 2022-2026 jb-io
