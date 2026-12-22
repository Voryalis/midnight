'use strict';
// Mock only the Chromium API boundary. Exercise the packaged Rust module and real worker.
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const assert = require('node:assert/strict');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'extension', f));
const manifest = JSON.parse(read('manifest.json'));
const start = Date.parse('2026-12-01T04:30:00Z'),
  at = Date.parse('2026-12-01T16:00:00Z');
const entry = 'https://seatlib.bit.edu.cn/h5/index.html#/home';
const root = 'chrome-extension://example/';
const panel = { url: root + 'index.html' };
const page = { tab: { id: 123 }, frameId: 0, url: entry };
const form = {
  ids: ['FAKE_A', 'FAKE_B'],
  topic: 'FAKE topic',
  content: 'FAKE content',
  phone: 'FAKE phone',
  public: 'no',
};
const arm = { type: 'arm', form, start: '18:00', end: '21:00', visit: '2026-12-03' };
const preview = { ...arm, type: 'preview', form: undefined, people: 3, visit: '2026-12-02' };
function storage(data) {
  return {
    data,
    async get(keys) {
      return structuredClone(
        Object.fromEntries(
          []
            .concat(keys)
            .filter((k) => k in data)
            .map((k) => [k, data[k]])
        )
      );
    },
    async set(more) {
      Object.assign(data, structuredClone(more));
    },
    async remove(keys) {
      for (const k of [].concat(keys)) delete data[k];
    },
  };
}
function startWorker(options = {}) {
  const local = options.local || storage({ entry }),
    session = options.session || storage({});
  const alarms = options.alarms || {},
    tabs = options.tabs || new Map();
  let time = options.now ?? start,
    created = 0,
    navigated = 0,
    badge = '',
    counter = 1,
    open = 0;
  let wake, message, restart, removed;
  const timers = new Map();
  const chrome = {
    storage: { local, session },
    permissions: { contains: async () => !options.denied },
    action: {
      onClicked: { addListener() {} },
      setBadgeText: async ({ text }) => {
        badge = text;
      },
      setBadgeBackgroundColor: async () => {},
    },
    tabs: {
      onRemoved: {
        addListener(f) {
          removed = f;
        },
      },
      async create({ url }) {
        created++;
        const tab = { id: 123, url };
        tabs.set(tab.id, tab);
        return tab;
      },
      async get(id) {
        return tabs.get(id);
      },
      async update(id, { url }) {
        assert.equal(id, 123);
        assert.equal(url, entry);
        navigated++;
        tabs.set(id, { id, url });
      },
      async query() {
        return [{ id: 15, url: entry.replace('#', '?ticket=FAKE#') + '?token=FAKE' }];
      },
      async sendMessage(id, m) {
        return id === 15 && m.type === 'detect';
      },
    },
    alarms: {
      onAlarm: {
        addListener(f) {
          wake = f;
        },
      },
      async create(n, v) {
        if (n !== options.lost) alarms[n] = v.when;
      },
      async get(n) {
        return alarms[n] ? { scheduledTime: alarms[n] } : undefined;
      },
      async clear(n) {
        delete alarms[n];
      },
    },
    runtime: {
      getManifest: () => manifest,
      getURL: (p) => root + p,
      openOptionsPage: async () => {
        open++;
      },
      onInstalled: { addListener() {} },
      onStartup: {
        addListener(f) {
          restart = f;
        },
      },
      onMessage: {
        addListener(f) {
          message = f;
        },
      },
    },
  };
  class Clock extends Date {
    static now() {
      return time;
    }
  }
  const env = {
    URL,
    Request,
    Response,
    crypto: globalThis.crypto,
    Date: Clock,
    TextDecoder,
    TextEncoder,
    console,
    chrome,
    fetch: async (url) => {
      assert.equal(url, root + 'core_bg.wasm');
      return new Response(read('core_bg.wasm'), { headers: { 'Content-Type': 'application/wasm' } });
    },
    setTimeout: (run, ms) => {
      timers.set(counter, { run, ms });
      return counter++;
    },
    clearTimeout: (id) => timers.delete(id),
  };
  vm.createContext(env);
  const evaluate = (src) => vm.runInContext(src, env);
  env.importScripts = (...files) =>
    files.forEach((f) => vm.runInContext(read(f).toString(), env, { filename: f }));
  env.importScripts(manifest.background.service_worker);
  const post = (msg, sender = panel) =>
    new Promise((resolve) => assert.equal(message(msg, sender, resolve), true));
  return {
    local,
    session,
    alarms,
    tabs,
    evaluate,
    post,
    removed,
    restart,
    env,
    badge: () => badge,
    created: () => created,
    navigated: () => navigated,
    open: () => open,
    onAlarm: (n) => wake({ name: n }),
    setNow: (t) => {
      time = t;
    },
    runTimer: () => [...timers.values()][0].run(),
    timers,
  };
}
module.exports = { startWorker, arm, form, preview, at, entry, page, root, panel };
if (require.main === module) {
  const test = require('node:test');
  test('Chromium package, bindings, paths and permissions', async () => {
    assert.deepEqual(manifest.permissions, ['alarms', 'storage']);
    assert.equal(manifest.manifest_version, 3);
    assert.deepEqual(manifest.content_scripts[0].matches, manifest.host_permissions);
    assert.deepEqual(manifest.host_permissions, [
      'https://seatlib.bit.edu.cn/*',
      'https://seat.lib.bit.edu.cn/*',
      'http://seat.lib.bit.edu.cn/*',
    ]);
    assert(!manifest.browser_specific_settings);
    for (const f of [...manifest.content_scripts[0].js, 'worker.js', 'settings.js', 'standby.js'])
      new vm.Script(read(f).toString());
    for (const f of ['index.html', 'standby.html'])
      for (const [, asset] of read(f)
        .toString()
        .matchAll(/(?:src|href)="([^"]+)"/g))
        if (!asset.startsWith('https:')) assert(read(asset).length);
    assert(WebAssembly.validate(read('core_bg.wasm')));
    const sim = startWorker();
    const clean = sim.evaluate('cleanURL');
    assert.equal(
      clean('https://seat.lib.bit.edu.cn/region?ticket=x#/room?token=z'),
      'https://seat.lib.bit.edu.cn/region#/room'
    );
    for (const url of [
      'https://seatlib.bit.edu.cn.example.org',
      'https://seatlib.bit.edu.cn/api/cas/token',
      'http://seatlib.bit.edu.cn/',
      'blob:' + entry,
      'https://sso.bit.edu.cn/cas',
      'https://seatlib.bit.edu.cn:1234/',
      'https://n@seatlib.bit.edu.cn/',
    ])
      assert.throws(() => clean(url));
    assert.deepEqual(await sim.post({ type: 'setup' }).then((v) => v.ok), true);
    assert.equal(sim.local.data.entry, entry);
  });
  test('cold worker, wake, local timer and simultaneous alarm produce a single navigation', async () => {
    const old = startWorker();
    const result = await old.post(arm);
    assert(result.ok, result.error);
    assert.equal(old.alarms.midnight, at);
    assert.equal(old.alarms.wake, at - 12000);
    assert.equal(old.badge(), 'ON');
    assert(!(await old.post(arm)).ok);
    const sim = startWorker({ ...old, now: at - 12000 });
    await sim.onAlarm('wake');
    assert.equal(sim.local.data.job.phase, 'prepared');
    assert.equal(sim.navigated(), 0);
    sim.setNow(at - 1);
    await sim.onAlarm('midnight');
    assert.equal(sim.navigated(), 0);
    const id = sim.local.data.job.id;
    sim.setNow(at);
    await Promise.all([
      sim.runTimer(),
      sim.onAlarm('midnight'),
      sim.post({ type: 'timer', id }, { ...page, url: root + 'standby.html' }),
    ]);
    assert.equal(sim.navigated(), 1);
    assert.equal(sim.created(), 1);
    assert.equal(sim.local.data.job.phase, 'region');
    assert(!JSON.stringify(sim.local.data).includes('FAKE'));
  });
  test('late, cancelled, closed, expired and restarted jobs cannot continue', async () => {
    for (const type of ['late', 'cancel', 'restart', 'closed', 'expired', 'session']) {
      const s = startWorker();
      assert((await s.post(arm)).ok);
      if (type === 'cancel') await s.post({ type: 'cancel' });
      if (type === 'restart') await s.restart();
      if (type === 'session') await s.session.remove('activeForm');
      if (type === 'closed') {
        s.setNow(at - 5000);
        await s.onAlarm('wake');
        await s.removed(123);
      }
      s.setNow(at + (type === 'late' ? 60001 : 0));
      await s.onAlarm('midnight');
      if (type === 'expired') {
        s.setNow(at + 100000);
        await s.onAlarm('expire');
      }
      assert.equal(s.local.data.job, null, type);
      assert.equal(s.navigated(), type === 'expired' ? 1 : 0, type);
      assert(!s.session.data.activeForm);
    }
  });
  test('lost alarm, denied access, stale visit, missing or duplicate participants fail closed', async () => {
    for (const [options, fields] of [
      [{ lost: 'midnight' }, {}],
      [{ denied: true }, {}],
      [{}, { visit: '2026-12-04' }],
      [{}, { form: null }],
      [{}, { form: { ...form, ids: ['FAKE', 'fake'] } }],
    ]) {
      const s = startWorker(options);
      assert(!(await s.post({ ...arm, ...fields })).ok);
      assert(!s.local.data.job);
      assert(!s.session.data.activeForm);
      assert.equal(s.navigated(), 0);
    }
  });
  test('probe uses the alarm alone and never opens BIT', async () => {
    const s = startWorker();
    assert((await s.post({ type: 'probe' })).ok);
    assert.equal(s.alarms.probe, start + 45000);
    s.setNow(start + 45017);
    await s.onAlarm('probe');
    assert.match(s.local.data.last, /17 ms/);
    assert.equal(s.navigated(), 0);
    assert.equal(s.open(), 1);
  });
  test('page and sender gates, preview isolation and one final authorization', async () => {
    for (const variant of [arm, preview]) {
      const s = startWorker();
      const ok = await s.post(variant);
      assert(ok.ok, ok.error);
      if (variant === arm) {
        s.setNow(at);
        await s.onAlarm('midnight');
      }
      const job = s.local.data.job;
      assert.equal(job.phase, 'region');
      for (const invalid of [
        { frameId: 1 },
        { tab: { id: 126 } },
        { url: 'https://sso.bit.edu.cn/' },
        { url: 'https://seatlib.bit.edu.cn/api/cas/callback' },
      ]) {
        assert.equal(await s.post({ type: 'poll' }, { ...page, ...invalid }), null);
      }
      const request = (type, phase, sender = page) =>
        s.post({ type, id: job.id, phase, room: 1 }, sender);
      assert.equal((await request('advance', 'region')).phase, 'slider');
      assert.equal((await request('advance', 'slider')).phase, 'form');
      const http = { ...page, url: 'http://seat.lib.bit.edu.cn/form' };
      assert.equal(await request('form', 'form', http), null);
      assert(!(await request('advance', 'form', http)).ok);
      const data = await request('form', 'form');
      assert.equal(!!data, variant === arm);
      const replies = await Promise.all([request('advance', 'form'), request('advance', 'form')]);
      assert.equal(replies.filter((x) => x?.phase === 'sent').length, variant === arm ? 1 : 0);
      if (variant === arm) {
        assert(!(await s.post({ type: 'cancel' })).ok);
        await s.removed(123);
        assert.match(s.local.data.last, /unverified/);
      }
    }
  });
}
