# Browser and Device Compatibility Matrix (QA-013)

**No physical phone or tablet was used.** "Emulated" means a desktop browser with the size, touch input and identification of a phone. It does not show the touch keyboard, the real browser or the speed of a device.

| Browser | Device | Type | Workflow | Wrong input | Keyboard | 320 px, 200 % | axe | Screen reader |
|---|---|---|---|---|---|---|---|---|
| Chrome 159 | Desktop, Linux | Real browser | Passed | Passed | Passed, BUG-004, BUG-007 | Passed, BUG-006 | Passed against the accepted list | Orca, partly failed |
| Chrome 159 | Pixel 7 | Emulated | Passed | Passed | Not applicable | Passed | - | - |
| Firefox | Desktop, Linux | Real browser | CI | CI | CI | CI | - | - |
| WebKit | iPhone 15 | Emulated, not Safari | CI | CI | Not applicable | CI | - | - |
| Edge, Safari | Desktop | - | Not tested | Not tested | Not tested | Not tested | - | - |
| Any | Physical phone or tablet | - | Not tested | Not tested | Not tested | Not tested | - | - |

"CI" means: runs for the first time in the checks of the pull request, no result yet.

| Assistive technology | Status |
|---|---|
| Orca 46.1, Chrome, Linux | Tested |
| NVDA, Windows Narrator | Not tested, no Windows installation in the test environment |
| VoiceOver, TalkBack | Not tested, need physical devices |
