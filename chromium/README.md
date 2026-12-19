# BIT Midnight Rooms 0.5.0 for Helium and Chromium

Extract the ZIP into a permanent folder. Visit chrome://extensions, turn on Developer mode, select Load unpacked and choose the folder containing manifest.json. The extension requires Chromium 120 or newer. Click the extension in the extensions menu or open its Options page. It opens a full tab.

## Verify the scheduler

Click Test alarm in 45 seconds. You can close the settings tab. A new status tab should open and show the delay. This tests browser alarm delivery and tab creation without contacting BIT. It cannot verify midnight timing or booking acceptance.

## Verify BIT access

1. In the same regular browser window, sign in at https://seatlib.bit.edu.cn/h5/index.html#/home and keep one booking home or Region selection tab open. Refresh it if opened before installation. If using Happ, confirm that BIT works in Helium with your chosen routing.
2. Select Find and save BIT tab under Booking page setup. Allow site access if prompted.
3. Set the desired Beijing hours, check the browser time zone and use Test without submitting. Preview targets tomorrow in Beijing. It may click navigation confirmations. It stops before adding members or submitting. Inspect the displayed date, room and interval. A failed preview can also mean the desired hours are unavailable.
4. Use View activity to check recent steps. The log holds up to 24 timestamped entries locally. Participant details are separate and only saved for the browser session. Forget details clears them when idle.

## One live attempt

Enter 2–7 distinct attending member IDs excluding yourself, the actual topic, content, phone and Public choice. Confirm the displayed release and visit dates. Arming on the 20th schedules midnight at the start of the 21st for a visit on the 22nd. Select Arm one midnight attempt to authorize one final submission. Confirm Armed · alarm verified and the ON badge. Only arm one browser.

Keep the browser running, laptop awake, login active and network stable. Closing settings is fine. Browser restart, extension reload or update cancels the attempt. Cancel scheduled attempt stops it before final submission. The worker checks for a missed release after 60 seconds. Browser alarms may be delayed. No booking is guaranteed. Check 我的预约 before retrying if the result is uncertain.

## Offline verification

Run node tests/test.cjs and node tests/evening.cjs from the extracted folder for simulated browser, scheduler and page checks. These tests do not contact BIT.
