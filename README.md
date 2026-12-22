# Ziye · 子夜

Ziye schedules **one seminar room booking attempt at Beijing midnight** for BIT’s 徐特立馆, 一层. The Chromium extension includes a Rust controller compiled to WebAssembly. Helium users can load it directly.

**0.6.0** · Chromium 120+ · Local clock in UTC+8 · Independent project

## Install

1. Download this branch as a ZIP and extract it to a permanent directory. Disable any other Midnight build before scheduling.
2. In Helium or Chromium, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the **extension** directory containing `manifest.json`. A standalone Ziye ZIP contains the same files in a folder named after the version.
3. Click the Ziye moon icon to open settings. Choose **Test alarm in 45 seconds**. Close settings and leave Chromium running. The extension should reopen settings and show the measured delay. This test never contacts BIT.
4. Sign in at [BIT booking home](https://seatlib.bit.edu.cn/h5/index.html#/home) in a regular window. Refresh if it was open before installation. Leave one booking home or Region selection tab in that window. In Ziye, click **Find and save BIT tab**.
5. Check the hours and click **Preview tomorrow**. It clicks the two navigation confirmations, checks the application summary and stops before adding members or submitting. The default interval is 18:00–21:00 Beijing time.

## Schedule

Enter 2–7 distinct attending member IDs, excluding yourself, the actual topic, application content, phone and Public choice. Review the visit date, then click **Arm midnight attempt** once. Check for **Armed · alarm verified**. Keep the computer awake, Chromium running, BIT reachable and your session signed in. Restarting Chromium, disabling or reloading the extension cancels a pending booking.

| Armed in Beijing | Attempt | Visit | Immediate preview |
| --- | --- | --- | --- |
| December 23 | December 24 at 00:00 | December 25 | December 24 |

The room order is **南-1 → 南-2 → 南-9 → 南-8 → 南-7**. The configured capacities are 6, 5, 5, 8 and 8 including the applicant. Ziye skips missing, disabled, undersized and explicitly conflicting choices. Ambiguous selections, sign-in or verification prompts, unsupported controls and mismatched summaries stop the attempt. It never substitutes different hours. The interval must be 1–4 hours within one day.

Select **Cancel attempt** before final authorization to disarm. Once authorized, the final click cannot be repeated by that job. If the result is unclear, check **我的预约** before trying again. Only use automation where permitted. The actual opening time, live BIT markup, acceptance and queue order are unverified.

## If an attempt stops

| Activity or status | What to check |
| --- | --- |
| Alarm missing | Cancel, test the alarm, then arm again while the browser is running. |
| Standby tab ready | Leave the local tab open. Navigation waits until midnight. |
| Page or login missing | Check BIT access and VPN routing in this browser. Sign in again, refresh, save the tab and preview. |
| Slider stopped short | Check the displayed start and end labels, the browser time zone and the hours BIT allows. A cap at 18:00 cannot produce an interval ending at 21:00. |
| Application mismatch | Compare the building, room, date and hours in the booking tab. No final click is authorized on a mismatch. |
| Submission unverified | Check 我的预约. Do not rely on the extension badge alone. |

The most recent 32 activity entries include Beijing timestamps. **Copy log** copies them. Review logs before sharing. The saved URL drops query parameters and sign-in callbacks are excluded. Participant fields stay in extension session storage and can be removed with **Forget details**. Live entry of personal details requires HTTPS. No cookie permission, telemetry, stored passwords or external runtime dependencies.

## Implementation and tests

- Rust plans the dates, validates the application and capacity, gates the alarm and state transitions, and drives the page workflow including bounded slider calibration. The JavaScript adapter handles Chromium APIs, the settings page and DOM events.
- A wake alarm prepares a local tab up to 12 seconds before release. A worker timer, standby timer and midnight alarm share a serialized release check. Starts over 60 seconds late are skipped. A running attempt expires after 100 seconds.
- Page waits observe DOM changes. Slider gestures use fresh time labels and prefer touch events for Vant. Each confirmation rechecks the visible selection. There is no request flooding or direct access to private booking endpoints.

The prebuilt `extension/core.js` and `extension/core_bg.wasm` are included. Rebuild them after changing Rust with a stable Rust toolchain, the WebAssembly target and the matching wasm-bindgen CLI.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.114 --locked --bin wasm-bindgen
sh scripts/build.sh
cargo test --locked
cargo clippy --locked --target wasm32-unknown-unknown -- -D warnings
```

With Node.js 24 and Playwright installed locally, run the browser checks from the repository root.

```sh
npm ci --ignore-scripts
npx playwright install chromium
npm test
npm run test:extension
```

The worker tests simulate the Chromium APIs. Browser tests render synthetic pages with generated participant data. The installation test loads the unpacked extension in a disposable profile with DNS blocked and intercepts the booking page locally. It checks a preview, cancellation, standby and the 45-second alarm. No test makes a real reservation.

To compare local preview times with Chromium 0.5.0, check out commit `375e401` in a separate directory and run `node tests/browser.cjs /path/to/old/checkout/chromium`. This measures a rendered form with range inputs from script injection to preview completion. It excludes server latency and does not predict queue position.
