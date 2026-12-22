//! WebAssembly boundary. JS owns browser objects. Rust owns the attempt and its order of operations.
use crate::plan::{self, Form, Job, Phase, Plan, Room};
use crate::slider::{Slider, Times, format_time};
use js_sys::{Function, Promise};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::JsFuture;

type Result<T> = std::result::Result<T, JsValue>;

fn encode<T: Serialize>(value: &T) -> Result<JsValue> {
    serde_wasm_bindgen::to_value(value).map_err(|_| "Cannot encode booking state.".into())
}
fn decode<T: DeserializeOwned>(input: JsValue) -> Result<T> {
    serde_wasm_bindgen::from_value(input).map_err(|_| "Incomplete booking state.".into())
}

#[wasm_bindgen]
pub fn calendar(now: f64, preview: bool) -> Result<JsValue> {
    encode(&plan::calendar(now as i64, preview)?)
}
#[wasm_bindgen]
pub fn eligible(people: u8) -> Result<JsValue> {
    encode(&plan::rooms(people))
}
#[wasm_bindgen]
pub fn participants(input: JsValue) -> Result<u8> {
    Ok(decode::<Form>(input)?.people()?)
}
#[wasm_bindgen]
pub fn schedule(
    now: f64,
    preview: bool,
    start: &str,
    end: &str,
    people: u8,
    shown: &str,
) -> Result<JsValue> {
    encode(&Plan::build(
        now as i64, preview, start, end, people, shown,
    )?)
}
#[wasm_bindgen]
pub fn wake_time(at: f64) -> f64 {
    at - plan::PREPARE_MS as f64
}
#[wasm_bindgen]
pub fn deadline(at: f64) -> f64 {
    at + plan::LAST_START_MS as f64 + 1.
}
#[wasm_bindgen]
pub fn tick(phase: JsValue, now: f64, at: f64, until: f64) -> Result<JsValue> {
    encode(&plan::tick(
        decode(phase)?,
        now as i64,
        at as i64,
        until as i64,
    ))
}
#[wasm_bindgen]
pub fn authorize(
    input: JsValue,
    now: f64,
    room: u8,
    secure: bool,
    form: JsValue,
) -> Result<JsValue> {
    let job = decode::<Job>(input)?;
    let form: Option<Form> = decode(form)?;
    encode(&job.authorize(now as i64, room, secure, form.as_ref())?)
}

/// Each operation is a narrow DOM read, gesture or extension message. A rejected
/// operation aborts the coroutine. No Rust borrow of browser data crosses await.
struct Page(Function);

#[derive(Deserialize)]
struct Readout {
    times: Times,
    native: bool,
    vant: bool,
    conflict: bool,
    kind: String,
}

impl Page {
    async fn call(&self, name: &str, args: impl Serialize) -> Result<JsValue> {
        let promise = self.0.call2(
            &JsValue::UNDEFINED,
            &JsValue::from_str(name),
            &encode(&args)?,
        )?;
        JsFuture::from(Promise::resolve(&promise)).await
    }
    async fn read<T: DeserializeOwned>(&self, name: &str, args: impl Serialize) -> Result<T> {
        decode(self.call(name, args).await?)
    }
    async fn perform(&self, name: &str, args: impl Serialize) -> Result<()> {
        self.call(name, args).await.map(|_| ())
    }

    async fn region(&self, plan: &Plan) -> Result<()> {
        self.perform("region", ()).await?;
        self.perform("date", ()).await?;
        self.perform("building", ()).await?;
        self.perform("floor", ()).await?;
        self.perform("date", ()).await?;
        let available: Vec<u8> = self.read("rooms", &plan.rooms).await?;
        let first = plan
            .rooms
            .iter()
            .find(|room| available.contains(&room.id))
            .ok_or("No enabled room of the right capacity on the region page.")?;
        self.perform("select", first).await?;
        self.perform("confirmRegion", first).await
    }

    async fn interval(&self, room: &Room, target: Times) -> Result<bool> {
        let mut slider = Slider::default();
        let mut state: Readout = self.read("readSlider", room).await?;
        let initial = state.times;
        while !state.conflict {
            if state.times == target {
                return Ok(true);
            }
            let Some(gesture) = slider.next(state.times, target, state.native, state.vant) else {
                return Err(format!("南-{} · {} slider started at {}, stopped at {}. Requested {}. Check available hours and browser time zone. No submission.",
                    room.id,state.kind,format_time(initial),format_time(state.times),format_time(target)).into());
            };
            let next: Readout = self.read("move", (room, gesture, state.times)).await?;
            slider.observe(state.times, next.times, gesture);
            state = next;
        }
        Ok(false)
    }

    async fn slider(&self, plan: &Plan) -> Result<u8> {
        self.perform("slider", ()).await?;
        self.perform("date", ()).await?;
        let available: Vec<u8> = self.read("rooms", &plan.rooms).await?;
        for room in &plan.rooms {
            if !available.contains(&room.id) || !self.read::<bool>("enabled", room).await? {
                continue;
            }
            self.perform("select", room).await?;
            self.perform("date", ()).await?;
            if !self.interval(room, plan.target).await? {
                continue;
            }
            if !self.read::<bool>("slotReady", room).await? {
                continue;
            }
            self.perform("confirmSlot", room).await?;
            return Ok(room.id);
        }
        Err("No eligible room available for the exact interval. No submission.".into())
    }

    async fn application(&self, plan: &Plan, room: u8) -> Result<bool> {
        if !plan.accepts(room) {
            return Err("Unexpected room on application.".into());
        }
        self.perform("summary", room).await?;
        if plan.preview {
            self.perform("preview", room).await?;
            return Ok(false);
        }
        let form: Form = self.read("form", ()).await?;
        if form.people()? != plan.people {
            return Err("Participant list changed.".into());
        }
        self.perform("emptyMembers", ()).await?;
        for id in &form.ids {
            self.perform("add", id).await?;
        }
        for (field, value) in [
            ("topic", &form.topic),
            ("content", &form.content),
            ("phone", &form.phone),
        ] {
            self.perform("fill", (field, value)).await?;
        }
        self.perform("public", &form.public).await?;
        self.perform("submit", &form).await?;
        Ok(true)
    }
}

/// A full page navigation creates a new content script. Resume only from the
/// phase persisted by the service worker, including result-only after a click.
#[wasm_bindgen]
pub async fn drive(input: JsValue, bridge: Function) -> Result<()> {
    let job: Job = decode(input)?;
    let page = Page(bridge);
    let mut phase = job.phase;
    let mut room = job.room;
    if phase == Phase::Region {
        page.region(&job.plan).await?;
        phase = Phase::Slider;
    }
    if phase == Phase::Slider {
        room = Some(page.slider(&job.plan).await?);
        phase = Phase::Form;
    }
    if phase == Phase::Form {
        if !page
            .application(&job.plan, room.ok_or("Missing room selection.")?)
            .await?
        {
            return Ok(());
        }
        phase = Phase::Sent;
    }
    if phase == Phase::Sent {
        page.perform("result", ()).await?;
    }
    Ok(())
}
