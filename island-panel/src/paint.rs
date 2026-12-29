use super::*;
use std::f64::consts::FRAC_PI_2 as Q;
fn rounded(c: Obj, x: f64, y: f64, w: f64, h: f64, t: f64, b: f64) {
    c.run("newSubPath");
    for (cx, cy, r, angle) in [
        (x + w - t, y + t, t, -1.),
        (x + w - b, y + h - b, b, 0.),
        (x + b, y + h - b, b, 1.),
        (x + t, y + t, t, 2.),
    ] {
        call!(c, "arc", cx, cy, r, angle * Q, (angle + 1.) * Q);
    }
    c.run("closePath");
}
fn surface() -> (Obj, f64, f64) {
    let size = SOURCE.run("get_surface_size");
    (SOURCE.run("get_context"), size.n("0"), size.n("1"))
}
#[no_mangle]
pub fn shadow() {
    let (c, w, h) = surface();
    let s = HOST.n("scale");
    if w > 96. * s && h > 96. * s {
        for i in (0..=40).rev() {
            let spread = i as f64 * s;
            let x = 48. * s - spread;
            let (width, height) = (w - 2. * x, h - 2. * x);
            let max = width.min(height) / 2.;
            rounded(
                c,
                x,
                x,
                width,
                height,
                (22. * s + spread).min(max),
                (22. * s + spread).min(max),
            );
            call!(
                c,
                "setSourceRGBA",
                0,
                0,
                0,
                0.017 * (-((i * i) as f64) / 288.).exp()
            );
            c.run("fill");
        }
    }
    c.run("$dispose");
}
#[no_mangle]
pub fn gauge() {
    let (c, w, h) = surface();
    let value = E.n("_percentage");
    let level = value.max(0.);
    let [r, g, b] = if E.g("_chargingBolt").g("visible").yes() {
        [0.19, 0.89, 0.41]
    } else {
        model::color(level)
    };
    let tint = |a: f64| {
        call!(c, "setSourceRGBA", r, g, b, a);
    };
    c.run("save");
    call!(c, "scale", w / 30., h / 20.);
    // A light track keeps the black digits readable at every charge level.
    rounded(c, 0.5, 2.5, 26., 15., 4.6, 4.6);
    call!(c, "setSourceRGBA", 0.65, 0.65, 0.68, 1.);
    c.run("fillPreserve");
    c.run("clip");
    call!(c, "rectangle", 0.5, 2.5, 26. * level / 100., 15);
    tint(1.);
    c.run("fill");
    c.run("restore");
    c.run("save");
    call!(c, "scale", w / 30., h / 20.);
    call!(c, "arc", 27.4, 10., 2.65, -Q, Q);
    call!(c, "setSourceRGBA", 1., 1., 1., 0.58);
    c.run("fill");
    c.run("restore");
    let label = if value.is_nan() {
        "—".to_string()
    } else {
        (level.round() as i32).to_string()
    };
    call!(
        HOST,
        "text",
        SOURCE,
        c,
        label.as_str(),
        w * 13.5 / 30.,
        h / 2.
    );
    c.run("$dispose");
}

// Keep GNOME's native icons for wired, captive portal and offline states.
#[no_mangle]
pub fn wifi() {
    let (c, w, h) = surface();
    call!(c, "scale", w / 20., h / 18.);
    let strength = E.n("_signal") as i32;
    let bars = match strength {
        4 => 3,
        3 | 2 => 2,
        1 => 1,
        _ => 0,
    };
    for (idx, r) in [2.95, 7.1, 11.45].into_iter().enumerate() {
        let half = 0.79;
        let start = -Q - half;
        let end = -Q + half;
        c.run("newPath");
        call!(c, "arc", 10., 15., r, start, end);
        if idx == 0 {
            call!(c, "lineTo", 10., 15.);
        } else {
            call!(c, "arcNegative", 10., 15., r - 2.65, end, start);
        }
        c.run("closePath");
        call!(
            c,
            "setSourceRGBA",
            1.,
            1.,
            1.,
            if idx < bars { 1. } else { 0.32 }
        );
        c.run("fill");
    }
    c.run("$dispose");
}
