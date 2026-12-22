'use strict';
importScripts('core.js', 'shared.js');

const local = chrome.storage.local;
const session = chrome.storage.session;
const state = async () => (await local.get('job')).job;
const alarmNames = ['wake', 'midnight', 'deadline', 'expire', 'probe'];
let queue = Promise.resolve();
let timer;
function serial(work) {
  const task = queue.then(work);
  queue = task.catch(() => {});
  return task;
}

async function record(message, patch = {}) {
  const { events = [] } = await local.get('events');
  const stamp = new Date(Date.now() + 28800000).toISOString().slice(0, 23).replace('T', ' ');
  await local.set({ ...patch, last: message, events: [{ stamp, message }, ...events].slice(0, 32) });
}
async function badge(text) {
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: text === '!' ? '#a34024' : '#116756' });
}
async function finish(message, mark = '!') {
  clearTimeout(timer);
  await record(message, { job: null });
  await Promise.allSettled([
    ...alarmNames.map((n) => chrome.alarms.clear(n)),
    session.remove('activeForm'),
    badge(mark),
  ]);
}
async function alarm(name, when) {
  await chrome.alarms.create(name, { when });
  const saved = await chrome.alarms.get(name);
  if ((!saved || Math.abs(saved.scheduledTime - when) > 1000) && Date.now() < when)
    throw Error('Chromium did not register the ' + name + ' alarm.');
}

async function arm(m) {
  const { job, entry } = await local.get(['job', 'entry']);
  if (job) throw Error('An attempt is already active.');
  await loadCore();
  const id = crypto.randomUUID();
  if (m.type === 'probe') {
    const at = Date.now() + 45000;
    try {
      await alarm('probe', at);
      await alarm('deadline', core.deadline(at));
      await record('Alarm test scheduled for 45 seconds. No BIT request.', {
        job: { id, phase: 'waiting', probe: true, at },
      });
      await badge('TEST');
    } catch (e) {
      await finish(errorText(e));
      throw e;
    }
    return;
  }
  if (!entry || cleanURL(entry) !== entry) throw Error('Find and save a signed-in BIT tab first.');
  if (!(await chrome.permissions.contains({ origins: [bookingURL(entry).origin + '/*'] })))
    throw Error('Allow BIT site access, then refresh the booking page.');
  const preview = m.type === 'preview';
  const people = preview ? m.people : core.participants(m.form);
  if (!Number.isInteger(people) || people < 3 || people > 8) throw Error('Choose a group of 3–8.');
  const plan = core.schedule(Date.now(), preview, m.start, m.end, people, m.visit);
  const at = plan.calendar.at;
  const next = { id, plan, at, phase: 'waiting', until: core.deadline(at) };
  try {
    if (!preview) await session.set({ activeForm: m.form, template: m.form });
    await record(preview ? 'Starting preview.' : 'Registering midnight alarms.', {
      job: next,
      settings: { start: m.start, end: m.end },
    });
    if (preview) {
      await tick(id);
      return;
    }
    await alarm('deadline', core.deadline(at));
    await alarm('midnight', at);
    if (Date.now() < core.wake_time(at)) await alarm('wake', core.wake_time(at));
    await record(
      'Armed for ' +
        plan.calendar.visit +
        ' · ' +
        plan.start +
        '–' +
        plan.end +
        '. Midnight alarm verified.'
    );
    await badge('ON');
    await tick(id);
  } catch (e) {
    await finish('Setup stopped. ' + errorText(e));
    throw e;
  }
}

// The local staging page and the worker timer may both wake a job. Serial access
// and the persisted phase ensure that only one path can navigate or submit.
function countDown(job) {
  clearTimeout(timer);
  const delay = Math.max(0, job.at - Date.now());
  timer = setTimeout(() => runWake(job.id), delay);
}
async function tick(id) {
  const job = await state();
  if (!job || job.id !== id) return;
  await loadCore();
  if (job.probe) {
    if (Date.now() >= core.deadline(job.at)) await finish('Test alarm missed. No BIT request.');
    return;
  }
  const action = core.tick(job.phase, Date.now(), job.at, job.until);
  if (action === 'missed') return finish('Over 60 seconds late. Skipped this attempt.');
  if (action === 'expired')
    return finish(
      job.phase === 'sent'
        ? uncertain
        : 'Timed out during ' + job.phase + '. Check BIT access, login and site permissions.'
    );
  if (action === 'hold') return;
  if (action === 'wait') {
    if (job.phase === 'prepared') countDown(job);
    return;
  }
  if (!job.plan.preview && !(await session.get('activeForm')).activeForm)
    return finish('Browser session ended. Re-enter participants and arm again.');
  if (action === 'prepare') {
    const tab = await chrome.tabs.create({ url: chrome.runtime.getURL('standby.html'), active: false });
    job.phase = 'prepared';
    job.tab = tab.id;
    await record('Standby tab ready. Waiting for Beijing midnight.', { job });
    countDown(job);
    return;
  }
  const { entry } = await local.get('entry');
  const url = cleanURL(entry);
  if (!job.tab) {
    job.tab = (
      await chrome.tabs.create({ url: chrome.runtime.getURL('standby.html'), active: false })
    ).id;
  } else {
    const tab = await chrome.tabs.get(job.tab);
    const current = tab.pendingUrl || tab.url;
    if (current !== chrome.runtime.getURL('standby.html'))
      return finish('Standby tab changed. No submission.');
  }
  const now = Date.now();
  if (core.tick(job.phase, now, job.at, job.until) !== 'release')
    return finish('Clock or release window changed. No submission.');
  job.phase = 'region';
  job.until = now + 100000;
  clearTimeout(timer);
  await local.set({ job });
  // Start loading before ancillary logging. The poll waits in the same queue.
  await Promise.all([
    chrome.tabs.update(job.tab, { url, active: true }),
    alarm('expire', job.until),
    record(
      job.plan.preview
        ? 'Opening BIT for a preview.'
        : 'Opening BIT ' + (now - job.at) + ' ms after midnight.'
    ),
    badge('…'),
  ]);
}

function runWake(id, name) {
  return serial(async () => {
    const job = await state();
    if (!job || (id && id !== job.id)) return;
    try {
      if (job.probe && name === 'probe') {
        const delay = Date.now() - job.at;
        if (delay < 0) return alarm('probe', job.at);
        await finish(
          'Test alarm fired ' + delay + ' ms after its target. No BIT request.',
          delay > 60000 ? '!' : 'OK'
        );
        await chrome.runtime.openOptionsPage();
        return;
      }
      await tick(job.id);
    } catch (e) {
      await finish(
        job.phase === 'sent' ? uncertain : 'Failed during ' + job.phase + '. ' + errorText(e)
      );
    }
  });
}
async function setup() {
  if (await state()) throw Error('Wait for the current attempt to finish.');
  const tabs = await chrome.tabs.query({ currentWindow: true, url: origins() });
  const found = await Promise.all(
    tabs.map(async (tab) => {
      try {
        const url = cleanURL(tab.url);
        const ready = await chrome.tabs.sendMessage(tab.id, { type: 'detect' }, { frameId: 0 });
        return ready === true ? url : null;
      } catch {
        return null;
      }
    })
  );
  const pages = found.filter(Boolean);
  if (pages.length !== 1)
    throw Error(
      pages.length
        ? 'Leave one booking home or Region selection tab open in this window.'
        : 'Sign in and refresh the BIT home or Region selection tab in this window.'
    );
  await record('BIT page saved. Run a preview before arming.', { entry: pages[0] });
}

async function handle(m, sender) {
  if (sender.url === chrome.runtime.getURL('index.html')) {
    if (m.type === 'setup') await setup();
    else if (['arm', 'preview', 'probe'].includes(m.type)) await arm(m);
    else if (m.type === 'cancel') {
      const job = await state();
      if (job?.phase === 'sent') throw Error(uncertain);
      if (job) await finish('Cancelled. No final click authorized.', '');
    } else if (m.type === 'forget') {
      if (await state()) throw Error('Cancel the active attempt first.');
      await session.remove(['template', 'activeForm']);
      await record('Participant details cleared.');
    } else if (m.type === 'check') {
      const job = await state();
      if (job) await tick(job.id);
    } else throw Error('Unknown action.');
    return { ok: true };
  }
  const job = await state();
  if (!job || job.probe || !sender.tab || sender.tab.id !== job.tab || sender.frameId !== 0) return null;
  if (sender.url === chrome.runtime.getURL('standby.html')) {
    if (m.type === 'standby' && job.phase === 'prepared') return { at: job.at, id: job.id };
    if (m.type === 'timer' && job.id === m.id && job.phase === 'prepared') await tick(job.id);
    return null;
  }
  let url;
  try {
    url = bookingURL(sender.url);
  } catch {
    return null;
  }
  if (['waiting', 'prepared'].includes(job.phase) || Date.now() >= job.until) return null;
  if (m.type === 'poll') return job;
  if (m.id !== job.id || m.phase !== job.phase) return null;
  if (m.type === 'stop') {
    const success = job.phase === 'sent' && m.mark === 'OK';
    const preview = job.plan.preview && job.phase === 'form' && m.mark === 'TEST';
    await finish(
      job.phase === 'sent' && !success ? uncertain : String(m.message).slice(0, 400),
      success ? 'OK' : preview ? 'TEST' : '!'
    );
    return true;
  }
  const secure = url.protocol === 'https:';
  if (m.type === 'form' && job.phase === 'form' && !job.plan.preview && secure)
    return (await session.get('activeForm')).activeForm;
  if (m.type === 'advance') {
    await loadCore();
    if (!Number.isInteger(m.room) || m.room < 1 || m.room > 9) return null;
    const form = job.phase === 'form' ? (await session.get('activeForm')).activeForm : null;
    job.phase = core.authorize(job, Date.now(), m.room, secure, form);
    job.room = m.room;
    await record(
      {
        slider: 'Checking the interval and room availability.',
        form: 'Checking the application for 南-' + job.room + '.',
        sent: 'One final click authorized. Check 我的预约.',
      }[job.phase],
      { job }
    );
    return job;
  }
  return null;
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  serial(() => handle(m, sender)).then(
    (r) => reply(r ?? null),
    (e) => reply({ ok: false, error: errorText(e) })
  );
  return true;
});
chrome.alarms.onAlarm.addListener((a) => {
  if (alarmNames.includes(a.name)) return runWake(null, a.name);
});
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.tabs.onRemoved.addListener((id) =>
  serial(async () => {
    const job = await state();
    if (job?.tab === id)
      await finish(job.phase === 'sent' ? uncertain : 'Booking tab closed during ' + job.phase + '.');
  })
);
function restart() {
  return serial(async () => {
    const job = await state();
    if (job)
      await finish(
        job.phase === 'sent'
          ? uncertain
          : 'Browser or extension restarted. Enter participants and arm again.'
      );
    await session.remove(['template', 'activeForm']);
  });
}
chrome.runtime.onStartup.addListener(restart);
chrome.runtime.onInstalled.addListener(restart);
