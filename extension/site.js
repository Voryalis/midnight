'use strict';

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type === 'detect') reply(!!(region() || seminar()));
  return false;
});

async function runBooking() {
  let job = await chrome.runtime.sendMessage({ type: 'poll' });
  if (!job?.id) return;
  const { plan } = job,
    visit = plan.calendar.visit;
  const slot = (id) => '南-' + id + ' · ' + visit + ' · ' + plan.start + '–' + plan.end;
  const request = async (type, data = {}) => {
    const response = await chrome.runtime.sendMessage({ id: job.id, phase: job.phase, type, ...data });
    if (response?.ok === false) throw Error(response.error);
    return response;
  };
  const requireForm = () => {
    safePage();
    check(location.protocol === 'https:', 'The participant form must use HTTPS.');
    check(
      formPage() && summaryMatches(plan, job.room),
      'Participant form, building, room, date or hours changed.'
    );
  };
  const live = async () => {
    const active = await chrome.runtime.sendMessage({ type: 'poll' });
    check(
      active?.id === job.id && active.phase === 'form' && !active.plan.preview,
      'Booking changed or cancelled.'
    );
    requireForm();
  };
  async function advance(button, roomId, verify) {
    safePage();
    check(enabled(button) && verify(), 'Check the selected room, date, time or confirmation button.');
    const next = await request('advance', { room: roomId });
    check(next?.id === job.id, 'Step expired or cancelled.');
    job = next;
    safePage();
    check(enabled(button) && verify(), 'Page changed before click.');
    button.click();
  }
  let members = '';
  const publicSet = (choice) => radioSelected(choice) && !radioSelected(choice === 'yes' ? 'no' : 'yes');
  const bridge = async (op, arg) => {
    switch (op) {
      case 'region':
        await wait(() => region() || seminar(), 'Booking page missing. Check BIT access and sign-in.');
        if (!region()) {
          const tile = seminar();
          check(enabled(tile), 'Seminar room reservation unavailable.');
          tile.click();
          await wait(region, 'Region selection did not open.');
        }
        break;
      case 'date':
        return chooseDate(visit);
      case 'building':
        return choose(school, '徐特立馆');
      case 'floor':
        return choose(floor, '一层');
      case 'rooms':
        return listRooms(arg);
      case 'enabled':
        return !!enabled(room(arg));
      case 'select':
        return choose(() => room(arg), '南-' + arg.id);
      case 'confirmRegion': {
        const c = await wait(
          () => ready() && confirmButton(),
          'Missing or duplicate region confirmation.'
        );
        return advance(
          c,
          arg.id,
          () =>
            region() &&
            ready() &&
            selected(school()) &&
            selected(floor()) &&
            dateSelected(visit) &&
            roomSelected(arg) &&
            confirmButton() === c
        );
      }
      case 'slider':
        await wait(
          () =>
            /seminarroomappointments|研讨间预约|selectatime|选择时间/.test(currentText()) &&
            readTimes() &&
            ready(),
          'Time slider not found. Check the appointment page.'
        );
        break;
      case 'readSlider':
        return sliderState(arg, visit);
      case 'move':
        return moveHandle(...arg, visit);
      case 'slotReady':
        await frame();
        await wait(ready, 'Room availability did not finish loading.');
        return !conflict() && enabled(room(arg));
      case 'confirmSlot': {
        const c = await wait(
          () => ready() && confirmButton(),
          'Missing or duplicate time confirmation.'
        );
        return advance(
          c,
          arg.id,
          () =>
            ready() &&
            dateSelected(visit) &&
            roomSelected(arg) &&
            same(readTimes(), plan.target) &&
            !conflict() &&
            confirmButton() === c
        );
      }
      case 'summary':
        await wait(() => ready() && formPage(), 'Participant fields not recognized.');
        requireForm();
        break;
      case 'preview':
        return request('stop', {
          mark: 'TEST',
          message:
            'Preview reached the form for ' + slot(arg) + '. No members added or booking submitted.',
        });
      case 'form':
        requireForm();
        return request('form');
      case 'emptyMembers':
        check(
          !memberText() && !formFields().member.value,
          'A member is already present. Check the form.'
        );
        break;
      case 'add': {
        await live();
        const field = formFields().member;
        field.focus();
        setValue(field, arg);
        await wait(
          () => formFields()?.member.value === arg && enabled(addButton()),
          'Member entry unavailable.',
          2000
        );
        await live();
        check(
          formFields().member.value === arg && enabled(addButton()) && memberText() === members,
          'Member list changed.'
        );
        addButton().click();
        members = await wait(
          () => {
            const updated = memberText();
            check(
              !/失败|错误|不存在|无效|重复|invalid|alreadyadded|notfound|failed/.test(updated),
              'BIT rejected a member. Check the form.'
            );
            return (
              ready() &&
              formFields()?.member.value === '' &&
              updated.length > members.length &&
              (!members || updated.includes(members)) &&
              updated
            );
          },
          'Member addition unverified. Check the form.',
          5000
        );
        break;
      }
      case 'fill': {
        await live();
        const [key, value] = arg;
        const field = formFields()[key];
        field.focus();
        setValue(field, value);
        break;
      }
      case 'public':
        await live();
        if (!publicSet(arg)) {
          const option = pick(labels[arg]);
          check(enabled(option), 'Missing Public option.');
          option.click();
          await wait(() => publicSet(arg), 'Could not verify the Public choice.', 1500);
        }
        break;
      case 'submit': {
        await live();
        const c = finalButton();
        return advance(c, job.room, () => {
          requireForm();
          const fields = formFields();
          return (
            ready() &&
            finalButton() === c &&
            publicSet(arg.public) &&
            !fields.member.value &&
            memberText() === members &&
            ['topic', 'content', 'phone'].every(
              (k) => fields[k].value === arg[k] && fields[k].validity.valid
            ) &&
            !seen('[aria-invalid=true],.is-error,.van-field__error-message').length &&
            !conflict()
          );
        });
      }
      case 'result':
        await wait(
          () =>
            /预约成功|预订成功|reservationsuccessful|bookingsuccessful|bookedsuccessfully/.test(
              currentText()
            ),
          uncertain,
          12000
        );
        return request('stop', {
          mark: 'OK',
          message: 'Site reported success for ' + slot(job.room) + '. Verify 我的预约.',
        });
      default:
        throw Error('Unknown booking operation.');
    }
  };
  try {
    await loadCore();
    await core.drive(job, bridge);
  } catch (e) {
    const message =
      job.phase === 'sent'
        ? uncertain
        : (plan.preview ? 'Preview' : 'Booking') +
          ' · ' +
          job.phase +
          ' · ' +
          visit +
          ' · ' +
          errorText(e);
    await request('stop', { message });
  }
}
runBooking();
