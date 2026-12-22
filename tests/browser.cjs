'use strict';
// Run with a local headless Chromium binary. All browser requests are intercepted.
const { chromium } = require('playwright');
const fs = require('node:fs'),
  path = require('node:path');
const assert = require('node:assert/strict');
const { startWorker, arm, preview, at, page: sender } = require('./worker.cjs');
const dir = path.resolve(__dirname, '../extension');
const fixture = fs.readFileSync(path.join(__dirname, 'fixture.js'), 'utf8');
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');

async function trial(browser, config = {}, live = false, legacyDir = null) {
  const page = await browser.newPage({ timezoneId: 'Asia/Baku' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const worker = startWorker();
  const want = live ? arm : preview;
  const result = await worker.post(want);
  assert(result.ok, result.error);
  if (live) {
    worker.setNow(at);
    await worker.onAlarm('midnight');
  }
  const job = worker.local.data.job;
  let finish;
  const completed = new Promise((resolve) => {
    finish = resolve;
  });
  let legacy = {
    ...job.plan,
    id: job.id,
    visit: want.visit,
    rooms: job.plan.rooms.map((x) => x.id),
    state: 'region',
  };
  await page.exposeFunction('sendToWorker', async (msg) => {
    if (legacyDir) {
      if (msg.type === 'poll') return legacy;
      if (msg.type === 'advance') {
        legacy.state = { region: 'slider', slider: 'form' }[legacy.state];
        if (msg.room) legacy.room = msg.room;
        return legacy;
      }
      if (msg.type === 'stop') {
        finish(msg.why);
        return true;
      }
    }
    const answer = await worker.post(msg, sender);
    if (msg.type === 'stop') finish(worker.local.data.last);
    return answer;
  });
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== 'https://test.invalid') return r.abort();
    if (url.pathname === '/core_bg.wasm')
      return r.fulfill({ path: path.join(dir, 'core_bg.wasm'), contentType: 'application/wasm' });
    return r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' });
  });
  await page.goto('https://test.invalid/h5/index.html#/home');
  await page.evaluate(() => {
    globalThis.chrome = {
      runtime: {
        getURL: (n) => 'https://test.invalid/' + n,
        onMessage: { addListener() {} },
        sendMessage: globalThis.sendToWorker,
      },
    };
  });
  await page.addScriptTag({ content: fixture });
  await page.evaluate((args) => mount(args), { ...config, stamp: want.visit });
  const files = legacyDir ? ['plan.js', 'site.js'] : ['core.js', 'shared.js', 'dom.js', 'site.js'];
  const source = files.map((f) => read(legacyDir || dir, f)).join('\n');
  const start = performance.now();
  let timeout;
  try {
    await page.addScriptTag({ content: source });
    const message = await Promise.race([
      completed,
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(Error('Timeout ' + errors.join(' ') + ' ' + worker.local.data.last)),
          18000
        );
      }),
    ]);
    const ms = performance.now() - start;
    const counts = await page.evaluate(() => window.counts);
    assert.deepEqual(errors, []);
    assert(!JSON.stringify(worker.local.data).includes('FAKE'));
    return { message, counts, ms };
  } finally {
    clearTimeout(timeout);
    await page.close();
  }
}
async function tests(browser) {
  const cases = [
    ['home', { home: true }, false, 1],
    ['live', {}, true, 1],
    ['hidden duplicate', { hidden: true }, false, 1],
    ['missing priority', { missing: [1] }, true, 2],
    ['delayed priority', { late: true }, false, 1],
    ['slider missing priority', { shortList: true }, false, 2],
    ['conflict', { conflict: [1] }, true, 2],
    ['capacity order', { disabled: [1, 2, 9, 8] }, false, 7],
    ['no rooms', { disabled: [1, 2, 9, 8, 7] }, false, 0],
    ['duplicate', { duplicate: true }, false, 0],
    ['verification', { verify: true }, true, 0],
    ['wrong interval', { wrong: true }, true, 0],
    ['rejected member', { badMember: true }, true, 0],
    ['touch', { mode: 'touch' }, true, 1],
    ['touch limit', { mode: 'touch', limit: 1080 }, true, 0],
    ['mouse', { mode: 'mouse' }, false, 1],
    ['pointer', { mode: 'pointer' }, false, 1],
  ];
  for (const [name, config, live, room] of cases) {
    const { counts: c, message, ms } = await trial(browser, config, live);
    console.log(name, Math.round(ms) + ' ms', message);
    if (room) {
      assert.equal(c.room, room);
      assert.deepEqual(c.times, [1080, 1260]);
      assert.equal(c.region, 1);
      assert.equal(c.slider, 1);
      assert.match(message, live ? /Site reported success/ : /Preview reached/);
      if (live) assert(c.valid);
    } else {
      assert(!/success|Preview reached/i.test(message));
      if (config.limit) assert.match(message, /17:00–18:00/);
      if (config.duplicate) assert.match(message, /Multiple/);
    }
    assert.equal(c.submitted, live && room ? 1 : 0);
    if (!live) assert.equal(c.added, 0);
  }
  console.log('PASS', cases.length, 'offline browser cases');
}
async function compare(browser, legacyDir) {
  const samples = { old: [], ziye: [] };
  for (let i = 0; i < 6; i++)
    for (const key of i % 2 ? ['old', 'ziye'] : ['ziye', 'old']) {
      const result = await trial(browser, {}, false, key === 'old' ? legacyDir : null);
      assert.match(result.message, /reached/i);
      assert.equal(result.counts.room, 1);
      assert.deepEqual(result.counts.times, [1080, 1260]);
      assert.equal(result.counts.submitted, 0);
      assert.equal(result.counts.added, 0);
      if (i) samples[key].push(Math.round(result.ms));
    }
  console.log('Preview timings in ms after one warm-up per version', samples);
  console.log(
    'Medians',
    Object.fromEntries(Object.entries(samples).map(([k, a]) => [k, a.sort((a, b) => a - b)[2]]))
  );
}
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.SHELL_CHROME || undefined,
    headless: true,
  });
  try {
    if (process.argv[2]) await compare(browser, process.argv[2]);
    else await tests(browser);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
