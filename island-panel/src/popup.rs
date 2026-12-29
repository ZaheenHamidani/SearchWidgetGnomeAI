use super::*;

pub fn box_of(m: Obj) -> Obj {
    if m == menu(0) {
        m.g("_box")
    } else {
        m.g("box")
    }
}
fn bg() -> Obj {
    E.g("_expansion")
}
fn group() -> Obj {
    E.g("_group")
}
fn current() -> Obj {
    E.g("_expandedMenu")
}
pub fn setup() {
    let a = widget("_expansion", "Widget", "island-expansion");
    let shadow = widget("_expansionShadow", "DrawingArea", "");
    for w in [a, shadow] {
        w.set("visible", false);
        w.set("reactive", false);
    }
    call!(HOST, "chrome", a, HOST.g("layout").g("panelBox"));
    call!(HOST, "chrome", shadow, a);
    for (key, offset) in [("X", -48.), ("Y", -40.), ("WIDTH", 96.), ("HEIGHT", 96.)] {
        call!(HOST, "bind", shadow, a, key, offset * HOST.n("scale"));
    }
    shadow.watch("repaint", "shadow", 0);
    a.watch("notify::allocation", "clip", 0);
    for i in 1..3 {
        let m = menu(i);
        let p = m.g("_boxPointer");
        p.style("island-merged-popup");
        call!(HOST, "anchor", p, group(), 0.5);
        call!(HOST, "preserve", box_of(m));
        p.watch("notify::allocation", "sync", i);
        box_of(m).watch("notify::allocation", "sync", i);
        m.watch("open-state-changed", "changed", i);
    }
}
#[no_mangle]
pub fn link_search() {
    let indicator = HOST.g("panel").g("statusArea").g(SEARCH);
    if indicator.yes() && indicator != E.g("_hiddenSearch") {
        E.set("_hiddenSearch", indicator);
        indicator.style("island-original-search");
        hide(indicator.g("container"));
    }
    let s = search();
    if !s.g("_alive").yes() || !s.g("_box").yes() {
        if current().yes() && current() == menu(0) {
            collapse();
        }
        E.set("_mergedSearch", NIL);
        E.set("_hoverSearchOwner", NIL);
        return;
    }
    if s == menu(0) {
        return;
    }
    E.set("_mergedSearch", s);
    let b = s.g("_box");
    call!(HOST, "preserve", b);
    b.style("island-merged-search");
    call!(HOST, "afterPosition", s, "position");
    for k in ["_entry", "_replyEntry"] {
        let text = s.g(k).g("clutter_text");
        if text.yes() {
            text.watch("text-changed", "typed", 0);
        }
    }
    b.watch("notify::visible", "changed", 0);
    b.watch("notify::allocation", "sync", 0);
    if b.g("visible").yes() {
        s.run("_position");
        show(0);
    }
}
#[no_mangle]
pub fn typed() {
    if SOURCE.run("get_text").g("length").num() > 0. {
        E.set("_hoverSearchOwner", NIL);
    }
}
#[no_mangle]
pub fn position() {
    if !HOST.g("live").yes() {
        return;
    }
    if menu(0).yes() {
        let b = box_of(menu(0));
        let (x, y) = group().pos();
        call!(
            b,
            "set_position",
            x + (group().n("width") - b.n("width")) / 2.,
            y + group().n("height")
        );
    }
}
#[no_mangle]
pub fn changed() {
    let i = ARG.num() as i32;
    let m = menu(i);
    let open = if i == 0 {
        if SOURCE != box_of(m) {
            return;
        }
        SOURCE.g("visible").yes()
    } else {
        VALUE.yes()
    };
    if open {
        show(i);
    } else {
        call!(button(i), "remove_style_class_name", "island-active");
        if i == 0 {
            E.set("_hoverSearchOwner", NIL);
        }
        if m == current() {
            collapse();
        }
        if i == 2 {
            wireless::leave();
        }
    }
}
pub fn refresh_controls() {
    // Let the new content allocate before easing the shared background.
    reset(box_of(menu(2)));
    OPEN_UNTIL.set(HOST.n("now") + 205.);
    SERIAL.set(SERIAL.get().wrapping_add(1));
    bg().run("remove_all_transitions");
}
fn show(i: i32) {
    close_others(i);
    PENDING_CLOSE.set(false);
    call!(button(i), "add_style_class_name", "island-active");
    let m = menu(i);
    let b = box_of(m);
    reset(b);
    // Late first-frame allocations share one opening deadline.
    OPEN_UNTIL.set(HOST.n("now") + 245.);
    bg().run("remove_all_transitions");
    if !bg().g("visible").yes() {
        let (x, y) = group().pos();
        call!(
            HOST,
            "allocate",
            bg(),
            x,
            y,
            group().g("width"),
            group().g("height")
        );
    }
    bg().run("show");
    E.g("_expansionShadow").run("show");
    call!(group(), "add_style_class_name", "island-expanded");
    E.set("_expandedMenu", m);
    sync();
}
fn reset(b: Obj) {
    b.run("remove_clip");
    b.run("remove_all_transitions");
    b.set("opacity", 0);
    E.set("_readyPopup", NIL);
    E.set("_expansionResizing", false);
    TARGET.set(None);
}
fn collapse() {
    let b = box_of(current());
    E.set("_expandedMenu", NIL);
    reset(b);
    // GNOME closes the previous native popup before announcing its replacement.
    // Hold its current surface for one input tick so swaps never shrink to the pill.
    PENDING_CLOSE.set(true);
    bg().run("remove_all_transitions");
}
pub fn finish_close() {
    if !PENDING_CLOSE.replace(false) || current().yes() {
        return;
    }
    let (x, y) = group().pos();
    call!(
        HOST,
        "ease",
        bg(),
        x,
        y,
        group().g("width"),
        group().g("height"),
        165,
        "closed",
        0
    );
}
#[no_mangle]
pub fn closed() {
    if current().yes() {
        return;
    }
    call!(group(), "remove_style_class_name", "island-expanded");
    bg().run("hide");
    E.g("_expansionShadow").run("hide");
}
thread_local! {
 static PENDING_CLOSE:Cell<bool>=const{Cell::new(false)};
 static OPEN_UNTIL:Cell<f64>=const{Cell::new(0.)};
 static TARGET:Cell<Option<[f64;4]>>=const{Cell::new(None)};
 static SERIAL:Cell<i32>=const{Cell::new(0)};
}
#[no_mangle]
pub fn sync() {
    let m = current();
    if !m.yes() {
        return;
    }
    let b = box_of(m);
    if !bg().run("has_allocation").yes() || !b.run("has_allocation").yes() {
        return;
    }
    let (x, y) = b.pos();
    let (gx, top) = group().pos();
    let w = b.n("width");
    let h = y + b.n("height") - top;
    // A previously hidden search box can still have its old allocation when
    // the search provider positions it. Re-anchor after its width settles.
    if m == menu(0)
        && w > 0.
        && ((y - top - group().n("height")).abs() > 1.
            || (x + w / 2. - gx - group().n("width") / 2.).abs() > 2.)
    {
        position();
        return;
    }
    if w <= 0.
        || b.n("height") <= 0.
        || (y - top - group().n("height")).abs() > 1.
        || (x + w / 2. - gx - group().n("width") / 2.).abs() > 2.
        || h <= group().n("height")
    {
        return;
    }
    let target = Some([x, top, w, h]);
    if TARGET.replace(target) == target {
        return;
    }
    let id = SERIAL.get().wrapping_add(1);
    SERIAL.set(id);
    if E.g("_readyPopup") != m {
        b.run("remove_all_transitions");
        b.set("opacity", 0);
    }
    E.set("_expansionResizing", true);
    clip();
    let duration = if E.g("_readyPopup") == m {
        205
    } else {
        (OPEN_UNTIL.get() - HOST.n("now")).clamp(1., 245.) as i32
    };
    call!(HOST, "ease", bg(), x, top, w, h, duration, "settled", id);
}
#[no_mangle]
pub fn settled() {
    if !current().yes() || ARG.num() as i32 != SERIAL.get() {
        return;
    }
    E.set("_expansionResizing", false);
    let b = box_of(current());
    b.run("remove_clip");
    if E.g("_readyPopup") != current() {
        E.set("_readyPopup", current());
        call!(HOST, "fade", b, 255, 80);
    }
}
#[no_mangle]
pub fn clip() {
    let m = current();
    if !m.yes() || m != E.g("_readyPopup") || !E.g("_expansionResizing").yes() {
        return;
    }
    let b = box_of(m);
    let (x, y) = b.pos();
    let (bx, by) = bg().pos();
    let left = (bx - x).max(0.);
    let top = (by - y).max(0.);
    let right = b.n("width").min(bx + bg().n("width") - x);
    let bottom = b
        .n("height")
        .min(by + bg().n("height") - y - 22. * HOST.n("scale"));
    call!(
        b,
        "set_clip",
        left,
        top,
        (right - left).max(0.),
        (bottom - top).max(0.)
    );
}
