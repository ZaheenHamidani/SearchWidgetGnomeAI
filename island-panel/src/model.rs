#[derive(Default, Copy, Clone)]
pub struct Hover {
    entered: Option<u64>,
    left: Option<u64>,
    triggered: bool,
}
#[derive(PartialEq, Debug)]
pub enum Action {
    Open,
    Close,
    Wait,
}
impl Hover {
    pub fn sample(
        &mut self,
        now: u64,
        over: bool,
        inside: bool,
        open: bool,
        expanded: bool,
    ) -> Action {
        if over {
            self.left = None;
            let start = *self.entered.get_or_insert(now);
            if !self.triggered && now - start >= if expanded { 125 } else { 150 } {
                self.triggered = true;
                if !open {
                    return Action::Open;
                }
            }
        } else {
            self.entered = None;
            self.triggered = false;
            if !open || inside {
                self.left = None
            } else if now - *self.left.get_or_insert(now) >= 350 {
                self.left = None;
                return Action::Close;
            }
        }
        Action::Wait
    }
}

pub struct Power {
    pub level: f64,
    pub charging: bool,
    pub plugged: bool,
    pub details: String,
    pub accessible: String,
}
pub fn power(p: f64, state: i32, ac: bool, full: f64, empty: f64) -> Power {
    let level = p.clamp(0., 100.);
    let charging = state == 1;
    let plugged = ac && !charging;
    let status = match (state, ac) {
        (1, _) => "Charging",
        (4, true) => "Fully charged · Connected to power",
        (_, true) => "Connected to power",
        (2, _) => "On battery",
        (4, _) => "Fully charged",
        (5, _) => "Charging paused",
        (6, _) => "Plugged in",
        _ => "Battery",
    };
    let suffix = if charging {
        " Charging."
    } else if plugged {
        " Connected to power."
    } else {
        ""
    };
    let n = level.round() as u32;
    let mut details = format!("{n}% · {status}");
    let sec = match state {
        1 => full,
        2 => empty,
        _ => 0.,
    };
    if sec.is_finite() && sec > 0. {
        let m = (sec / 60.).round().max(1.) as u64;
        let duration = match (m / 60, m % 60) {
            (0, m) => format!("{m}m"),
            (h, 0) => format!("{h}h"),
            (h, m) => format!("{h}h {m}m"),
        };
        let label = if charging { "until full" } else { "remaining" };
        details.push_str(&format!(" · About {duration} {label}"));
    }
    Power {
        level,
        charging,
        plugged,
        details,
        accessible: format!("Battery {n} percent.{suffix} System controls"),
    }
}
pub fn color(level: f64) -> [f64; 3] {
    if level <= 20. {
        [1., 0.27, 0.25]
    } else if level <= 40. {
        [1., 0.82, 0.04]
    } else {
        [1.; 3]
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hover() {
        let mut h = Hover::default();
        for (ms, on, in_box, open, expanded, expect) in [
            (0, true, false, false, false, Action::Wait),
            (149, true, false, false, false, Action::Wait),
            (150, true, false, false, false, Action::Open),
            (200, false, false, true, true, Action::Wait),
            (540, false, true, true, true, Action::Wait),
            (600, false, false, true, true, Action::Wait),
            (950, false, false, true, true, Action::Close),
            (960, true, false, false, true, Action::Wait),
            (1060, true, false, false, true, Action::Wait),
            (1085, true, false, false, true, Action::Open),
        ] {
            assert_eq!(h.sample(ms, on, in_box, open, expanded), expect)
        }
    }
    #[test]
    fn charging() {
        let p = power(101., 1, true, 5400., 0.);
        assert_eq!(p.details, "100% · Charging · About 1h 30m until full");
        assert!(!p.plugged && p.charging);
    }
    #[test]
    fn connected() {
        let p = power(99.9, 4, true, 0., 0.);
        assert!(p.plugged && p.accessible.contains("Connected"));
        assert!(p.details.contains("Fully charged"));
    }
    #[test]
    fn discharge() {
        let p = power(-1., 2, false, 0., 1.);
        assert_eq!(p.level, 0.);
        assert!(p.details.ends_with("1m remaining"));
        assert!(!power(0., 2, false, 0., f64::NAN).details.contains("About"));
    }
    #[test]
    fn thresholds() {
        assert_ne!(color(20.), color(20.1));
        assert_ne!(color(40.), color(40.1));
    }
}
