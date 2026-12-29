macro_rules! call {($o:expr,$k:expr $(,$v:expr)* $(,)?)=>{($o).call($k,&[$(Obj::from($v)),*])}}
mod host;
use host::*;
mod model;
mod paint;
mod popup;
mod wireless;
use model::{Action, Hover};
use popup::*;
use std::cell::Cell;

const SEARCH: &str = "desktop-app-search@local";
const ARG: Obj = Obj(5);
const SOURCE: Obj = Obj(6);
const VALUE: Obj = Obj(7);
fn search() -> Obj {
    call!(HOST, "lookup", SEARCH)
}
fn button(i: i32) -> Obj {
    E.g(["_search", "_date", "_quick"][i as usize])
}
fn menu(i: i32) -> Obj {
    if i == 0 {
        E.g("_mergedSearch")
    } else {
        button(i).g("menu")
    }
}
fn widget(field: &str, kind: &str, css: &str) -> Obj {
    let w = call!(HOST, "widget", kind, css);
    E.set(field, w);
    w
}
fn hide(a: Obj) {
    if a.yes() {
        a.change("visible", false);
        a.watch("notify::visible", "hidden", 0);
    }
}
#[no_mangle]
pub fn hidden() {
    if SOURCE.g("visible").yes() {
        SOURCE.run("hide");
    }
}
#[no_mangle]
pub fn start() {
    let panel = HOST.g("panel");
    let status = panel.g("statusArea");
    let d = status.g("dateMenu");
    let q = status.g("quickSettings");
    E.set("_date", d);
    E.set("_quick", q);
    panel.change("style","background-color: transparent !important; background-image: none; box-shadow: none; border: none; height: 32px !important;");
    panel.style("island-panel");
    panel.g("_leftBox").change("visible", false);
    let right = panel.g("_rightBox");
    right.style("island-right");
    let group = widget("_group", "BoxLayout", "island-group");
    call!(HOST, "dispose", group);
    group.watch("destroy", "panel_removed", 0);
    HOST.g("layout")
        .g("uiGroup")
        .watch("destroy", "session_end", 0);
    group.set("y_align", HOST.g("center"));
    panel.g("_centerBox").add(group);
    let s = call!(HOST, "button", "Search apps and files");
    E.set("_search", s);
    call!(HOST, "dispose", s);
    let icon = call!(HOST, "icon", "search-symbolic.svg", 16, 0);
    icon.set("visible", true);
    icon.set("x_align", HOST.g("center"));
    icon.set("style_class", "island-lens");
    call!(HOST, "content", s, icon, 27, 26);
    call!(panel, "addToStatusArea", E.g("uuid"), s, 0, "center");
    // Search uses its own popup. Entering its dummy GNOME menu would close
    // the calendar or controls before the pointer has settled on search.
    call!(panel.g("menuManager"), "removeMenu", s.g("menu"));
    // Two 27px buttons plus one 4px gap match the 58px power area.
    let network_button = widget(
        "_networkButton",
        "Button",
        "island-button island-network-button",
    );
    network_button.set("accessible_name", "Available Wi-Fi networks");
    network_button.set("can_focus", true);
    network_button.set("y_align", HOST.g("center"));
    network_button.watch("clicked", "open_networks", 0);
    for i in 0..3 {
        if i == 1 {
            group.add(network_button);
        }
        let b = button(i);
        let c = b.g("container");
        call!(HOST, "move", c, group, -1);
        b.style("island-button");
        b.change("y_align", HOST.g("center"));
        c.change("y_align", HOST.g("center"));
        c.change("y_expand", false);
        call!(HOST, "gesture", b, false);
    }
    s.style("island-circle");
    q.style("island-battery-button");
    for (i, signal) in ["button-release-event", "touch-event", "key-press-event"]
        .iter()
        .enumerate()
    {
        s.watch(signal, "activate", i as i32);
    }
    let time = widget("_time", "Label", "island-time");
    time.set("y_align", HOST.g("center"));
    time.set("x_align", HOST.g("center"));
    call!(HOST, "content", d, time, 44, 26);
    time.watch("notify::allocation", "center_clock", 0);
    d.g("_clock").watch("notify::clock", "clock", 0);
    clock();
    call!(HOST, "move", d.g("_messageList"), HOST.g("parking"), 0);
    d.g("_date").change("visible", false);
    hide(d.g("_clocksItem"));
    hide(d.g("_weatherItem"));
    menu(1).g("box").style("island-calendar");
    menu(2).g("box").style("island-controls");
    let indicators = q.g("_indicators");
    call!(HOST, "move", indicators, right, 0);
    indicators.style("island-privacy-indicators");
    let batt = widget("_battery", "BoxLayout", "island-battery");
    batt.set("x_align", HOST.g("center"));
    let link = widget("_networkContent", "BoxLayout", "island-link");
    link.set("x_align", HOST.g("center"));
    link.set("y_align", HOST.g("center"));
    call!(HOST, "content", network_button, link, 27, 26);
    let net = widget("_networkIcon", "Icon", "island-network");
    link.add(net);
    let wifi = widget("_wifi", "DrawingArea", "island-wifi");
    wifi.set("y_align", HOST.g("center"));
    wifi.watch("repaint", "wifi", 0);
    link.add(wifi);
    batt.set("y_align", HOST.g("center"));
    let gauge = widget("_gauge", "DrawingArea", "island-gauge island-percent");
    gauge.set("y_align", HOST.g("center"));
    for (key, file) in [
        ("_chargingBolt", "bolt.svg"),
        ("_connectedPlug", "plug.svg"),
    ] {
        let a = call!(HOST, "icon", file, 14, 0);
        E.set(key, a);
        a.set("style_class", "island-charging-bolt");
        batt.add(a);
    }
    batt.add(gauge);
    call!(HOST, "content", q, batt, 58, 26);
    q.change("accessible_name", "System controls");
    let details = widget("_batteryDetails", "Label", "island-battery-details");
    details.set("visible", false);
    call!(HOST, "dispose", details);
    call!(menu(2).g("box"), "insert_child_at_index", details, 0);
    gauge.watch("repaint", "gauge", 0);
    let power = HOST.run("power");
    E.set("_powerClient", power);
    power.watch("notify::on-battery", "battery", 0);
    E.set("_mutedIndicators", HOST.g("muted"));
    indicators.watch("child-added", "attach", 0);
    wireless::setup();
    attach();
    popup::setup();
    HOST.g("manager")
        .watch("extension-state-changed", "link_search", 0);
    link_search();
    call!(HOST, "timer", 50, "tick");
}
// Clutter rounds centered allocations down when the text width is odd.
// Correct the label's subpixel offset without moving the hit target or pill.
#[no_mangle]
pub fn center_clock() {
    let label = E.g("_time");
    let parent = label.run("get_parent");
    if !parent.yes() {
        return;
    }
    let offset = (parent.n("width") - label.n("width")) / 2. - label.n("x");
    if offset.abs() <= 1. {
        label.set("translation_x", offset);
    }
}
#[no_mangle]
pub fn clock() {
    E.g("_time")
        .set("text", call!(HOST.g("clock"), "format", "%H:%M"));
}
#[no_mangle]
pub fn open_networks() {
    close_others(2);
    wireless::present(true);
}
#[no_mangle]
pub fn network() {
    let src = button(2).g("_network").g("_primaryIndicator");
    let icon = E.g("_networkIcon");
    let name = src.g("icon_name");
    let strength = ["none", "weak", "ok", "good", "excellent"]
        .iter()
        .position(|level| {
            name == Obj::from(format!("network-wireless-signal-{level}-symbolic").as_str())
        });
    let visible = src.g("visible").yes() && name.yes();
    icon.set("visible", !visible || strength.is_none());
    let wifi = E.g("_wifi");
    wifi.set("visible", visible && strength.is_some());
    if !visible {
        icon.set("icon_name", "network-offline-symbolic");
    } else if let Some(level) = strength {
        E.set("_signal", level as i32);
        wifi.run("queue_repaint");
    } else if name.yes() {
        icon.set("icon_name", name);
    }
}
#[no_mangle]
pub fn attach() {
    wireless::bind_indicators();
    let q = button(2);
    let children = q.g("_indicators").run("get_children");
    let muted = E.g("_mutedIndicators");
    let privacy = ["_remoteAccess", "_camera", "_volumeInput", "_location"].map(|k| q.g(k));
    for i in 0..children.n("length") as i32 {
        let a = children.g(&i.to_string());
        if !privacy.contains(&a) && !call!(muted, "has", a).yes() {
            call!(muted, "add", a);
            hide(a);
        }
    }
    let p = q.g("_system").g("_systemItem").g("powerToggle").g("_proxy");
    if p != E.g("_proxy") {
        E.set("_proxy", p);
        if p.yes() {
            p.watch("g-properties-changed", "battery", 0);
        }
    }
    battery();
}
#[no_mangle]
pub fn battery() {
    let p = E.g("_proxy");
    let b = if p.g("IsPresent").yes() && p.n("Percentage").is_finite() {
        Some(model::power(
            p.n("Percentage"),
            p.n("State") as i32,
            !E.g("_powerClient").run("get_on_battery").yes(),
            p.n("TimeToFull"),
            p.n("TimeToEmpty"),
        ))
    } else {
        None
    };
    E.set("_percentage", b.as_ref().map_or(NIL, |v| v.level.into()));
    E.g("_chargingBolt")
        .set("visible", b.as_ref().is_some_and(|v| v.charging));
    E.g("_connectedPlug")
        .set("visible", b.as_ref().is_some_and(|v| v.plugged));
    button(2).set(
        "accessible_name",
        b.as_ref()
            .map_or("System controls", |v| v.accessible.as_str()),
    );
    let details = E.g("_batteryDetails");
    details.set("visible", b.is_some() && !wireless::active());
    details.set("text", b.as_ref().map_or("", |v| v.details.as_str()));
    E.g("_gauge").run("queue_repaint");
}

fn close_others(index: i32) {
    for i in 1..3 {
        if i != index {
            menu(i).run("close");
        }
    }
    if index != 0 {
        let s = search();
        if s.g("_closePopup").yes() {
            s.run("_closePopup");
        }
    }
}
#[no_mangle]
pub fn activate() -> i32 {
    let key = ARG.num() == 2.;
    let accept = match ARG.num() as i32 {
        0 => VALUE.run("get_button").num() == 1.,
        1 => VALUE.run("type") == HOST.g("touchEnd"),
        _ => call!(HOST.g("keys"), "includes", VALUE.run("get_key_symbol")).yes(),
    };
    if !accept {
        return 0;
    }
    close_others(0);
    E.set("_hoverSearchOwner", NIL);
    let s = search();
    if s.g("_alive").yes() && s.g("_openPopup").yes() {
        s.run(if key { "_togglePopup" } else { "_openPopup" });
    } else {
        HOST.run("overview");
    }
    1
}
fn inside(a: Obj, x: f64, y: f64) -> bool {
    if !a.g("mapped").yes() {
        return false;
    }
    let p = call!(a, "transform_stage_point", x, y);
    p.g("0").yes()
        && (0.0..a.n("width")).contains(&p.n("1"))
        && (0.0..a.n("height")).contains(&p.n("2"))
}
// Drop state borrows before opening native menus, which emit synchronous signals.
thread_local! {
    static HOVER:Cell<[Hover;3]>=Cell::new([Hover::default();3]);
    static ON_NETWORK:Cell<bool>=const{Cell::new(false)};
}
#[no_mangle]
pub fn tick() {
    let p = HOST.g("pointer");
    let (x, y) = (p.n("0"), p.n("1"));
    let now = HOST.n("now") as u64;
    let mut states = HOVER.get();
    // The two independent targets share one menu. A fast move between them
    // can skip the intervening clock in a single pointer sample.
    let over_network = inside(E.g("_networkButton"), x, y);
    if ON_NETWORK.replace(over_network) != over_network {
        states[2] = Hover::default();
    }
    // The space between targets belongs to the header, not the desktop.
    let in_header = inside(E.g("_group"), x, y);
    if E.g("_expandedMenu").yes() {
        sync();
    }
    for i in 0..3 {
        let m = menu(i);
        if !m.yes() {
            continue;
        }
        let open = if i == 0 {
            m == E.g("_hoverSearchOwner") && m.g("_popupOpen").yes()
        } else {
            m.g("isOpen").yes()
        };
        let within = open
            && (in_header || inside(box_of(m), x, y) || inside(m.g("_activeMenu").g("box"), x, y));
        // A move between Wi-Fi and battery changes views inside the same popup.
        let switching = i == 2
            && open
            && over_network != wireless::active()
            && (over_network || inside(button(2), x, y));
        match states[i as usize].sample(
            now,
            inside(button(i), x, y) || (i == 2 && over_network),
            within,
            open && !switching,
            E.g("_expandedMenu").yes(),
        ) {
            Action::Open => {
                close_others(i);
                if i == 0 {
                    if !m.g("_popupOpen").yes() {
                        E.set("_hoverSearchOwner", m);
                        m.run("_openPopup");
                    }
                } else if i == 2 {
                    wireless::present(over_network);
                } else {
                    m.run("open");
                }
            }
            Action::Close => {
                if i == 0 {
                    E.set("_hoverSearchOwner", NIL);
                    m.run("_closePopup");
                } else {
                    m.run("close");
                }
            }
            Action::Wait => {}
        }
    }
    HOVER.set(states);
    finish_close();
}
#[no_mangle]
pub fn shutdown() {
    wireless::leave();
    if E.g("_expansion").yes() {
        E.g("_expansion").run("remove_all_transitions");
    }
    for i in 0..3 {
        if button(i).yes() {
            call!(button(i), "remove_style_class_name", "island-active");
        }
        if i > 0 && menu(i).yes() {
            menu(i).run("close");
        }
    }
    if E.g("_hoverSearchOwner").yes() {
        E.g("_hoverSearchOwner").run("_closePopup");
    }
}

// On compositor shutdown, search can reposition after the panel has gone.
#[no_mangle]
pub fn panel_removed() {
    HOST.set("live", false);
}

// Release the modal search grab before GNOME destroys the input method and panel.
#[no_mangle]
pub fn session_end() {
    HOST.set("live", false);
    let s = menu(0);
    if s.g("_alive").yes() && s.g("_popupOpen").yes() {
        s.run("_closePopup");
    }
}
