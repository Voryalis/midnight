# BIT Midnight Rooms for Firefox

Midnight schedules one seminar room reservation attempt at BIT’s 徐特立馆. Arm it on the 1st and it opens the booking page at midnight on the 2nd, Beijing time, to request the 3rd.

**Status** · Firefox 140+ prototype. Tests use simulated browser APIs and booking forms. Compatibility with the live BIT website and Firefox has yet to be verified.

## Load and test

1. [Download the source](https://github.com/Voryalis/midnight/archive/refs/heads/main.zip) and extract it, or clone the repository. Open `about:debugging` in Firefox, choose **This Firefox → Load Temporary Add-on**, and select `manifest.json` in the project folder. Firefox removes temporary extensions on restart. After restarting, load the manifest again and reenter the participant details.
2. In a regular Firefox window without a container, open [BIT Library](https://lib.bit.edu.cn/), go to **研讨间预约** and sign in on the university’s secure page. You can start on the [booking home page](https://seatlib.bit.edu.cn/h5/index.html#/home) showing **Seminar room reservation** or on **Region selection** showing 徐特立馆. Refresh once if this tab was already open when you loaded the add-on.
3. Open **BIT Midnight Rooms** under Firefox’s extensions icon. Under **Booking page setup** select **Use current booking page**. Allow access to the booking hosts if prompted. Save the page after the university sign-in redirect finishes. If the prompt closes the popup, reload the page and repeat the save step. The extension saves the page path and simple hash route, excluding query parameters.
4. Choose start and end times. Select **Test [date] without submitting**. The test opens a tab and clicks the two navigation buttons labeled Confirm, stopping on the participant form. It uses tomorrow’s date and a minimum party size of three if the member list is empty. It does not click Add or Appointment now.
5. Check the room, date and hours in the new tab. Reopen the add-on and click **Open status in tab** to view or copy the last result. The preview uses the numeric date in Beijing time even when the site calls it “After tomorrow”. A successful test verifies navigation only. It cannot verify that BIT will accept your IDs or final reservation. If the test stops, check the status before arming. Redact personal details and login codes from any screenshot you share.

## Arm one booking

1. In **Participants and application**, enter 2–7 distinct IDs for the people attending with you. Omit your own ID. Separate IDs with spaces or new lines. Enter the actual topic, application content and phone number. Pick **Yes** or **No** for Public.
2. Choose a start and end time 1–4 hours apart. Check the two dates in the panel. **Arm one midnight attempt** authorizes one final submission for these details. If armed on the 1st in Beijing, the page opens at 00:00 on the 2nd and the target visit is the 3rd. It will not repeat on future days.
3. You can close the popup and the original tab. Leave Firefox running, signed in and online, and keep the computer awake. Do not restart Firefox, disable the extension or reload it before the run. Use **Cancel scheduled attempt** to disarm before submission.
4. After the run check **我的预约** on the site. If the outcome is uncertain, check there before making another booking. Browser timers and the network may delay the attempt. No reservation or queue position is guaranteed.

## Room choice and stops

The order is 南-1 (6), 南-2 (5), 南-9 (5), 南-8 (8), 南-7 (8). Capacity includes the applicant. Rooms with insufficient space, disabled controls or recognized time conflicts are skipped. The requested hours never shift to a different slot. If the time is shown only by an ambiguous slider color, the extension cannot infer availability from that color.

The extension checks the date, selected room, times, summary, visible growth of the member list, filled fields and Public choice. It does not verify identities independently. A missing control, unexpected layout, expired login, unsupported slider, verification screen, unconfirmed member or ambiguous response can stop the run. It will not retry a final click. If the alarm arrives over one minute late it skips that run.

The extension supports seatlib.bit.edu.cn over HTTPS and seat.lib.bit.edu.cn over HTTP and HTTPS. It has no access to the SSO login host and excludes the seatlib.bit.edu.cn sign-in callback. It requires HTTPS on the participant screen before providing personal information. It cannot run on another host, a DingTalk-only mini app or a different desktop workflow. The timer uses midnight Beijing time. The library’s release time has yet to be independently verified. Use only if permitted under the library’s rules.

## Data

The extension uses the browser login already on the site. It has no cookie permission and no external analytics. The saved page path, requested times, party size, scheduled state and result are local. Member IDs, topic, application text, phone and Public choice are held in extension session storage. Use **Forget details** after the run to clear them. They also clear on Firefox restart. A live booking sends them to BIT. Keep real member IDs, phone numbers, login links and session data out of commits, issues and pull requests.

## Offline verification

From the repository root, use Node.js 20 or later. No dependencies need to be installed.

```sh
node tests/test.cjs
```

After a code change, click **Reload** in Firefox’s temporary add-on list and refresh the booking page before testing.

Tests use synthetic values and fake browser APIs. No live requests are sent. They exercise the calendar, length and capacity checks, scheduling, duplicate alarm handling, room fallback, test mode, participant entry and refusal to submit after mismatches. These tests do not exercise a real extension installation or the university’s JavaScript.

[Mozilla temporary installation instructions](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/) · [Firefox session storage](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/storage/session)
