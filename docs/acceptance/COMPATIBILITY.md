# Browser and Device Compatibility Matrix (QA-013)

**No physical phone or tablet was used.** "Emulated" means a desktop browser with the size, touch input and identification of a phone. It does not show the touch keyboard, the real browser or the speed of a device.

| Browser | Device | Type | Workflow | Wrong input | Keyboard | 320 px, 200 % | axe | Screen reader |
|---|---|---|---|---|---|---|---|---|
| Chrome 159 | Desktop, Linux | Real browser | Passed | Passed | Passed, BUG-004, BUG-007 | Passed, BUG-006 | Passed against the accepted list | Orca, partly failed |
| Chrome 159, by hand | Desktop, Windows 11 | Real browser | Passed | Passed, BUG-010 | Passed, BUG-004, BUG-007 | Passed, BUG-006 | - | Narrator, partly failed |
| Chrome 159 | Pixel 7 | Emulated | Passed | Passed | Not applicable | Passed | - | - |
| Firefox of Playwright | Desktop, Linux | Real browser | Passed | Passed | Passed | Passed | - | - |
| WebKit of Playwright | iPhone 15 | Emulated, not Safari | Passed | Passed | Not applicable | Workflow passed. Cut off content: test corrected, see below | - | - |
| Edge, Safari | Desktop | - | Not tested | Not tested | Not tested | Not tested | - | - |
| Any | Physical phone or tablet | - | Not tested | Not tested | Not tested | Not tested | - | - |

Firefox and WebKit ran only in CI. Two WebKit tests failed in the first run because of the test itself, see the [execution report](EXECUTION-REPORT.md#corrected-test-problems). Their current result is in the [workflow runs](https://github.com/Delta-Vortex/gitea-upgrade-validation/actions/workflows/acceptance.yml).

The tests of the known defects run only in Chrome.

| Assistive technology | Status |
|---|---|
| Orca 46.1, Chrome, Linux | Tested with scripted key presses |
| Windows Narrator, Chrome, Windows 11 26H2 | Tested by hand |
| NVDA | Not tested |
| VoiceOver, TalkBack | Not tested, need physical devices |
