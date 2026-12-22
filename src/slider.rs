//! Pick the next gesture from the actual displayed interval, never from an assumed success.
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Range,
    Touch,
    Mouse,
    Pointer,
    Keys,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Gesture {
    pub index: usize,
    pub delta: i16,
    pub mode: Mode,
}
pub type Times = [i16; 2];

#[derive(Default)]
pub struct Slider {
    preferred: Option<Mode>,
    tried: Vec<(Times, usize, Mode)>,
}
impl Slider {
    pub fn next(
        &mut self,
        current: Times,
        target: Times,
        native: bool,
        vant: bool,
    ) -> Option<Gesture> {
        if current[0] < 0 || current[1] > 1440 || current[0] >= current[1] || self.tried.len() >= 64
        {
            return None;
        }
        use Mode::*;
        let modes: &[Mode] = if native {
            &[Range]
        } else if vant {
            &[Touch, Mouse, Pointer, Keys]
        } else {
            &[Mouse, Pointer, Touch, Keys]
        };
        // Extend the window on its leading edge, then bring the trailing edge along.
        // A capped end handle must not block a move of the start handle.
        let order = if target[0] < current[0] {
            [0, 1]
        } else {
            [1, 0]
        };
        let distance = |i: usize| target[i] - current[i];
        let extending = if order[0] == 0 {
            distance(0) < 0
        } else {
            distance(1) > 0
        };
        let capped = current[1] - current[0] >= 240;
        let order = if capped && extending && distance(order[1]) != 0 {
            [order[1], order[0]]
        } else {
            order
        };
        for index in order {
            // Do not cross handles even on sliders that would silently swap them.
            let delta = if index == 0 {
                target[0].min(current[1] - 60) - current[0]
            } else {
                target[1].max(current[0] + 60) - current[1]
            };
            if delta == 0 {
                continue;
            }
            for mode in self.preferred.into_iter().chain(modes.iter().copied()) {
                let key = (current, index, mode);
                if modes.contains(&mode) && !self.tried.contains(&key) {
                    self.tried.push(key);
                    return Some(Gesture { index, delta, mode });
                }
            }
        }
        None
    }
    pub fn observe(&mut self, before: Times, after: Times, gesture: Gesture) {
        if before != after {
            self.preferred = Some(gesture.mode);
        }
    }
}
pub fn format_time([a, b]: Times) -> String {
    format!("{:02}:{:02}–{:02}:{:02}", a / 60, a % 60, b / 60, b % 60)
}
