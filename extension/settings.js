'use strict';

const $ = (id) => document.getElementById(id);
const local = chrome.storage.local;
const session = chrome.storage.session;
const keys = ['ids', 'topic', 'content', 'phone', 'public'];
const form = () => {
  const result = Object.fromEntries(keys.map((k) => [k, $(k).value.trim()]));
  result.ids = result.ids.split(/[\s,，;；]+/).filter(Boolean);
  return result;
};
let locked = true,
  running = false,
  visit,
  testDate,
  revision = 0,
  events = [];
const pending = () => Math.max(3, form().ids.length + 1);

function draw() {
  const count = form().ids.length;
  $('people').textContent = count >= 2 ? String(count + 1) : '3–8';
  $('count').textContent = count + ' ID' + (count === 1 ? '' : 's');
  $('rooms').textContent =
    count > 7
      ? 'Group exceeds capacity'
      : core
          .eligible(pending())
          .map((r) => '南-' + r.id)
          .join(' → ');
}
function say(text, error = false) {
  $('message').textContent = text;
  $('message').classList.toggle('error', error);
}
async function rpc(type, payload = {}) {
  const res = await chrome.runtime.sendMessage({ type, ...payload });
  if (!res?.ok) throw Error(res?.error || 'Worker did not respond. Reload the extension.');
}
function drawLog(items) {
  events = items;
  const nodes = items.map(({ stamp, message }) => {
    const row = document.createElement('li'),
      time = document.createElement('time');
    time.textContent = stamp;
    row.append(time, message);
    return row;
  });
  $('events').replaceChildren(...nodes);
  if (!nodes.length) $('events').textContent = 'No attempts yet.';
  $('copy').disabled = !items.length;
}
async function refresh(initial = false) {
  const rev = ++revision;
  const {
    job,
    entry,
    settings,
    last,
    events = [],
  } = await local.get(['job', 'entry', 'settings', 'last', 'events']);
  const waiting = job && !job.probe && ['waiting', 'prepared'].includes(job.phase);
  const alarm = waiting ? await chrome.alarms.get('midnight') : null;
  const template = initial ? (await session.get('template')).template : null;
  if (rev !== revision) return;
  if (initial) {
    if (template) for (const k of keys) $(k).value = k === 'ids' ? template.ids.join('\n') : template[k];
    if (settings) for (const k of ['start', 'end']) $(k).value = settings[k];
  }
  locked = !!job;
  const schedule = job?.plan?.calendar || core.calendar(Date.now(), false);
  testDate = core.calendar(Date.now(), true).visit;
  visit = schedule.visit;
  $('release').textContent = schedule.release;
  $('releaseLabel').textContent = job?.plan?.preview ? 'Preview today' : 'Next attempt · 00:00';
  $('visit').textContent = visit;
  $('site').textContent = entry
    ? 'Saved · ' + entry
    : 'Sign in and keep one booking home or Region selection tab open in this window.';
  $('save').classList.toggle('saved', !!entry);
  $('save').textContent = entry ? 'Update saved BIT tab' : 'Find and save BIT tab';
  $('hint').textContent =
    'Preview checks ' +
    testDate +
    ' without submitting. Arming authorizes one final submission for ' +
    visit +
    '.';
  $('zone').textContent =
    new Date(schedule.at).getTimezoneOffset() === -480
      ? ''
      : 'Browser time zone · ' +
        Intl.DateTimeFormat().resolvedOptions().timeZone +
        '. Check the hours displayed by BIT.';
  let label = 'Not armed';
  let error = false;
  if (job?.probe) label = 'Testing alarm';
  else if (waiting) {
    error = !alarm || Math.abs(alarm.scheduledTime - job.at) > 1000;
    label = error
      ? 'Alarm missing · cancel and re-arm'
      : job.phase === 'prepared'
        ? 'On standby'
        : 'Armed · alarm verified';
  } else if (job) label = job.plan.preview ? 'Running preview' : 'Running · ' + job.phase;
  $('state').textContent = label;
  $('state').dataset.kind = error ? 'error' : 'normal';
  for (const name of ['arm', 'preview', 'start', 'end', 'save', 'probe', 'forget', ...keys])
    $(name).disabled = locked;
  for (const name of ['arm', 'preview']) $(name).hidden = locked;
  $('cancel').hidden = !job || job.phase === 'sent';
  $('cancel').textContent = job?.probe
    ? 'Cancel test'
    : job?.plan?.preview
      ? 'Cancel preview'
      : 'Cancel attempt';
  draw();
  drawLog(events);
  say(last || 'Save the booking page and preview the requested hours before arming.');
}
async function action(type) {
  if (running) return;
  running = true;
  try {
    let extra = {};
    if (type === 'setup' && !(await chrome.permissions.request({ origins: origins() })))
      throw Error('BIT site access is required.');
    if (type === 'arm' || type === 'preview') {
      if (!$('settings').reportValidity()) return;
      extra = {
        start: $('start').value,
        end: $('end').value,
        people: pending(),
        visit: type === 'arm' ? visit : testDate,
      };
      if (type === 'arm') {
        extra.form = form();
        try {
          core.participants(extra.form);
        } catch (e) {
          $('participant').open = true;
          throw e;
        }
      }
    }
    await rpc(type, extra);
    if (type === 'forget') for (const k of keys) $(k).value = '';
    await refresh();
  } catch (e) {
    say(errorText(e), true);
  } finally {
    running = false;
  }
}
function clock() {
  const now = Date.now();
  $('clock').textContent = new Date(now + 28800000).toISOString().slice(11, 19);
  if (!locked && testDate !== core.calendar(now, true).visit) refresh();
}
async function init() {
  await loadCore();
  await rpc('check');
  await refresh(true);
  for (const k of keys)
    $(k).oninput = () => {
      if (locked) return;
      draw();
      session.set({ template: form() }).catch(() => say('Unable to save session details.', true));
    };
  $('settings').onsubmit = (e) => e.preventDefault();
  for (const k of ['arm', 'preview', 'cancel', 'probe', 'forget', 'save'])
    $(k).onclick = () => action(k === 'save' ? 'setup' : k);
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(events.map((e) => e.stamp + '  ' + e.message).join('\n'));
      $('copy').textContent = 'Copied';
      setTimeout(() => ($('copy').textContent = 'Copy log'), 1800);
    } catch {
      say('Select the activity text to copy it.', true);
    }
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') refresh();
  });
  clock();
  setInterval(clock, 1000);
}
init().catch((e) => {
  say(errorText(e), true);
  $('state').textContent = 'Unavailable';
});
