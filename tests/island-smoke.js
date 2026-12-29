import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import UPower from 'gi://UPowerGlib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms,
    () => { resolve(); return GLib.SOURCE_REMOVE; }));
export default class QA extends Extension {
    enable() { this.run(); }
    disable() {}
    async shot(name) {
        // Anonymize native network subtitles for public screenshots only.
        const labels = [];
        const visit = actor => {
            if (actor.has_style_class_name?.('quick-toggle-subtitle') && actor.text) {
                labels.push([actor, actor.text]); actor.text = 'Example network';
            }
            for (const child of actor.get_children?.() ?? []) visit(child);
        };
        visit(Main.panel.statusArea.quickSettings.menu.box);
        await wait(60);
        const file = Gio.File.new_for_path(`${GLib.getenv('ISLAND_QA_OUTPUT')}/${name}.png`);
        const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
        const shot = new Shell.Screenshot();
        await new Promise((resolve, reject) => shot.screenshot(false, stream, (s, r) => {
            try { s.screenshot_finish(r); stream.close(null); resolve(); } catch (e) { reject(e); }
        }));
        for (const [actor, text] of labels) actor.text = text;
    }
    async run() {
        const report = {checks: []};
        const check = (value, message) => {
            if (!value) throw new Error(message);
            report.checks.push(message);
        };
        try {
            await wait(2600); Main.overview.hide(); await wait(500);
            const e = Main.extensionManager.lookup('island-panel@desktop-app-search')?.stateObj;
            check(e?._group != null, 'Extension loads in GNOME 50');
            if (GLib.getenv("ISLAND_THEME") === "1")
                check(Extension.lookupByUUID("user-theme@gnome-shell-extensions.gcampax.github.com") != null, "User Theme extension loaded");
            report.panelBackground = Main.panel.get_theme_node().get_background_color().to_string();
            check(report.panelBackground === '#00000000', 'Panel is fully transparent');
            check(/\d+:\d\d/.test(e._time.text), 'Clock shows 24-hour time only');
            check(e._group.get_children().length === 4, 'Four controls inside the shared island');
            const core = e._group;
            report.bezel = {x: core.get_transformed_position()[0],
                y: core.get_transformed_position()[1], width: core.width,
                height: core.height,
                background: core.get_theme_node().get_background_color().to_string()};
            check(report.bezel.y === 3 && report.bezel.height === 26 && report.bezel.width === 180 &&
                report.bezel.background === '#000000ff', '180 × 26 shared black island with 3px inset');
            check(!Main.panel._leftBox.visible && !e._hiddenSearch.container.visible, 'Left edge and original search container have no visible remnants');
            check([...e._mutedIndicators].every(a => !a.visible), 'Ordinary status icons hidden from right edge');
            report.geometry = [e._search, e._date, e._quick, e._networkButton].map(a => ({
                x: a.get_transformed_position()[0], y: a.get_transformed_position()[1],
                width: a.width, height: a.height}));
            check(Math.abs(core.get_transformed_position()[0] + core.width/2 - 640) < 1, 'Shared island centered on monitor');
            const [lensArea,clockArea,statusArea,networkArea] = report.geometry;
            check(report.geometry.every(a => a.height === 26 && a.y === report.bezel.y &&
                a.x >= report.bezel.x && a.x + a.width <= report.bezel.x + report.bezel.width),
                'All three targets fit inside one black island');
            check(lensArea.x + lensArea.width + 4 === networkArea.x && networkArea.x + networkArea.width + 4 === clockArea.x &&
                  clockArea.x + clockArea.width + 4 === statusArea.x, 'Search, clock and status have equal four-pixel gaps');
            report.clockCenters = {};
            const verifyClock = state => {
                const monitor = Main.layoutManager.primaryMonitor;
                const midpoint = monitor.x + monitor.width / 2;
                const center = a => a.get_transformed_position()[0] + a.get_transformed_size()[0]/2;
                report.clockCenters[state] = [midpoint, center(e._date), center(e._time), e._time.width, e._group.width, e._time.x, e._time.translation_x,e._time.get_parent().width];
                check(center(e._date) === midpoint && center(e._time) === midpoint &&
                    e._group.width === 180 && e._group.height === 26, 'Clock exactly centered at unchanged size during ' + state);
            };
            check(lensArea.width + 4 + networkArea.width === statusArea.width && clockArea.width === 44, 'Controls on either side of clock have identical widths');
            verifyClock('rest');
            check(Main.panel.height === 32, 'Panel reserves exactly 32 logical pixels');
            const lens = e._search.get_first_child().get_first_child();
            check(lens.mapped && lens.get_theme_node().get_foreground_color().alpha === 255, 'Search glyph is visible before hover');
            const plugAtRest = e._connectedPlug.visible;
            const gaugeAtRest = e._gauge.get_transformed_position()[0];
            check(plugAtRest === !!(e._proxy?.IsPresent && !e._powerClient.get_on_battery() && !e._chargingBolt.visible), 'AC indicator follows power at rest');
            await this.shot('desktop');
            e._percentage = 100; e._gauge.queue_repaint();
            await wait(100);
            check(e._gauge.width === 27 && e._gauge.height === 18, 'Battery gauge fits its 27px canvas');
            await this.shot('battery-full');
            e._updateBattery();
            const realProxy = e._proxy;
            try {
                e._proxy = {IsPresent: true, Percentage: 57, State: UPower.DeviceState.CHARGING};
                e._proxy.TimeToFull = 5400;
                e._updateBattery(); await wait(100);
                check(e._batteryDetails.text.includes('About 1h 30m until full'), 'Battery details show charging estimate from UPower');
                check(e._chargingBolt.visible && e._quick.accessible_name.includes('Charging'),
                    'Charging shows lightning and updates accessible description');
                const boltRight = e._chargingBolt.get_transformed_position()[0] + e._chargingBolt.width;
                report.chargingGeometry = {boltX: e._chargingBolt.get_transformed_position()[0],
                    boltWidth: e._chargingBolt.width, gaugeX: e._gauge.get_transformed_position()[0]};
                verifyClock('charging');
                await this.shot('battery-charging');
                check(e._gauge.get_transformed_position()[0] - boltRight >= 7,
                    'Lightning sits to the left of the battery body');
                for (const state of [UPower.DeviceState.DISCHARGING, UPower.DeviceState.FULLY_CHARGED,
                    UPower.DeviceState.PENDING_CHARGE, UPower.DeviceState.UNKNOWN]) {
                    e._proxy.State = state; e._updateBattery();
                    check(!e._chargingBolt.visible, `Lightning hidden for non-charging state ${state}`);
                }
                for (const level of [0, 20, 40, 100]) {
                    e._proxy.Percentage = level;
                    e._updateBattery(); await wait(100);
                    await this.shot(`battery-level-${level}`);
                }
                const powerClient = e._powerClient;
                try {
                    e._powerClient = {get_on_battery: () => true};
                    e._proxy.State = UPower.DeviceState.DISCHARGING;
                    e._proxy.Percentage = 73;
                    e._updateBattery(); await wait(100);
                    verifyClock('battery only');
                    check(!e._chargingBolt.visible && !e._connectedPlug.visible, 'Unplugged battery has no external power indicators');
                    await this.shot('on-battery');
                } finally { e._powerClient = powerClient; }
                e._proxy.TimeToFull = 0;
                e._proxy.State = UPower.DeviceState.CHARGING; e._updateBattery();
                check(!e._batteryDetails.text.includes('About'), 'Unavailable battery estimate is omitted');
                e._proxy.IsPresent = false;
                e._proxy.State = UPower.DeviceState.CHARGING; e._updateBattery();
                await wait(100);
                verifyClock('no power icon');
                await this.shot('no-power-icon');
                check(!e._chargingBolt.visible && !e._batteryDetails.visible, 'Missing battery hides lightning and details');
            } finally {
                e._proxy = realProxy; e._updateBattery();
            }
            const pointer = global.stage.get_context().get_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), report.geometry[1].x + 22, 16);
            await wait(100);
            check(!e._date.menu.isOpen, 'Passing across clock does not open it immediately');
            await wait(150);
            check(e._date.menu.isOpen && e._date.menu.box.opacity === 0 && e._readyPopup !== e._date.menu,
                'Calendar contents stay hidden while the background expands');
            report.openingBackground = {x: e._expansion.x, width: e._expansion.width,
                height: e._expansion.height};
            check(Math.abs(e._expansion.x + e._expansion.width / 2 - 640) < 2,
                'Opening background grows from the bezel center');
            await this.shot('opening-calendar');
            await wait(350);
            check(e._date.menu.isOpen && e._date.translation_y === 0,
                'Pointer hover opens calendar without moving its button');
            check(e._date.get_theme_node().get_background_color().alpha === 0,
                'Calendar hover and open state have no grey highlight');
            const merged = menu => {
                const [x, y] = menu.box.get_transformed_position();
                const [bx, by] = e._expansion.get_transformed_position();
                report.mergedGeometry ??= [];
                report.mergedGeometry.push({x, y, width: menu.box.width, height: menu.box.height,
                    bezelX: bx, bezelY: by, bezelWidth: e._expansion.width, bezelHeight: e._expansion.height,
                    mapped: e._expansion.mapped, opacity: e._expansion.opacity,
                    background: e._expansion.get_theme_node().get_background_color().to_string(),
                    groupBackground: e._group.get_theme_node().get_background_color().to_string()});
                check(e._expansion.visible && e._expandedMenu === menu,
                    'Open popup uses the expanding bezel surface');
                check(e._readyPopup === menu && menu.box.opacity === 255,
                    'Popup contents appear after the background finishes');
                check(e._expansionShadow.visible && e._expansionShadow.mapped &&
                    Math.abs(e._expansionShadow.width - e._expansion.width - 96) < 1 &&
                    Math.abs(e._expansionShadow.height - e._expansion.height - 96) < 1,
                    'Expanded shadow has a generous canvas without clipped edges');
                check(Math.abs(y - 29) < 1 && Math.abs(by - 3) < 1,
                    'Popup joins the bezel without a gap or arrow');
                check(Math.abs(bx - x) < 1 && Math.abs(e._expansion.width - menu.box.width) < 1 &&
                    Math.abs(by + e._expansion.height - (y + menu.box.height)) < 1,
                    'Expanded bezel surrounds native popup content');
                check(Math.abs(x + menu.box.width / 2 - 640) < 2,
                    'Expanded popup stays centered beneath the bezel');
            };
            await wait(200); merged(e._date.menu);
            await this.shot('hover');
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), 400, 250);
            await wait(350);
            check(Math.abs(e._date.translation_y) < 0.1, 'Pointer exit returns island to its resting position');
            pointer.notify_absolute_motion(GLib.get_monotonic_time(),
                report.geometry[2].x + 12, 20);
            await wait(250);
            check(e._quick.menu.isOpen && e._quick.menu.box.opacity === 0,
                'Controls stay hidden while their background expands');
            await wait(350);
            check(e._quick.menu.isOpen, 'Smaller battery retains hover controls');
            check(e._quick.translation_y === 0 &&
                e._quick.get_theme_node().get_background_color().alpha === 0,
                'Battery hover stays stationary and transparent');
            await wait(200); merged(e._quick.menu);
            const gaugeBottom = e._gauge.get_transformed_position()[1] + e._gauge.height;
            check(report.bezel.y + report.bezel.height - gaugeBottom >= 4,
                'Battery body clears the bezel lower edge even during hover');
            check(plugAtRest === e._connectedPlug.visible && gaugeAtRest === e._gauge.get_transformed_position()[0], 'Hover preserves power indicator and gauge position');
            await this.shot('battery-hover');
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), 400, 250);
            await wait(350);
            pointer.notify_absolute_motion(GLib.get_monotonic_time(),
                report.geometry[0].x + 12, 17);
            await wait(350);
            check(e._search.translation_y === 0 &&
                e._search.get_theme_node().get_background_color().alpha === 0,
                'Search hover stays stationary and transparent');
            await wait(550);
            const hoverSearch = Extension.lookupByUUID('desktop-app-search@local');
            report.hoverSearch = {open: hoverSearch._popupOpen, opacity: hoverSearch._box.opacity};
            check(hoverSearch._popupOpen && hoverSearch._box.opacity === 255,
                'Hovering search opens the search bar and finishes expansion');
            const color = lens.get_theme_node().get_foreground_color();
            check(color.red === 255 && color.green === 255 && color.blue === 255 && lens.icon_size === 16,
                'Search stays white and uses a 16px magnifier on hover');
            await this.shot('search-hover');
            const [searchX, searchY] = hoverSearch._box.get_transformed_position();
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), searchX + 60, searchY + 35);
            await wait(350);
            check(hoverSearch._popupOpen, 'Search stays open when pointer enters its content');
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), 400, 250);
            await wait(550);
            check(!hoverSearch._popupOpen, 'Hover-opened search closes after pointer exits');
            check(!e._search.has_style_class_name('island-active'), 'Search highlight clears when closed');
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), report.geometry[0].x + 12, 17);
            await wait(650);
            check(e._search.has_style_class_name('island-active'), 'Search open state has an active highlight');
            hoverSearch._entry.set_text('files'); await wait(300);
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), 1100, 700);
            await wait(650);
            check(hoverSearch._popupOpen, 'Typing keeps hover search open after pointer leaves');
            hoverSearch._entry.set_text(''); await wait(100);
            check(hoverSearch._popupOpen, 'Clearing a typed query does not dismiss search');
            hoverSearch._closePopup(); await wait(300);

            pointer.notify_absolute_motion(GLib.get_monotonic_time(), report.geometry[1].x + 22, 16);
            await wait(850); merged(e._date.menu);
            check(!e._date.menu.actor.contains(e._date._messageList), 'Calendar popup contains no media or notifications');
            check(e._date._calendar.visible, 'Native calendar remains visible');
            check(e._date._displaysSection.visible && e._date._displaysSection.contains(e._date._eventsItem),
                'Native selected-day events remain below calendar');
            check(!e._date._clocksItem.visible && !e._date._weatherItem.visible,
                'Calendar omits world clocks and weather');
            await this.shot('calendar');
            const move = x => pointer.notify_absolute_motion(GLib.get_monotonic_time(), x, 16);
            report.frames = [];
            let collapsed = false, offCenter = false;
            const track = e._expansion.connect('notify::allocation', () => {
                report.frames.push([e._expansion.x,e._expansion.width,e._expansion.height,e._expansion.visible,e._expandedMenu===hoverSearch?"search":e._expandedMenu===e._date.menu?"calendar":e._expandedMenu?"controls":"none"]);
                if (e._expansion.width < 300 || !e._expansion.visible) collapsed = true;
                if (Math.abs(e._expansion.x + e._expansion.width/2 - 640) > 2) offCenter = true;
            });
            move(clockArea.x - 2); await wait(500);
            check(e._date.menu.isOpen, 'Hovering the gap keeps the calendar open');
            move(lensArea.x + 16); await wait(750);
            await this.shot('transfer');
            check(hoverSearch._popupOpen && hoverSearch._box.opacity === 255, 'Calendar switches directly to search');
            move(statusArea.x - 2); await wait(500);
            check(hoverSearch._popupOpen, 'Hovering the gap keeps search open');
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), report.geometry[2].x + 12, 17);
            await wait(850); merged(e._quick.menu);
            e._expansion.disconnect(track);
            verifyClock("section changes");
            check(!collapsed && !offCenter, 'No collapse or sideways jump between calendar, search and controls');
            check([e._search,e._date,e._quick,e._networkButton].every((a,i) => a.get_transformed_position().every((v,j) => v === report.geometry[i][j ? 'y' : 'x'])), 'Header stays fixed across sections');
            check(!e._quick.menu.actor.contains(e._date._messageList), 'Native media and notifications stay outside controls popup');
            await this.shot('controls'); e._quick.menu.close();
            move(networkArea.x + 13); await wait(800);
            const wireless=e._quick._network._wirelessToggle;
            const list = wireless.menu.box;
            const quick=e._quick.menu;
            const checkWifi = () => {
                check(wireless.menu._getTopMenu() === quick, 'Network rows dismiss the island on selection');
                check(quick.isOpen && e._readyPopup === quick && e._networksOpen && list.mapped && list.opacity === 255,
                    'Wi-Fi shows the native network list');
                check(!quick._grid.visible && !e._batteryDetails.visible && quick.box.contains(list), 'Wi-Fi view excludes system controls');
                check(!wireless.checked || !!wireless._scanTimeoutId, 'GNOME refreshes nearby networks when Wi-Fi is enabled');
            };
            checkWifi();
            report.wireless = {visible:wireless.visible,enabled:wireless.checked,scanning:!!wireless._scanTimeoutId,
                width:list.width,height:list.height,rows: list.get_children().length};
            const items = [];
            const mask = a => {
                if (a.has_style_class_name?.('nm-network-item')) items.push(a);
                for(const child of a.get_children?.() ?? []) mask(child);
            };
            mask(list);
            report.wireless.networks = items.filter(a=>a.mapped).length;
            const originals=items.map(item=>item._label.text);
            try {
                items.forEach((item,i)=>{item._label.text='Example network '+(i+1);});
                await this.shot('wifi');
            } finally {
                items.forEach((item,i)=>{item._label.text=originals[i];});
            }
            const [wx,wy]=list.get_transformed_position();
            pointer.notify_absolute_motion(GLib.get_monotonic_time(),wx+60,wy+40);
            await wait(500); checkWifi();
            move(statusArea.x+25); await wait(800);
            check(quick.isOpen && !e._networksOpen && quick._grid.mapped && !wireless._scanTimeoutId &&
                list.get_parent() === wireless.menu.actor && e._readyPopup === quick, 'Battery directly restores controls and stops scanning');
            move(networkArea.x+13); await wait(800); checkWifi();
            verifyClock('network hover');
            e._quick.menu.close();
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), 400, 250);
            await wait(400);
            check(wireless.menu._getTopMenu() === wireless.menu && list.get_parent() === wireless.menu.actor && !wireless._scanTimeoutId && quick._grid.visible, 'Closing Wi-Fi restores the native submenu');
            check(!e._expansion.visible && !e._group.has_style_class_name('island-expanded'),
                'Closing popup restores the compact bezel');
            const w = Extension.lookupByUUID('desktop-app-search@local');
            if (w?._alive) {
                w._togglePopup(); await wait(100);
                check(w._box.opacity === 0 && e._readyPopup?._box !== w._box,
                    'Search contents stay hidden during background expansion');
                await wait(350);
                report.keyboardReveal = {active:e._expandedMenu===w,box:w._box.get_transformed_position(),width:w._box.width,height:w._box.height,group:e._group.get_transformed_position(),allocated:w._box.has_allocation(),background:e._expansion.has_allocation(),visible:e._expansion.visible,opacity:w._box.opacity, ready:e._readyPopup === w, resizing:e._expansionResizing};
                check(w._popupOpen, 'Keyboard-opened search remains open with pointer elsewhere');
                check(w._box.opacity === 255 && e._readyPopup?._box === w._box,
                    'Search contents appear after the initial background expansion');
                for (let n=0; n<3; n++) {
                    w._closePopup(); await wait(340);
                    w._togglePopup(); await wait(500);
                    check(w._popupOpen && w._box.opacity === 255 && e._readyPopup === w &&
                        Math.abs(w._box.x + w._box.width/2 - 640) < 1,
                        'Keyboard search centers and reveals on repeat ' + (n+1));
                }
                const opacityChanges = [];
                let clippedFrames = 0;
                const opacitySignal = w._box.connect('notify::opacity', () => opacityChanges.push(w._box.opacity));
                const resizeSignal = e._expansion.connect('notify::allocation', () => {
                    if (e._expansionResizing && e._readyPopup?._box === w._box && w._box.has_clip)
                        clippedFrames++;
                });
                try {
                    for (const query of ['c', 'ca', 'cal', 'calc', 'calculator']) {
                        w._entry.set_text(query); await wait(120);
                    }
                    await wait(1000);
                } finally {
                    w._box.disconnect(opacitySignal);
                    e._expansion.disconnect(resizeSignal);
                }
                check(opacityChanges.every(opacity => opacity === 255) && w._box.opacity === 255,
                    'Typing and arriving results never hide or fade the search bar');
                report.searchResize = {clippedFrames, hasClip: w._box.has_clip,
                    resizing: e._expansionResizing, width: e._expansion.width,
                    height: e._expansion.height, boxHeight: w._box.height};
                check(clippedFrames > 0 && !w._box.has_clip,
                    'New results stay clipped inside the background until resizing finishes');
                check(w._box.visible && w._matches.length > 0, 'Existing desktop search opens and returns apps');
                check(e._expandedMenu?._box === w._box && e._expansion.visible,
                    'Search also emerges from the shared bezel');
                check(w._box.y === 29 && Math.abs(e._expansion.width - w._box.width) < 1,
                    'Search popup joins the bezel and preserves centered width');
                check(Math.abs(e._expansion.y + e._expansion.height - (w._box.y + w._box.height)) < 1,
                    'Expanded bezel grows around asynchronous search results');
                const [entryX] = w._entry.get_transformed_position();
                check(entryX - w._box.x >= 20 &&
                    w._box.get_theme_node().get_horizontal_padding() === 40,
                    'Search input has 20px of space on both sides');
                await this.shot('search');
                w._entry.set_text('How can I use the desktop island?');
                const stream = w._runStream;
                w._runStream = (_args, _input, event, done) => {
                    const response = '## Stay in your workflow\n\n- **Search:** find an application and press Enter.\n- **Calendar:** hover the clock to check your day.\n- **Controls:** hover the battery for system settings.\n\nKeep this conversation open for follow-up questions.';
                    event({type: 'delta', text: response});
                    event({type: 'done', response, history_used: []}); done(null);
                };
                try { w._send(); } finally { w._runStream = stream; }
                await wait(650);
                w._replyEntry.set_text('Can I keep using my local model?');
                await wait(150);
                check(w._answerBox.visible && w._history.length === 1 && w._replyEntry.get_text().length > 0,
                    'Merged search renders a conversation and retains a follow-up draft');
                await this.shot('conversation'); w._closePopup();
                await wait(400);
                check(!e._expansion.visible, 'Closing search restores compact bezel');
            }
            // A real window verifies the reserved transparent strip.
            const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
            launcher.setenv('WAYLAND_DISPLAY', 'wayland-0', true);
            const process = launcher.spawnv(['/usr/bin/python3',
                `${GLib.getenv('ISLAND_QA_OUTPUT')}/window.py`]);
            await wait(1800); await this.shot('window');
            const window = global.get_window_actors().find(a => a.meta_window.title === 'Island Panel window preview');
            check(window && window.meta_window.get_frame_rect().y >= Main.panel.height,
                'Maximized native window starts below the islands');
            process.force_exit();
            move(networkArea.x + 13); await wait(800); checkWifi();
            e.disable(); await wait(250);
            check(wireless.menu._getTopMenu() === wireless.menu && list.get_parent() === wireless.menu.actor && !wireless._scanTimeoutId &&
                quick._grid.visible && !quick.isOpen, 'Disable during Wi-Fi restores the menu and stops scans');
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), 400,250); await wait(100);
            check(Main.panel.statusArea.dateMenu.container.get_parent() === Main.panel._centerBox,
                'Disable restores clock position');
            check(Main.panel.statusArea.quickSettings.container.get_parent() === Main.panel._rightBox,
                'Disable restores system controls position');
            e.enable(); await wait(300);
            check(e._group.get_children().length === 4, 'Disable and re-enable work');
            e._date.menu.open(); await wait(100);
            e.disable(); await wait(400);
            check(!Main.panel.statusArea.dateMenu.menu.isOpen && !Main.panel.has_style_class_name("island-panel"), "Disable during expansion restores the panel");
            check(Main.panel.statusArea.dateMenu.menu.actor.contains(Main.panel.statusArea.dateMenu._messageList), "Native message list restored");
            e.enable(); await wait(350);
            const last = Extension.lookupByUUID("desktop-app-search@local");
            last._openPopup(); await wait(600);
            check(last._popupOpen && last._box.opacity === 255, "Search remains usable after re-enable");
            if (GLib.getenv('ISLAND_ABRUPT_EXIT') !== '1') {
                e.disable(); await wait(200);
                check(last._popupOpen && last._box.opacity === 255, 'Unloading during keyboard search preserves native search');
                last._closePopup(); await wait(300);
            }
            report.ok = true;
        } catch (error) {
            report.ok = false; report.error = error.message; report.stack = error.stack;
        }
        GLib.file_set_contents(`${GLib.getenv('ISLAND_QA_OUTPUT')}/report.json`, JSON.stringify(report, null, 2));
        global.context.terminate();
    }
}
