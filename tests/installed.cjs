'use strict';
// An unpacked MV3 extension in a new, disposable browser profile. Block DNS and
// fulfill every BIT document locally. No credentials, real booking or BIT calls.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const ext = path.resolve(__dirname, '../extension');
const fixture = fs.readFileSync(path.join(__dirname, 'fixture.js'), 'utf8');
const home = 'https://seatlib.bit.edu.cn/h5/index.html#/home';

async function test() {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    executablePath: process.env.CHROMIUM || undefined,
    headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      '--disable-extensions-except=' + ext,
      '--load-extension=' + ext,
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
    timezoneId: 'Asia/Shanghai',
  });
  const errors = [];
  let settings,
    requests = 0;
  try {
    console.log('Chromium', context.browser()?.version());
    context.on('weberror', (e) => {
      errors.push(e.error().message);
      console.error(e.error().message);
    });
    context.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text());
    });
    const worker =
      context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }));
    const url = new URL('index.html', worker.url()).href;
    settings = await context.newPage();
    await settings.goto(url);
    await settings.waitForFunction(
      () => document.querySelector('#state').textContent === 'Not armed',
      null,
      { timeout: 10000 }
    );
    const stamp = await settings.evaluate(() => core.calendar(Date.now(), true).visit);
    await context.route(/^https?:/, async (route) => {
      const req = route.request();
      if (req.method() !== 'GET' || req.url() !== home.split('#')[0]) return route.abort();
      requests++;
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body:
          '<!doctype html><html><body><script>' +
          fixture +
          '\nmount(' +
          JSON.stringify({ stamp, mode: 'touch', home: true, missing: [1] }) +
          ');</script></body></html>',
      });
    });
    const checkMessage = async (pattern, timeout = 14000) => {
      await settings.waitForFunction(
        (re) => new RegExp(re).test(document.querySelector('#message').textContent),
        pattern,
        { timeout }
      );
      console.log(await settings.locator('#message').textContent());
    };
    const tab = await context.newPage();
    await tab.goto(home);
    await settings.bringToFront();
    assert.equal(await tab.evaluate(() => document.characterSet), 'UTF-8');
    await settings.click('#save');
    await checkMessage('BIT page saved');
    await settings.click('#preview');
    await checkMessage('Preview reached the form for 南-2');
    assert.equal(requests, 2);
    console.log('PASS installed preview on an intercepted page');
    await settings.click('summary');
    for (const [key, value] of Object.entries({
      ids: 'FAKE_A FAKE_B',
      topic: 'FAKE topic',
      content: 'FAKE content',
      phone: 'FAKE phone',
    }))
      await settings.fill('#' + key, value);
    await settings.selectOption('#public', 'no');
    await settings.click('#arm');
    await checkMessage('Midnight alarm verified');
    await settings.click('#cancel');
    await checkMessage('Cancelled');
    await settings.click('#forget');
    await checkMessage('Participant details cleared');
    assert.equal(
      await settings.evaluate(async () =>
        JSON.stringify(await chrome.storage.local.get(null)).includes('FAKE')
      ),
      false
    );
    // Seed a preview with a short deadline in this test profile only. Use real
    // chrome.alarms for wake and release, and the same worker path as midnight.
    await settings.evaluate(async () => {
      const plan = core.schedule(
        Date.now(),
        true,
        '18:00',
        '21:00',
        3,
        core.calendar(Date.now(), true).visit
      );
      const at = Date.now() + 15000;
      plan.calendar.at = at;
      const job = { id: crypto.randomUUID(), phase: 'waiting', plan, at, until: core.deadline(at) };
      await chrome.storage.local.set({ job });
      await chrome.alarms.create('wake', { when: core.wake_time(at) });
      await chrome.alarms.create('midnight', { when: at });
      await chrome.alarms.create('deadline', { when: core.deadline(at) });
    });
    await checkMessage('Standby tab ready', 10000);
    assert.equal(requests, 2);
    await checkMessage('Preview reached the form for 南-2', 25000);
    assert.equal(requests, 3);
    for (const page of context.pages().filter((p) => p.url() === home)) {
      const counts = await page.evaluate(() => window.counts);
      assert.equal(counts.added, 0);
      assert.equal(counts.submitted, 0);
    }
    await settings.bringToFront();
    await settings.click('#probe');
    await checkMessage('Alarm test scheduled');
    await settings.close();
    settings = await context.waitForEvent('page', {
      predicate: (p) => p.url().startsWith('chrome-extension:') || !p.url(),
      timeout: 65000,
    });
    await settings.waitForURL(url);
    await checkMessage('Test alarm fired');
    assert.equal(requests, 3);
    assert.deepEqual(errors, []);
    console.log(
      'PASS installed scheduling, cancellation, standby, duplicate triggers and 45-second alarm test'
    );
  } catch (e) {
    if (settings && !settings.isClosed()) {
      console.log(
        (
          await settings
            .locator('body')
            .innerText({ timeout: 2000 })
            .catch(() => '')
        ).slice(0, 1600)
      );
      console.log(
        await settings.evaluate(async () => await chrome.storage.local.get('events')).catch(() => null)
      );
    }
    throw e;
  } finally {
    await context.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
