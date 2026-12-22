use ziye::plan::{self, Action, Form, Job, Phase, Plan, calendar, minute, rooms, tick};
use ziye::slider::{Mode, Slider};

const MIDNIGHT: i64 = 1_767_196_800_000; // 2025-12-31 16:00 UTC

fn example(preview: bool) -> Plan {
    let now = MIDNIGHT - 1;
    Plan::build(
        now,
        preview,
        "18:00",
        "21:00",
        3,
        &calendar(now, preview).unwrap().visit,
    )
    .unwrap()
}
fn form() -> Form {
    Form {
        ids: vec!["FAKE_a".into(), "FAKE_b".into()],
        topic: "Study".into(),
        content: "Exercises".into(),
        phone: "TEST".into(),
        public: "no".into(),
    }
}

#[test]
fn midnight_year_boundary() {
    let p = example(false);
    assert_eq!(p.calendar.at, MIDNIGHT);
    assert_eq!(p.calendar.release, "2026-01-01");
    assert_eq!(p.calendar.visit, "2026-01-02");
    assert_eq!(example(true).calendar.visit, "2026-01-01");
    assert_eq!(calendar(MIDNIGHT, false).unwrap().at, MIDNIGHT + 86_400_000);
    assert!(Plan::build(MIDNIGHT, false, "18:00", "21:00", 3, "2026-01-02").is_err());
}
#[test]
fn leap_day() {
    let feb27 = MIDNIGHT + (365 + 365 + 57) * 86_400_000;
    assert_eq!(calendar(feb27, false).unwrap().visit, "2028-02-29");
    assert_eq!(
        calendar(feb27 + 86_400_000, false).unwrap().visit,
        "2028-03-01"
    );
}
#[test]
fn duration_limits() {
    for bad in [
        "9:00", "25:00", "11:60", "2x:12", "09/00", "09:00:00", "：12",
    ] {
        assert_eq!(minute(bad), None);
    }
    for (end, valid) in [
        ("09:59", false),
        ("10:00", true),
        ("13:00", true),
        ("13:01", false),
        ("08:00", false),
    ] {
        assert_eq!(
            Plan::build(MIDNIGHT - 1, false, "09:00", end, 3, "2026-01-02").is_ok(),
            valid
        );
    }
}
#[test]
fn capacity_and_order() {
    let ids = |n| rooms(n).into_iter().map(|r| r.id).collect::<Vec<_>>();
    assert_eq!(ids(3), [1, 2, 9, 8, 7]);
    assert_eq!(ids(6), [1, 8, 7]);
    assert_eq!(ids(8), [8, 7]);
    assert!(ids(9).is_empty());
}
#[test]
fn only_valid_participants() {
    assert_eq!(form().people(), Ok(3));
    let mut f = form();
    f.ids.push("fake_A".into());
    assert!(f.people().is_err());
    f.ids.pop();
    f.phone = " ".into();
    assert!(f.people().is_err());
    let mut f = form();
    f.public = "unknown".into();
    assert!(f.people().is_err());
}
#[test]
fn alarm_boundaries() {
    use Action::*;
    use Phase::*;
    let at = MIDNIGHT;
    let action = |phase, offset| tick(phase, at + offset, at, at + 90000);
    assert_eq!(action(Waiting, -plan::PREPARE_MS - 1), Wait);
    assert_eq!(action(Waiting, -plan::PREPARE_MS), Prepare);
    assert_eq!(action(Prepared, -1), Wait);
    assert_eq!(action(Prepared, 0), Release);
    assert_eq!(action(Waiting, 0), Release);
    assert_eq!(action(Waiting, 60000), Release);
    assert_eq!(action(Waiting, 60001), Missed);
    assert_eq!(action(Region, 1), Hold);
    assert_eq!(action(Sent, 90000), Expired);
}
#[test]
fn no_final_click_for_preview_http_stale_or_replay() {
    let mut j = Job {
        id: "example".into(),
        phase: Phase::Form,
        plan: example(false),
        room: Some(1),
        until: MIDNIGHT + 5000,
    };
    let now = MIDNIGHT;
    let f = form();
    assert!(j.authorize(now, 1, false, Some(&f)).is_err());
    assert!(j.authorize(now, 1, true, None).is_err());
    assert!(j.authorize(now, 2, true, Some(&f)).is_err());
    assert!(j.authorize(now - 1, 1, true, Some(&f)).is_err());
    assert!(j.authorize(j.until, 1, true, Some(&f)).is_err());
    assert_eq!(j.authorize(now, 1, true, Some(&f)), Ok(Phase::Sent));
    j.plan.preview = true;
    assert!(j.authorize(now, 1, true, Some(&f)).is_err());
    j.phase = Phase::Sent;
    j.plan.preview = false;
    assert!(j.authorize(now, 1, true, Some(&f)).is_err());
}
fn play(start: [i16; 2], target: [i16; 2], limit: i16) -> [i16; 2] {
    let mut s = Slider::default();
    let mut t = start;
    for _ in 0..65 {
        let Some(g) = s.next(t, target, false, true) else {
            return t;
        };
        let before = t;
        if g.mode == Mode::Touch {
            let value = t[g.index] + g.delta;
            if g.index == 1 {
                t[1] = value.clamp(t[0] + 60, (t[0] + 240).min(limit));
            } else {
                t[0] = value.clamp((t[1] - 240).max(240), t[1] - 60);
            }
        }
        s.observe(before, t, g);
    }
    panic!("unbounded slider loop")
}
#[test]
fn evening_touch_slider() {
    assert_eq!(play([240, 300], [1080, 1260], 1320), [1080, 1260]);
    assert_eq!(play([240, 300], [1080, 1260], 1080), [1020, 1080]);
}
#[test]
fn slide_both_directions() {
    for hour in 4..=18 {
        for duration in [60, 90, 120, 180, 240] {
            let goal = [hour * 60, hour * 60 + duration];
            for from in [[240, 300], [1080, 1320], [600, 720]] {
                assert_eq!(play(from, goal, 1320), goal);
            }
        }
    }
}
