// Use GNOME's existing Wi-Fi menu items so credentials, network selection,
// device changes and signal strength remain owned by NetworkManager and Shell.
use super::*;

fn toggle() -> Obj {
    button(2).g("_network").g("_wirelessToggle")
}
pub fn active() -> bool {
    E.g("_networksOpen").yes()
}

pub fn setup() {
    let note = widget("_wifiMessage", "Label", "island-network-message");
    note.set("visible", false);
    call!(HOST, "dispose", note);
    menu(2).g("box").add(note);
}

// Quick Settings can finish loading NetworkManager after the island starts.
pub fn bind_indicators() {
    let primary = button(2).g("_network").g("_primaryIndicator");
    if primary.yes() && primary != E.g("_boundNetwork") {
        E.set("_boundNetwork", primary);
        primary.watch("notify::visible", "network", 0);
        primary.watch("notify::icon-name", "network", 0);
    }
    network();
    let wifi = toggle();
    if wifi.yes() && wifi != E.g("_boundWireless") {
        E.set("_boundWireless", wifi);
        wifi.watch("notify::menu-enabled", "wifi_status", 0);
        wifi.watch("notify::checked", "wifi_status", 0);
        wifi.watch("notify::visible", "wifi_status", 0);
    }
}

#[no_mangle]
pub fn wifi_status() {
    if !active() {
        return;
    }
    let wifi = toggle();
    let text = if !wifi.yes() || !wifi.g("visible").yes() {
        "Wi-Fi unavailable"
    } else if !wifi.g("checked").yes() {
        "Wi-Fi is off"
    } else if !wifi.g("menu_enabled").yes() {
        "Wi-Fi hotspot active"
    } else {
        ""
    };
    let note = E.g("_wifiMessage");
    note.set("text", text);
    note.set("visible", !text.is_empty());
    if !text.is_empty() {
        stop_scan();
    } else if !E.g("_scanning").yes() && !wifi.g("_scanTimeoutId").yes() {
        wifi.run("_startScanning");
        E.set("_scanning", true);
    }
}
fn stop_scan() {
    if E.g("_scanning").yes() {
        E.set("_scanning", false);
        let wifi = toggle();
        if wifi.yes() {
            wifi.run("_stopScanning");
        }
    }
}
pub fn enter() {
    if active() {
        return;
    }
    let quick = menu(2);
    let sub = quick.g("_activeMenu");
    if sub.yes() {
        call!(sub, "close", 0);
    }
    let wifi = toggle().g("menu");
    E.set("_networksOpen", true);
    E.set("_gridVisible", quick.g("_grid").g("visible"));
    quick.g("_grid").run("hide");
    E.g("_batteryDetails").run("hide");
    if wifi.yes() {
        let list = wifi.g("box");
        // Native access-point rows dismiss their top-level menu on selection.
        // Route that dismissal to the island while it owns the network list.
        E.set("_wifiMenuParent", wifi.g("_parent"));
        call!(wifi, "_setParent", quick);
        E.set("_nativeWifi", wifi);
        E.set("_wifiParent", list.run("get_parent"));
        E.set("_wifiOpacity", list.g("opacity"));
        list.run("remove_all_transitions");
        call!(E.g("_wifiParent"), "remove_child", list);
        call!(list, "add_style_class_name", "island-networks");
        list.set("opacity", 255);
        quick.g("box").add(list);
    }
    wifi_status();
}
pub fn leave() {
    if !active() {
        return;
    }
    E.set("_networksOpen", false);
    stop_scan();
    let quick = menu(2);
    let wifi = E.g("_nativeWifi");
    if wifi.yes() {
        let list = wifi.g("box");
        call!(quick.g("box"), "remove_child", list);
        call!(list, "remove_style_class_name", "island-networks");
        list.set("opacity", E.g("_wifiOpacity"));
        E.g("_wifiParent").add(list);
        call!(wifi, "_setParent", E.g("_wifiMenuParent"));
        E.set("_wifiMenuParent", NIL);
        E.set("_nativeWifi", NIL);
        E.set("_wifiParent", NIL);
    }
    E.g("_wifiMessage").run("hide");
    quick.g("_grid").set("visible", E.g("_gridVisible"));
    E.g("_batteryDetails")
        .set("visible", E.g("_percentage") != NIL);
}
pub fn present(networks: bool) {
    let quick = menu(2);
    let changed = networks != active();
    if networks {
        enter();
    } else {
        leave();
    }
    if !quick.g("isOpen").yes() {
        quick.run("open");
        if !quick.g("isOpen").yes() {
            leave();
        }
    } else if changed {
        popup::refresh_controls();
    }
}
