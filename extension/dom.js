'use strict';
// This file only reads and manipulates visible BIT controls in the isolated world.
const check = (v, msg) => {
  if (!v) throw Error(msg);
  return v;
};
const normalize = (s) =>
  s
    .normalize('NFKC')
    .replace(/[\s\u200b-\u200f\u2060\ufeff]+/g, '')
    .replace(/[‐‑‒–—−]/g, '-')
    .toLowerCase();
const text = (el) =>
  normalize(el?.innerText || (['button', 'submit'].includes(el?.type) && el.value) || '');
const currentText = () => text(document.body);
function visible(el) {
  if (
    !el?.isConnected ||
    !el.getClientRects().length ||
    el.closest('[hidden],[inert],[aria-hidden=true]')
  )
    return false;
  if (getComputedStyle(el).visibility !== 'visible') return false;
  for (let node = el; node; node = node.parentElement)
    if (getComputedStyle(node).opacity === '0') return false;
  return true;
}
const enabled = (el) =>
  visible(el) &&
  !el.closest(
    ':disabled,[disabled],[aria-disabled=true],.disabled,.unavailable,.sold-out,.van-button--disabled,.van-slider--disabled'
  ) &&
  getComputedStyle(el).pointerEvents !== 'none';
const seen = (selector) => [...document.querySelectorAll(selector)].filter(visible);
const ready = () =>
  !seen('[aria-busy=true],.van-loading,.el-loading-mask').length &&
  !/加载中|loading\.\.\./.test(currentText());
const conflict = () =>
  /该时段已被预约|该时间段已被预约|当前时间段不可预约|thistimeslotisunavailable|thistimeslotisalreadybooked/.test(
    currentText()
  );
function safePage() {
  check(
    !seen('input[type=password],input[autocomplete=one-time-code],iframe[src*="captcha"]').length &&
      !/验证码|captcha/.test(currentText()),
    'Login or verification required. Complete it manually.'
  );
}

// Observe actual changes. The interval covers value-only updates and CSS transitions.
function wait(read, reason, limit = 8500) {
  return new Promise((resolve, reject) => {
    const observer = new MutationObserver(probe);
    const expiry = setTimeout(() => end(null, Error(reason)), limit);
    const poll = setInterval(probe, 90);
    function end(value, error) {
      observer.disconnect();
      clearTimeout(expiry);
      clearInterval(poll);
      if (error) reject(error);
      else resolve(value);
    }
    function probe() {
      try {
        safePage();
        const value = read();
        if (value) end(value);
      } catch (e) {
        end(null, e);
      }
    }
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    probe();
  });
}
function frame() {
  return new Promise((resolve) => {
    const timeout = setTimeout(resolve, 80);
    requestAnimationFrame(() => {
      clearTimeout(timeout);
      resolve();
    });
  });
}
const choiceSelector =
  'button,a,div,li,span,dd,dt,b,strong,i,em,h4,view,text,label,p,td,section,input[type=button],input[type=submit],uni-view,uni-text,uni-button,[role=button],[role=tab],[role=option],[role=radio]';
function options(re) {
  const hits = [...document.querySelectorAll(choiceSelector)].filter(
    (e) => re.test(text(e)) && visible(e)
  );
  const leaves = hits.filter((a) => !hits.some((b) => a !== b && a.contains(b)));
  return [
    ...new Set(
      leaves.map((e) => {
        const button = e.closest(
          'button,a,[role=button],[role=tab],[role=option],[role=radio],label,uni-button'
        );
        return button && re.test(text(button)) ? button : e;
      })
    ),
  ];
}
function pick(re) {
  const hits = options(re);
  return hits.length === 1 ? hits[0] : null;
}
function selected(el) {
  const label = text(el);
  for (let n = 0; el && n < 5 && text(el) === label; n++, el = el.parentElement) {
    if (
      el.matches(
        '[aria-selected=true],[aria-pressed=true],[aria-checked=true],.active,.checked,.selected,.is-selected,.is-active,.is-checked'
      )
    )
      return true;
    const c = getComputedStyle(el).backgroundColor.match(
      /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/
    );
    if (
      c &&
      Number(c[4] ?? 1) > 0.5 &&
      +c[1] < 110 &&
      +c[2] > 150 &&
      +c[3] > 150 &&
      Math.abs(c[2] - c[3]) < 50
    )
      return true;
  }
  return false;
}
async function choose(read, name) {
  const el = await wait(() => ready() && read(), 'Missing or ambiguous ' + name + '.');
  if (!selected(el)) {
    check(enabled(el), name + ' is disabled.');
    el.click();
    await frame();
  }
  await wait(() => ready() && selected(read()), 'Could not verify ' + name + ' selection.', 5000);
}
const school = () => pick(/^徐特立馆$/);
const region = () =>
  /regionselection|区域选择|选择区域|chooseschool|选择校区/.test(currentText()) && school();
const seminar = () =>
  location.pathname === '/h5/index.html' &&
  location.hash.split('?')[0] === '#/home' &&
  pick(/^(?:seminarroomreservation|研讨间预约)$/);
const floor = () => pick(/^一层$/);
const confirmButton = () => pick(/^(?:confirm|确定|确认)$/);
const dayPattern =
  /^(?:(\d{4})[-/年])?(\d{1,2})[-/月](\d{1,2})日?(?:today|tomorrow|aftertomorrow|dayaftertomorrow|今天|今日|明天|明日|后天|後天|后日|後日)?$/;
function dates() {
  return options(dayPattern).map((el) => {
    const [, year, m, d] = text(el).match(dayPattern);
    return { el, year, day: m.padStart(2, '0') + '-' + d.padStart(2, '0') };
  });
}
function dateButton(visit, all = dates()) {
  const hits = all.filter((d) => d.day === visit.slice(5) && (!d.year || d.year === visit.slice(0, 4)));
  return hits.length === 1 ? hits[0].el : null;
}
function dateSelected(visit) {
  const all = dates();
  return selected(dateButton(visit, all)) && all.filter((d) => selected(d.el)).length === 1;
}
async function chooseDate(visit) {
  try {
    await choose(() => dateButton(visit), 'date ' + visit);
    check(dateSelected(visit), 'Date selection is ambiguous.');
  } catch (e) {
    throw Error(
      errorText(e) +
        ' Dates shown · ' +
        (dates()
          .map((d) => d.day)
          .join(', ') || 'none recognized')
    );
  }
}
const roomPattern = /^南-(\d{1,2})\((\d{1,2})人间\)$/;
function tiles() {
  return options(roomPattern).map((el) => {
    const [, id, capacity] = text(el).match(roomPattern);
    return { id: +id, capacity: +capacity, el };
  });
}
function room(r, all = tiles()) {
  const found = all.filter((t) => t.id === r.id);
  if (found.length > 1) throw Error('Multiple visible controls for 南-' + r.id + '.');
  return found[0]?.capacity === r.capacity ? found[0].el : null;
}
function roomSelected(r) {
  const all = tiles();
  const el = room(r, all);
  return enabled(el) && selected(el) && all.filter((t) => selected(t.el)).length === 1;
}
async function listRooms(rooms) {
  const more = () => pick(/^(?:查看更多|viewmore|seemore|more)$/);
  await wait(
    () => ready() && (tiles().length || enabled(more())),
    'No room labels found. Check the floor and date.'
  );
  if (!room(rooms[0]) && enabled(more())) {
    more().click();
    await frame();
    await wait(() => ready() && tiles().length, 'Room list did not finish loading.');
  }
  // Give a partially rendered priority list a brief chance to complete.
  if (!room(rooms[0])) {
    try {
      await wait(() => ready() && room(rooms[0]), 'Partial list.', 240);
    } catch (e) {
      if (e.message !== 'Partial list.') throw e;
    }
  }
  const all = tiles();
  return rooms.filter((r) => enabled(room(r, all))).map((r) => r.id);
}
function readTimes() {
  const match = currentText().match(
    /(?:starttime|开始时间):?\[?(\d{1,2}):(\d\d)\]?(?:endtime|结束时间):?\[?(\d{1,2}):(\d\d)/
  );
  if (!match || +match[2] > 59 || +match[4] > 59) return null;
  const times = [+match[1] * 60 + +match[2], +match[3] * 60 + +match[4]];
  return times[0] < times[1] && times[1] <= 1440 ? times : null;
}
function handles() {
  for (const s of [
    'input[type=range]',
    '.van-slider__button-wrapper',
    '[role=slider]',
    '.irs-handle',
    '.irs-slider',
    '.vue-slider-dot',
    '.noUi-handle',
    '.el-slider__button-wrapper',
    '.weui-slider__handler',
    '.slider-handle',
  ]) {
    const pair = seen(s);
    if (pair.length === 2)
      return pair.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
  }
  return null;
}
function setValue(input, value) {
  const proto =
    input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, value);
  for (const type of ['input', 'change']) input.dispatchEvent(new Event(type, { bubbles: true }));
  input.blur();
}
const same = (a, b) => a?.[0] === b[0] && a?.[1] === b[1];
function sliderState(r, visit) {
  safePage();
  const times = check(readTimes(), 'Start and end labels are missing.');
  if (conflict()) return { times, native: false, vant: false, conflict: true, kind: 'conflict' };
  check(dateSelected(visit) && roomSelected(r), 'Room or date changed on the slider.');
  const pair = handles();
  const native = !!pair?.[0].matches('input[type=range]');
  const vant = !!pair?.[0].closest('.van-slider,.van-slider__button-wrapper');
  return { times, native, vant, conflict: false, kind: native ? 'range' : vant ? 'Vant' : 'custom' };
}
function center(el) {
  const b = el.getBoundingClientRect();
  return [b.left + b.width / 2, b.top + b.height / 2];
}
function drag(el, x, y, dx, mode) {
  const emit = (kind, px) => {
    const props = {
      bubbles: true,
      cancelable: true,
      clientX: px,
      clientY: y,
      view: window,
      button: 0,
      buttons: kind === 'up' ? 0 : 1,
    };
    if (mode === 'touch') {
      const touch = new Touch({
        ...props,
        target: el,
        identifier: 1,
        pageX: px + scrollX,
        pageY: y + scrollY,
      });
      const active = kind === 'up' ? [] : [touch];
      el.dispatchEvent(
        new TouchEvent({ down: 'touchstart', move: 'touchmove', up: 'touchend' }[kind], {
          ...props,
          touches: active,
          targetTouches: active,
          changedTouches: [touch],
        })
      );
    } else if (mode === 'pointer') {
      el.dispatchEvent(
        new PointerEvent('pointer' + kind, {
          ...props,
          pointerId: 1,
          isPrimary: true,
          pointerType: 'mouse',
        })
      );
    } else el.dispatchEvent(new MouseEvent('mouse' + kind, props));
  };
  emit('down', x);
  try {
    emit('move', x + dx / 2);
    emit('move', x + dx);
  } finally {
    emit('up', x + dx);
  }
}
async function moveHandle(r, { index, delta, mode }, before, visit) {
  const state = sliderState(r, visit);
  if (state.conflict || !same(state.times, before)) return state;
  const pair = check(handles(), 'Cannot identify exactly two slider handles.');
  const h = pair[index];
  check(enabled(h), 'The slider is locked.');
  if (mode === 'range') {
    const scale = (Number(pair[1].value) - Number(pair[0].value)) / (before[1] - before[0]);
    check(Number.isFinite(scale) && scale > 0, 'Cannot calibrate the range controls.');
    setValue(h, String(Number(h.value) + delta * scale));
  } else if (mode === 'keys') {
    const key = delta > 0 ? 'ArrowRight' : 'ArrowLeft';
    for (const type of ['keydown', 'keyup'])
      h.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true }));
  } else {
    const [x, y] = center(h);
    const scale = (center(pair[1])[0] - center(pair[0])[0]) / (before[1] - before[0]);
    check(Number.isFinite(scale) && scale > 0, 'Cannot calibrate the time slider.');
    if (mode !== 'touch' || (typeof Touch === 'function' && typeof TouchEvent === 'function'))
      drag(h, x, y, delta * scale, mode);
  }
  await frame();
  if (same(readTimes(), before) && !conflict()) {
    try {
      await wait(() => conflict() || !same(readTimes(), before), 'No motion.', 100);
    } catch (e) {
      if (e.message !== 'No motion.') throw e;
    }
  }
  await wait(() => ready() && readTimes(), 'Slider did not settle.');
  return sliderState(r, visit);
}
const finalButton = () => pick(/^(?:appointmentnow|立即预约|马上预约)$/);
const addButton = () => pick(/^(?:add|添加)$/);
const labels = {
  topic: /^主题$|^topic$|^研讨主题$|^预约主题$/,
  content: /^(applicationcontent|申请内容|申请事由)$/,
  phone: /^(phone|手机号|手机号码|联系电话|电话)$/,
  yes: /^(yes|是)$/,
  no: /^(no|否)$/,
};
const memberLabel = () =>
  pick(/^(?:participatingmembers|参与成员|参与人员|参加成员|参与人)(?:[(]可添加\d+[-–~至]\d+人[)])?$/);
function inputs() {
  return seen('input,textarea').filter(
    (e) => ['text', 'number', 'tel', 'textarea', 'search'].includes(e.type) && !e.readOnly && !e.disabled
  );
}
function linked(label, all) {
  if (!label) return null;
  let e = label;
  for (let i = 0; i < 5 && e; i++, e = e.parentElement) {
    const hits = all.filter((x) => e.contains(x));
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return null;
  }
  return null;
}
function formFields() {
  const all = inputs();
  const ids = all.filter((f) =>
    /学工号|学号|工号|student.?id|member.?id|student.?number/i.test(f.placeholder || '')
  );
  const member = ids.length === 1 ? ids[0] : linked(addButton(), all);
  const topic = linked(pick(labels.topic), all),
    content = linked(pick(labels.content), all),
    phone = linked(pick(labels.phone), all);
  if (!member || !topic || !content || !phone || new Set([member, topic, content, phone]).size !== 4)
    return null;
  if (content.tagName !== 'TEXTAREA') return null;
  return { member, topic, content, phone };
}
function formPage() {
  return (
    memberLabel() &&
    addButton() &&
    finalButton() &&
    formFields() &&
    !seen('input[type=password],input[autocomplete=one-time-code]').length &&
    !/验证码|captcha/.test(currentText())
  );
}
function summaryMatches(plan, roomId) {
  const raw = document.body.innerText.normalize('NFKC').replace(/[‐‑‒–—−]/g, '-');
  const dates = [...raw.matchAll(/(20\d\d)[-/年](\d{1,2})[-/月](\d{1,2})日?/g)].map(
    ([, y, m, d]) => y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0')
  );
  const rooms = [...raw.matchAll(/南\s*-\s*(\d+)/g)].map((m) => Number(m[1]));
  const intervals = [...raw.matchAll(/(\d{1,2}:\d\d)\s*[-~至]\s*(\d{1,2}:\d\d)/g)];
  return (
    dates.length > 0 &&
    dates.every((d) => d === plan.calendar.visit) &&
    rooms.length > 0 &&
    rooms.every((n) => n === roomId) &&
    /徐特立馆-?一层-?南-/.test(normalize(raw)) &&
    intervals.length > 0 &&
    intervals.every(([, a, b]) => a.padStart(5, '0') === plan.start && b.padStart(5, '0') === plan.end)
  );
}
function radioSelected(v) {
  const label = pick(labels[v]);
  if (!label) return false;
  const wrapper =
    label.closest('label,[role=radio],.van-radio,.el-radio,.weui-cell') || label.parentElement;
  if (!wrapper) return false;
  if (selected(label) || wrapper.matches('[aria-checked=true],.is-checked,.checked,.selected'))
    return true;
  if (
    wrapper.querySelectorAll('input[type=radio]').length === 1 &&
    wrapper.querySelector('input:checked')
  )
    return true;
  if (!wrapper.contains(pick(labels[v === 'yes' ? 'no' : 'yes']))) {
    if (wrapper.querySelector('.van-radio__icon--checked,.is-checked,[aria-checked=true]')) return true;
    return [...wrapper.querySelectorAll('i,svg,span,div')].some((e) => visible(e) && selected(e));
  }
  return false;
}
function memberList() {
  const label = memberLabel();
  let block = label,
    largest = label;
  for (let i = 0; block && i < 6; i++, block = block.parentElement) {
    if (block.contains(pick(labels.topic))) break;
    if (block.contains(addButton())) return block;
    if (block.contains(finalButton())) break;
    largest = block;
  }
  return largest;
}
function memberText() {
  const node = check(memberList(), 'Member list unavailable.');
  return text(node)
    .replace(/(?:participatingmembers|参与成员|参与人员|参加成员|参与人)/g, '')
    .replace(/[(]可添加\d+[-–~至]\d+人[)]/g, '')
    .replace(/^(?:add|添加)/, '');
}
