//! All scheduling uses Unix milliseconds. Local browser time is never an input.
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

const DAY: i64 = 86_400_000;
const BEIJING: i64 = 8 * 3_600_000;
const ROOMS: [(u8, u8); 5] = [(1, 6), (2, 5), (9, 5), (8, 8), (7, 8)];
pub const PREPARE_MS: i64 = 12_000;
pub const LAST_START_MS: i64 = 60_000;

#[derive(Debug, Deserialize, Serialize)]
pub struct Form {
    pub ids: Vec<String>,
    pub topic: String,
    pub content: String,
    pub phone: String,
    pub public: String,
}

impl Form {
    pub fn people(&self) -> Result<u8, &'static str> {
        if !(2..=7).contains(&self.ids.len()) {
            return Err("Enter 2–7 other member IDs. Exclude your own ID.");
        }
        for (i, id) in self.ids.iter().enumerate() {
            if id.is_empty()
                || id.contains(char::is_whitespace)
                || self.ids[..i]
                    .iter()
                    .any(|other| other.eq_ignore_ascii_case(id))
            {
                return Err("Enter distinct member IDs.");
            }
        }
        if [&self.topic, &self.content, &self.phone]
            .iter()
            .any(|s| s.trim().is_empty())
        {
            return Err("Fill in the topic, application content and phone.");
        }
        if !matches!(self.public.as_str(), "yes" | "no") {
            return Err("Choose Yes or No for Public.");
        }
        Ok(self.ids.len() as u8 + 1)
    }
}

pub fn minute(s: &str) -> Option<i16> {
    let [a, b, b':', c, d] = *s.as_bytes() else {
        return None;
    };
    if ![a, b, c, d].iter().all(u8::is_ascii_digit) {
        return None;
    }
    let h = (a - b'0') * 10 + b - b'0';
    let m = (c - b'0') * 10 + d - b'0';
    (h < 24 && m < 60).then_some(i16::from(h) * 60 + i16::from(m))
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Calendar {
    pub at: i64,
    pub release: String,
    pub visit: String,
}
fn date(ms: i64) -> Result<String, &'static str> {
    let dt = OffsetDateTime::from_unix_timestamp((ms + BEIJING).div_euclid(1000))
        .map_err(|_| "Invalid system clock.")?;
    Ok(format!(
        "{:04}-{:02}-{:02}",
        dt.year(),
        dt.month() as u8,
        dt.day()
    ))
}
pub fn calendar(now: i64, preview: bool) -> Result<Calendar, &'static str> {
    if !(0..253_402_041_600_000).contains(&now) {
        return Err("Invalid system clock.");
    }
    let next = ((now + BEIJING) / DAY + 1) * DAY - BEIJING;
    let at = if preview { now } else { next };
    Ok(Calendar {
        at,
        release: date(at)?,
        visit: date(if preview { next } else { next + DAY })?,
    })
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub struct Room {
    pub id: u8,
    pub capacity: u8,
}
pub fn rooms(people: u8) -> Vec<Room> {
    ROOMS
        .iter()
        .filter(|(_, capacity)| *capacity >= people)
        .map(|&(id, capacity)| Room { id, capacity })
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Plan {
    pub calendar: Calendar,
    pub preview: bool,
    pub start: String,
    pub end: String,
    pub target: [i16; 2],
    pub people: u8,
    pub rooms: Vec<Room>,
}
impl Plan {
    pub fn build(
        now: i64,
        preview: bool,
        start: &str,
        end: &str,
        people: u8,
        shown: &str,
    ) -> Result<Self, &'static str> {
        let calendar = calendar(now, preview)?;
        if shown != calendar.visit {
            return Err("The Beijing date changed. Check the visit date and try again.");
        }
        let (Some(a), Some(b)) = (minute(start), minute(end)) else {
            return Err("Enter 24-hour times as HH:MM.");
        };
        if !(60..=240).contains(&(b - a)) {
            return Err("Choose 1–4 hours within the same day.");
        }
        if !(3..=8).contains(&people) {
            return Err("Choose a group of 3–8 attendees including yourself.");
        }
        Ok(Self {
            calendar,
            preview,
            start: start.into(),
            end: end.into(),
            target: [a, b],
            people,
            rooms: rooms(people),
        })
    }
    pub fn accepts(&self, room: u8) -> bool {
        self.rooms.iter().any(|r| {
            r.id == room && r.capacity >= self.people && ROOMS.contains(&(room, r.capacity))
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Waiting,
    Prepared,
    Region,
    Slider,
    Form,
    Sent,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Wait,
    Prepare,
    Release,
    Missed,
    Expired,
    Hold,
}

/// Both the wake timer and the persistent browser alarm enter this same gate.
pub fn tick(phase: Phase, now: i64, at: i64, until: i64) -> Action {
    if !matches!(phase, Phase::Waiting | Phase::Prepared) {
        return if now >= until {
            Action::Expired
        } else {
            Action::Hold
        };
    }
    if now > at + LAST_START_MS {
        Action::Missed
    } else if now >= at {
        Action::Release
    } else if phase == Phase::Waiting && now >= at - PREPARE_MS {
        Action::Prepare
    } else {
        Action::Wait
    }
}

#[derive(Debug, Deserialize)]
pub struct Job {
    pub id: String,
    pub phase: Phase,
    pub plan: Plan,
    pub room: Option<u8>,
    pub until: i64,
}

impl Job {
    pub fn authorize(
        &self,
        now: i64,
        room: u8,
        secure: bool,
        form: Option<&Form>,
    ) -> Result<Phase, &'static str> {
        if now < self.plan.calendar.at || now >= self.until {
            return Err("Attempt outside its time window.");
        }
        match self.phase {
            Phase::Region if self.plan.accepts(room) => Ok(Phase::Slider),
            Phase::Slider if self.plan.accepts(room) => Ok(Phase::Form),
            Phase::Form
                if secure
                    && !self.plan.preview
                    && self.room == Some(room)
                    && self.plan.accepts(room)
                    && form.and_then(|f| f.people().ok()) == Some(self.plan.people) =>
            {
                Ok(Phase::Sent)
            }
            _ => Err("Transition refused. Check the attempt, room or participant form."),
        }
    }
}
