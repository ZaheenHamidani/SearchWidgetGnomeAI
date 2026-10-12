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
            const e = Main.extensionManager.lookup('island-panel@zaheen.local')?.stateObj;
            check(e?._group != null, 'Extension loads in GNOME 50');
            report.panelBackground = Main.panel.get_theme_node().get_background_color().to_string();
            check(report.panelBackground === '#00000000', 'Panel is fully transparent');
            check(/\d+:\d\d (AM|PM)/.test(e._time.text), 'Clock shows time and AM/PM only');
            check(e._group.get_children().length === 3, 'Three islands in one centered group');
            report.bezel = {x: e._group.get_transformed_position()[0],
                y: e._group.get_transformed_position()[1], width: e._group.width,
                height: e._group.height,
                background: e._group.get_theme_node().get_background_color().to_string()};
            check(report.bezel.y === 0 && report.bezel.height === 34 &&
                report.bezel.background === '#050505ff', 'Shared black bezel raised 6px above the panel lower edge');
            check(!Main.panel._leftBox.visible && !e._hiddenSearch.container.visible, 'Left edge and original search container have no visible remnants');
            check([...e._mutedIndicators].every(a => !a.visible), 'Ordinary status icons hidden from right edge');
            report.geometry = [e._search, e._date, e._quick].map(a => ({
                x: a.get_transformed_position()[0], y: a.get_transformed_position()[1],
                width: a.width, height: a.height}));
            check(Math.abs(report.geometry[1].x + report.geometry[1].width / 2 - 640) < 3,
                'Clock centered on the display');
            check(report.geometry.every(a => a.height === 24) && report.geometry[0].width === report.geometry[2].width, 'Search and battery hit areas match with 24px heights');
            check(report.geometry.every(a => Math.abs(a.y + a.height / 2 - 17) < 1), 'Buttons move up with the bezel');
            await this.shot('desktop');
            e._percentage = 100; e._gauge.queue_repaint();
            await wait(100);
            check(e._gauge.width === 30 && e._gauge.height === 20, 'Battery gauge fits its 30px canvas');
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
                await this.shot('battery-charging');
                check(boltRight < e._gauge.get_transformed_position()[0],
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
                e._proxy.TimeToFull = 0;
                e._proxy.State = UPower.DeviceState.CHARGING; e._updateBattery();
                check(!e._batteryDetails.text.includes('About'), 'Unavailable battery estimate is omitted');
                e._proxy.IsPresent = false;
                e._proxy.State = UPower.DeviceState.CHARGING; e._updateBattery();
                check(!e._chargingBolt.visible && !e._batteryDetails.visible, 'Missing battery hides lightning and details');
            } finally {
                e._proxy = realProxy; e._updateBattery();
            }
            const pointer = global.stage.get_context().get_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), 640, 20);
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
                check(Math.abs(y - 34) < 1 && Math.abs(by) < 1,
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

            pointer.notify_absolute_motion(GLib.get_monotonic_time(), 640, 17);
            await wait(600); merged(e._date.menu);
            check(!e._date.menu.actor.contains(e._date._messageList), 'Calendar popup contains no media or notifications');
            check(e._date._calendar.visible, 'Native calendar remains visible');
            check(e._date._displaysSection.visible && e._date._displaysSection.contains(e._date._eventsItem),
                'Native selected-day events remain below calendar');
            check(!e._date._clocksItem.visible && !e._date._weatherItem.visible,
                'Calendar omits world clocks and weather');
            await this.shot('calendar'); e._date.menu.close();
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), report.geometry[2].x + 12, 17);
            await wait(600); merged(e._quick.menu);
            check(e._quick.menu.actor.contains(e._date._messageList), 'Native media and notifications belong to controls popup');
            await this.shot('controls'); e._quick.menu.close();
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), 400, 250);
            await wait(400);
            check(!e._expansion.visible && !e._group.has_style_class_name('island-expanded'),
                'Closing popup restores the compact bezel');
            const w = Extension.lookupByUUID('desktop-app-search@local');
            if (w?._alive) {
                w._togglePopup(); await wait(100);
                check(w._box.opacity === 0 && e._readyPopup?.box !== w._box,
                    'Search contents stay hidden during background expansion');
                await wait(350);
                check(w._popupOpen, 'Keyboard-opened search remains open with pointer elsewhere');
                check(w._box.opacity === 255 && e._readyPopup?.box === w._box,
                    'Search contents appear after the initial background expansion');
                const opacityChanges = [];
                let clippedFrames = 0;
                const opacitySignal = w._box.connect('notify::opacity', () => opacityChanges.push(w._box.opacity));
                const resizeSignal = e._expansion.connect('notify::allocation', () => {
                    if (e._expansionResizing && e._readyPopup?.box === w._box && w._box.has_clip)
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
                check(e._expandedMenu?.box === w._box && e._expansion.visible,
                    'Search also emerges from the shared bezel');
                check(w._box.y === 34 && Math.abs(e._expansion.width - w._box.width) < 1,
                    'Search popup joins the bezel and preserves centered width');
                check(Math.abs(e._expansion.height - (w._box.y + w._box.height)) < 1,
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
            e.disable(); await wait(250);
            check(Main.panel.statusArea.dateMenu.container.get_parent() === Main.panel._centerBox,
                'Disable restores clock position');
            check(Main.panel.statusArea.quickSettings.container.get_parent() === Main.panel._rightBox,
                'Disable restores system controls position');
            e.enable(); await wait(300);
            check(e._group.get_children().length === 3, 'Disable and re-enable work');
            report.ok = true;
        } catch (error) {
            report.ok = false; report.error = error.message; report.stack = error.stack;
        }
        GLib.file_set_contents(`${GLib.getenv('ISLAND_QA_OUTPUT')}/report.json`, JSON.stringify(report, null, 2));
        global.context.terminate();
    }
}
