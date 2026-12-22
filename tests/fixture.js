// Synthetic, local-only BIT-style page. No remote resources or real participant data.
function mount({
  mode = 'range',
  missing = [],
  disabled = [],
  conflict = [],
  stamp = '2026-12-02',
  limit = 1320,
  wrong = false,
  duplicate = false,
  home = false,
  badMember = false,
  verify = false,
  shortList = false,
  hidden = false,
  late = false,
}) {
  let room = 1,
    times = mode === 'range' ? [480, 600] : [240, 300],
    date = false;
  const list = [
    [1, 6],
    [2, 5],
    [9, 5],
    [8, 8],
    [7, 8],
  ].filter(([id]) => !missing.includes(id));
  if (duplicate) list.push([1, 6]);
  const counts = (window.counts = {
    added: 0,
    submitted: 0,
    region: 0,
    slider: 0,
    room: 0,
    times: [],
    gestures: 0,
  });
  const get = (id) => document.getElementById(id);
  const mark = (b) => b.classList.add('selected');
  const label = (t) =>
    String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  function choices() {
    return (
      '<div><button id="other" class="' +
      (date ? '' : 'selected') +
      '">' +
      (stamp.endsWith('-12-01') ? '11-30' : '12-01') +
      ' Today</button><button id="date" class="' +
      (date ? 'selected' : '') +
      '">' +
      stamp.slice(5) +
      ' After tomorrow</button></div>' +
      '<section id="rooms">' +
      list
        .map(
          ([n, c]) =>
            '<button data-room="' +
            n +
            '" ' +
            (n === room ? 'class="selected" ' : '') +
            (disabled.includes(n) ? 'disabled ' : '') +
            '>南‑' +
            n +
            '（' +
            c +
            '人间）</button>'
        )
        .join('') +
      '</section>' +
      (hidden ? '<div aria-hidden="true"><button class="selected">南-1(6人间)</button></div>' : '') +
      '<button id="confirm">Confirm</button>'
    );
  }
  function bind() {
    get('date').onclick = (e) => {
      date = true;
      mark(e.target);
      get('other').className = '';
    };
    get('rooms').onclick = (e) => {
      if (!e.target.dataset.room) return;
      room = +e.target.dataset.room;
      for (const b of document.querySelectorAll('[data-room]'))
        b.classList.toggle('selected', b === e.target);
      if (get('conflict')) show();
    };
    if (late) {
      const first = document.querySelector('[data-room="1"]');
      if (first) {
        first.remove();
        setTimeout(() => get('rooms')?.prepend(first), 70);
      }
    }
  }
  function region() {
    document.body.innerHTML =
      '<h2>Region selection</h2><button id="school">徐特立馆</button><button id="floor">一层</button>' +
      choices() +
      (verify ? '<input type="password">' : '');
    for (const id of ['school', 'floor']) get(id).onclick = (e) => mark(e.target);
    bind();
    get('confirm').onclick = () => {
      counts.region++;
      slider();
    };
  }
  function show() {
    get('times').textContent =
      'Start time: [' + label(times[0]) + '] End time: [' + label(times[1]) + ']';
    get('conflict').textContent = conflict.includes(room) ? 'This time slot is unavailable' : '';
    if (mode !== 'range') for (const i of [0, 1]) get('h' + i).style.left = (times[i] * 2) / 3 + 'px';
    counts.times = times.slice();
  }
  function slider() {
    document.body.innerHTML =
      '<h2>Seminar room appointments</h2>' +
      choices() +
      '<div id="times"></div><div id="conflict"></div>' +
      (mode === 'range'
        ? '<input id="h0" type="range" min="0" max="1440" value="480"><input id="h1" type="range" min="0" max="1440" value="600">'
        : '<div class="van-slider" style="position:relative;height:32px;"><button class="van-slider__button-wrapper" id="h0" style="position:absolute;width:20px;height:20px"></button><button class="van-slider__button-wrapper" id="h1" style="position:absolute;width:20px;height:20px"></button></div>');
    for (const i of [0, 1]) {
      const el = get('h' + i);
      if (mode === 'range')
        el.oninput = () => {
          times[i] = Number(el.value);
          show();
        };
      else {
        let start = null;
        const x = (e) => (mode === 'touch' ? e.touches[0].clientX : e.clientX);
        el.addEventListener(mode + (mode === 'touch' ? 'start' : 'down'), (e) => {
          counts.gestures++;
          start = [x(e), times[i]];
        });
        el.addEventListener(mode + 'move', (e) => {
          if (!start) return;
          const val = Math.round((start[1] + (x(e) - start[0]) * 1.5) / 30) * 30;
          times[i] = i
            ? Math.min(limit, times[0] + 240, Math.max(times[0] + 60, val))
            : Math.max(240, times[1] - 240, Math.min(times[1] - 60, val));
          show();
        });
        el.addEventListener(mode + (mode === 'touch' ? 'end' : 'up'), () => {
          start = null;
        });
      }
    }
    bind();
    show();
    if (shortList) document.querySelector('[data-room="1"]')?.remove();
    get('confirm').onclick = () => {
      counts.slider++;
      counts.room = room;
      application();
    };
  }
  function application() {
    document.body.innerHTML =
      '<p>Appointment time ' +
      stamp +
      ' ' +
      label(times[0]) +
      '–' +
      label(times[1]) +
      (wrong ? ' 07:00–08:00' : '') +
      ' 徐特立馆-一层-南-' +
      room +
      '(6人间)</p>' +
      '<section><span>Participating members (可添加2-7人)</span><input id="member" placeholder="Student ID"><button id="add">Add</button><div id="added"></div></section>' +
      '<div><span>Topic</span><input id="topic"></div><div><span>Application content</span><textarea id="content"></textarea></div><div><span>Phone</span><input type="tel" id="phone"></div>' +
      '<label><input type="radio" name="public" checked>Yes</label><label><input id="no" type="radio" name="public">No</label><button id="final">Appointment now</button>';
    get('add').onclick = () => {
      counts.added++;
      get('added').textContent += badMember ? 'invalid' : get('member').value;
      get('member').value = '';
    };
    get('final').onclick = () => {
      counts.submitted++;
      counts.valid =
        get('topic').value === 'FAKE topic' &&
        get('content').value === 'FAKE content' &&
        get('phone').value === 'FAKE phone' &&
        get('no').checked &&
        get('added').textContent === 'FAKE_AFAKE_B';
      document.body.innerHTML = '<p>预约成功</p>';
    };
  }
  if (home) {
    document.body.innerHTML = '<button id="home">Seminar room reservation</button>';
    get('home').onclick = region;
  } else region();
}
