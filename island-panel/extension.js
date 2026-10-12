import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';
import St from 'gi://St';
import UPower from 'gi://UPowerGlib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import {PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';

export default class IslandPanel extends Extension {
    enable() {
        this._signals = [];
        this._restore = [];
        this._alive = true;
        try {
            this._setup();
        } catch (error) {
            this.disable();
            throw error;
        }
    }

    _connect(object, signal, callback) {
        this._signals.push([object, object.connect(signal, callback)]);
    }

    _style(actor, cssClass) {
        actor.add_style_class_name(cssClass);
        this._restore.push(() => actor.remove_style_class_name(cssClass));
    }

    _set(actor, property, value) {
        const old = actor[property];
        actor[property] = value;
        this._restore.push(() => { actor[property] = old; });
    }

    _move(actor, parent, index = -1) {
        const oldParent = actor.get_parent();
        const oldIndex = oldParent.get_children().indexOf(actor);
        oldParent.remove_child(actor);
        parent.insert_child_at_index(actor, index);
        this._restore.push(() => {
            actor.get_parent()?.remove_child(actor);
            oldParent.insert_child_at_index(actor, Math.min(oldIndex, oldParent.get_n_children()));
        });
    }

    _island(button, circle = false) {
        this._style(button, 'island-button');
        if (circle) this._style(button, 'island-circle');
        this._set(button, 'y_align', Clutter.ActorAlign.CENTER);
        this._set(button.container, 'y_align', Clutter.ActorAlign.CENTER);
        this._set(button.container, 'y_expand', false);
    }

    _hoverMenu(button, menu = button.menu) {
        let hoverSince = null;
        let openedOnHover = false;
        let outsideSince = null;
        const inside = (actor, x, y) => {
            if (!actor?.mapped || actor.width <= 0 || actor.height <= 0) return false;
            const [ok, localX, localY] = actor.transform_stage_point(x, y);
            return ok && localX >= 0 && localX < actor.width &&
                localY >= 0 && localY < actor.height;
        };
        if (button._clickGesture) {
            const enabled = button._clickGesture.get_enabled();
            button._clickGesture.set_enabled(false);
            this._restore.push(() => button._clickGesture.set_enabled(enabled));
        }
        // Sample actual pointer coordinates: modal grabs can redirect motion
        // events and picked actors, so neither reliably indicates popup hover.
        const source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
            if (!this._alive) return GLib.SOURCE_REMOVE;
            // Reopened popups and asynchronous search results can reuse allocation
            // notifications before their final content size is available.
            if (this._expandedMenu) this._syncExpansion(this._expandedMenu);
            const [x, y] = global.get_pointer();
            const hovered = inside(button, x, y);
            const now = GLib.get_monotonic_time();
            if (!hovered) {
                hoverSince = null;
                openedOnHover = false;
            } else {
                hoverSince ??= now;
                if (!openedOnHover && now - hoverSince >= 150000) {
                    openedOnHover = true;
                    for (const other of [this._date, this._quick]) {
                        if (other !== button) other.menu.close();
                    }
                    menu.open();
                }
            }
            // Test visible content only, excluding grab actors and popup shadows.
            const inSection = menu.isOpen &&
                (inside(menu.box, x, y) || inside(menu._activeMenu?.box, x, y));
            if (!menu.isOpen || hovered || inSection) {
                outsideSince = null;
            } else {
                const now = GLib.get_monotonic_time();
                outsideSince ??= now;
                if (now - outsideSince >= 350000) {
                    outsideSince = null;
                    menu.close();
                }
            }
            return GLib.SOURCE_CONTINUE;
        });
        this._restore.push(() => {
            GLib.Source.remove(source);
            menu.close();
        });
    }

    _active(button, open) {
        if (open) button.add_style_class_name('island-active');
        else button.remove_style_class_name('island-active');
    }

    _content(button, child, width, height) {
        const oldChild = button.get_first_child();
        if (oldChild) button.remove_child(oldChild);
        const bin = new St.Bin({child, width, height});
        button.add_child(bin);
        this._restore.push(() => {
            bin.destroy();
            if (oldChild) button.add_child(oldChild);
        });
    }

    _mergedPopups() {
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        this._expansionShadow = new St.DrawingArea({reactive: false, visible: false});
        this._expansion = new St.Widget({style_class: 'island-expansion',
            reactive: false, visible: false});
        // Manage visibility ourselves; trackFullscreen would automatically show
        // an empty surface and overwrite our compact/closed visibility state.
        Main.layoutManager.addChrome(this._expansionShadow, {trackFullscreen: false});
        Main.layoutManager.addChrome(this._expansion, {trackFullscreen: false});
        Main.layoutManager.uiGroup.set_child_below_sibling(this._expansion,
            Main.layoutManager.panelBox);
        Main.layoutManager.uiGroup.set_child_below_sibling(this._expansionShadow, this._expansion);
        for (const [coordinate, offset] of [
            [Clutter.BindCoordinate.X, -48 * scale],
            [Clutter.BindCoordinate.Y, -40 * scale],
            [Clutter.BindCoordinate.WIDTH, 96 * scale],
            [Clutter.BindCoordinate.HEIGHT, 96 * scale]]) {
            this._expansionShadow.add_constraint(new Clutter.BindConstraint({
                source: this._expansion, coordinate, offset}));
        }
        this._connect(this._expansionShadow, 'repaint', area => this._drawExpansionShadow(area));
        this._connect(this._expansion, 'notify::allocation', () => this._clipExpandedContent());
        this._restore.push(() => {
            this._expansion.remove_all_transitions();
            Main.layoutManager.removeChrome(this._expansionShadow);
            this._expansionShadow.destroy();
            Main.layoutManager.removeChrome(this._expansion);
            this._expansion.destroy();
            this._group.remove_style_class_name('island-expanded');
            this._expandedMenu = null;
        });
        for (const menu of [this._date.menu, this._quick.menu]) {
            const pointer = menu._boxPointer;
            this._style(pointer, 'island-merged-popup');
            const position = pointer.setPosition;
            pointer.setPosition = () => position.call(pointer, this._group, 0.5);
            const open = pointer.open;
            pointer.open = (_animate, onComplete) =>
                open.call(pointer, PopupAnimation.NONE, onComplete);
            this._preserveContentOpacity(menu.box);
            this._restore.push(() => {
                pointer.setPosition = position;
                pointer.open = open;
            });
            this._connect(pointer, 'notify::allocation', () => {
                if (menu.isOpen && this._expandedMenu === menu) this._syncExpansion(menu);
            });
            this._connect(menu.box, 'notify::allocation', () => {
                if (menu.isOpen && this._expandedMenu === menu) this._syncExpansion(menu);
            });
            this._connect(menu, 'open-state-changed', (_menu, isOpen) => {
                this._active(menu === this._date.menu ? this._date : this._quick, isOpen);
                if (isOpen) this._showExpansion(menu);
                else this._hideExpansion(menu);
            });
        }
        this._mergeSearch();
    }

    _showExpansion(menu) {
        menu.box.remove_clip();
        menu.box.remove_all_transitions();
        menu.box.opacity = 0;
        this._readyPopup = null;
        this._expansionResizing = false;
        this._expansion.remove_all_transitions();
        if (!this._expansion.visible) {
            const [x, y] = this._group.get_transformed_position();
            this._expansion.set_position(x, y);
            this._expansion.set_size(this._group.width, this._group.height);
            // Establish the animation's start allocation immediately; an actor
            // that has never been shown otherwise starts easing from (0, 0).
            this._expansion.allocate(new Clutter.ActorBox({x1: x, y1: y,
                x2: x + this._group.width, y2: y + this._group.height}));
        }
        this._expansion.show();
        this._expansionShadow.show();
        this._group.add_style_class_name('island-expanded');
        this._expandedMenu = menu;
        this._expansionTarget = null;
        this._syncExpansion(menu);
    }

    _hideExpansion(menu) {
        if (this._expandedMenu !== menu) return;
        menu.box.remove_all_transitions();
        menu.box.opacity = 0;
        menu.box.remove_clip();
        this._readyPopup = null;
        this._expansionResizing = false;
        this._expandedMenu = null;
        this._expansionTarget = null;
        const [x, y] = this._group.get_transformed_position();
        this._expansion.remove_all_transitions();
        this._expansion.ease({x, y, width: this._group.width,
            height: this._group.height, duration: 220,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            onComplete: () => {
                if (this._expandedMenu) return;
                this._group.remove_style_class_name('island-expanded');
                this._expansion.hide();
                this._expansionShadow.hide();
            }});
    }

    _mergeSearch() {
        if (!this._expansion) return;
        const search = Extension.lookupByUUID('desktop-app-search@local');
        if (!search?._alive || !search._box || this._mergedSearch === search) return;
        this._mergedSearch = search;
        const popup = {box: search._box};
        this._preserveContentOpacity(search._box);
        this._style(search._box, 'island-merged-search');
        const position = search._position;
        search._position = () => {
            position.call(search);
            const [, y] = this._group.get_transformed_position();
            search._box.y = y + this._group.height;
        };
        this._restore.push(() => {
            search._position = position;
            if (search._alive) position.call(search);
        });
        for (const entry of [search._entry, search._replyEntry]) {
            if (!entry?.clutter_text) continue;
            this._connect(entry.clutter_text, 'text-changed', () => {
                if (search._popupOpen && entry.get_text().length > 0 &&
                    this._hoverSearchOwner === search)
                    this._hoverSearchOwner = null;
            });
        }
        this._connect(search._box, 'notify::visible', () => {
            this._active(this._search, search._box.visible);
            if (search._box.visible) {
                this._date.menu.close();
                this._quick.menu.close();
                this._showExpansion(popup);
            } else {
                if (this._hoverSearchOwner === search) this._hoverSearchOwner = null;
                this._hideExpansion(popup);
            }
        });
        this._connect(search._box, 'notify::allocation', () => {
            if (search._box.visible && this._expandedMenu === popup)
                this._syncExpansion(popup);
        });
        if (search._box.visible) this._showExpansion(popup);
    }

    _syncExpansion(menu) {
        const box = menu.box;
        // Clutter reports the previous allocated position until the next frame.
        // Wait for the compact surface to allocate before using it as an ease origin.
        if (!this._expansion.has_allocation()) return;
        if (!box.has_allocation() || box.width <= 0 || box.height <= 0) return;
        const [boxX, boxY] = box.get_transformed_position();
        const [, top] = this._group.get_transformed_position();
        // Child allocations may still be valid while their popup parent has
        // not yet been anchored below the bezel on its first visible frame.
        if (Math.abs(boxY - (top + this._group.height)) > 1) return;
        const target = {x: boxX, y: top, width: box.width,
            height: boxY + box.height - top};
        if (target.height <= this._group.height) return;
        const key = JSON.stringify(target);
        if (key === this._expansionTarget) return;
        const revealed = this._readyPopup === menu;
        if (!revealed) {
            box.remove_all_transitions();
            box.opacity = 0;
        }
        this._expansionResizing = true;
        this._expansionTarget = key;
        this._clipExpandedContent();
        this._expansion.ease({...target, duration: 220,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            onComplete: () => {
                if (!this._alive || this._expandedMenu !== menu || this._expansionTarget !== key) return;
                this._expansionResizing = false;
                box.remove_clip();
                if (revealed) return;
                this._readyPopup = menu;
                box.ease({opacity: 255, duration: 100,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            }});
    }

    _clipExpandedContent() {
        const menu = this._expandedMenu;
        if (!menu || this._readyPopup !== menu || !this._expansionResizing) return;
        const box = menu.box;
        const [x, y] = box.get_transformed_position();
        const [backgroundX, backgroundY] = this._expansion.get_transformed_position();
        const left = Math.max(0, backgroundX - x);
        const top = Math.max(0, backgroundY - y);
        const right = Math.min(box.width, backgroundX + this._expansion.width - x);
        // Keep newly arriving rows inside the rounded lower edge during growth.
        const inset = 24 * St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const bottom = Math.min(box.height, backgroundY + this._expansion.height - y - inset);
        box.set_clip(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
    }

    _preserveContentOpacity(box) {
        const opacity = box.opacity;
        this._restore.push(() => {
            box.remove_all_transitions();
            box.remove_clip();
            box.opacity = opacity;
        });
    }

    _drawExpansionShadow(area) {
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const [width, height] = area.get_surface_size();
        const cr = area.get_context();
        // Paint a feathered shadow on a generous canvas so its faint outer
        // edge cannot be cut into a straight line by a CSS shadow texture.
        const pad = 48 * scale;
        const innerWidth = width - 2 * pad;
        const innerHeight = height - 2 * pad;
        if (innerWidth > 0 && innerHeight > 0) {
            for (let i = 40; i >= 0; i--) {
                const spread = i * scale;
                const x = pad - spread;
                const y = pad - spread;
                const w = innerWidth + spread * 2;
                const h = innerHeight + spread * 2;
                const topRadius = Math.min(spread, w / 2, h / 2);
                const radius = Math.min(24 * scale + spread, w / 2, h / 2);
                cr.newPath();
                cr.moveTo(x + topRadius, y);
                cr.lineTo(x + w - topRadius, y);
                cr.arc(x + w - topRadius, y + topRadius, topRadius, -Math.PI / 2, 0);
                cr.lineTo(x + w, y + h - radius);
                cr.arc(x + w - radius, y + h - radius, radius, 0, Math.PI / 2);
                cr.lineTo(x + radius, y + h);
                cr.arc(x + radius, y + h - radius, radius, Math.PI / 2, Math.PI);
                cr.lineTo(x, y + topRadius);
                cr.arc(x + topRadius, y + topRadius, topRadius, Math.PI, Math.PI * 1.5);
                cr.closePath();
                cr.setSourceRGBA(0, 0, 0, 0.024 * Math.exp(-(i * i) / (2 * 12 * 12)));
                cr.fill();
            }
        }
        cr.$dispose();
    }

    _setup() {
        const panel = Main.panel;
        this._date = panel.statusArea.dateMenu;
        this._quick = panel.statusArea.quickSettings;
        // Inline style overrides the installed WhiteSur theme, including maximized-window states.
        const panelStyle = panel.get_style();
        panel.set_style('background-color: transparent !important; background-image: none; box-shadow: none; border: none; height: 40px !important;');
        this._restore.push(() => panel.set_style(panelStyle));
        this._style(panel, 'island-panel');
        this._set(panel._leftBox, 'visible', false);
        this._style(panel._rightBox, 'island-right');

        this._group = new St.BoxLayout({style_class: 'island-group',
            y_align: Clutter.ActorAlign.CENTER});
        panel._centerBox.add_child(this._group);

        // Reuse the existing desktop-search widget when it is enabled.
        this._search = new PanelMenu.Button(0.5, 'Search apps and files', true);
        this._content(this._search, new St.Icon({icon_name: 'edit-find-symbolic', icon_size: 13}), 32, 24);
        panel.addToStatusArea(this.uuid, this._search, 0, 'center');
        this._search.container.get_parent().remove_child(this._search.container);
        this._group.add_child(this._search.container);
        this._island(this._search, true);
        const search = (toggle = false) => {
            this._date.menu.close();
            this._quick.menu.close();
            const ext = Extension.lookupByUUID('desktop-app-search@local');
            if (ext?._alive && ext._openPopup) {
                if (toggle) ext._togglePopup();
                else ext._openPopup();
            }
            else Main.overview.show();
        };
        this._connect(this._search, 'button-release-event', (_a, event) => {
            if (event.get_button() !== 1) return Clutter.EVENT_PROPAGATE;
            search(); return Clutter.EVENT_STOP;
        });
        this._connect(this._search, 'touch-event', (_a, event) => {
            if (event.type() !== Clutter.EventType.TOUCH_END) return Clutter.EVENT_PROPAGATE;
            search(); return Clutter.EVENT_STOP;
        });
        this._connect(this._search, 'key-press-event', (_a, event) => {
            if (![Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_space].includes(event.get_key_symbol()))
                return Clutter.EVENT_PROPAGATE;
            search(true); return Clutter.EVENT_STOP;
        });
        this._connect(Main.extensionManager, 'extension-state-changed', () => this._syncSearch());
        this._syncSearch();

        this._move(this._date.container, this._group);
        this._move(this._quick.container, this._group);
        this._island(this._date);
        this._island(this._quick);
        this._style(this._quick, 'island-battery-button');

        // Keep the stock WallClock binding intact and add our time-only label beside its hidden box.
        this._time = new St.Label({style_class: 'island-time', y_align: Clutter.ActorAlign.CENTER});
        this._content(this._date, this._time, 82, 24);
        this._connect(this._date._clock, 'notify::clock', () => this._updateClock());
        this._updateClock();

        // Move native media/notifications into controls, keeping calendar and daily events together.
        this._move(this._date._messageList, this._quick.menu.box);
        this._style(this._date._messageList, 'island-messages');
        this._set(this._date._date, 'visible', false);
        this._set(this._date._clocksItem, 'visible', false);
        this._set(this._date._weatherItem, 'visible', false);
        for (const actor of [this._date._clocksItem, this._date._weatherItem]) {
            this._connect(actor, 'notify::visible', () => { if (actor.visible) actor.hide(); });
        }
        this._style(this._date.menu.box, 'island-calendar');
        this._style(this._quick.menu.box, 'island-controls');
        this._connect(this._quick.menu.actor, 'captured-event', (_a, event) =>
            this._date._messageList.maybeCollapseMessageGroupForEvent(event));
        this._connect(this._quick.menu, 'open-state-changed', (_menu, open) => {
            if (open) Extension.lookupByUUID('desktop-app-search@local')?._closePopup?.();
        });
        this._connect(this._date.menu, 'open-state-changed', (_menu, open) => {
            if (open) Extension.lookupByUUID('desktop-app-search@local')?._closePopup?.();
        });

        // Retain screen-sharing / microphone privacy indicators at the right edge.
        this._move(this._quick._indicators, panel._rightBox, 0);
        this._style(this._quick._indicators, 'island-privacy-indicators');
        this._battery = new St.Widget({layout_manager: new Clutter.BinLayout(),
            style_class: 'island-battery', y_align: Clutter.ActorAlign.CENTER});
        this._gauge = new St.DrawingArea({style_class: 'island-gauge island-percent',
            x_expand: true, y_expand: true});
        this._battery.add_child(this._gauge);
        this._chargingBolt = new St.Icon({gicon: new Gio.FileIcon({
            file: Gio.File.new_for_path(`${this.path}/charging-symbolic.svg`)}),
            icon_size: 10, style_class: 'island-charging-bolt',
            x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.CENTER,
            translation_x: -21, visible: false});
        this._battery.add_child(this._chargingBolt);
        this._content(this._quick, this._battery, 32, 24);
        this._set(this._quick, 'accessible_name', 'System controls');
        this._percentage = null;
        this._batteryDetails = new St.Label({style_class: 'island-battery-details',
            visible: false});
        this._quick.menu.box.insert_child_at_index(this._batteryDetails, 0);
        this._restore.push(() => this._batteryDetails.destroy());
        this._restore.push(() => {
            for (const button of [this._search, this._date, this._quick])
                this._active(button, false);
        });
        this._connect(this._gauge, 'repaint', area => this._drawGauge(area));
        // Listen to GNOME's existing UPower proxy, without polling or an additional daemon.
        this._mutedIndicators = new Set();
        this._connect(this._quick._indicators, 'child-added', () => this._attachBattery());
        this._attachBattery();
        this._hoverMenu(this._date);
        this._hoverMenu(this._quick);
        // Resolve the search extension lazily to tolerate enable/disable order.
        // Only hover-opened search sessions follow pointer-exit dismissal;
        // keyboard-opened search remains usable with the pointer elsewhere.
        const searchExtension = () => Extension.lookupByUUID('desktop-app-search@local');
        const island = this;
        this._hoverMenu(this._search, {
            get isOpen() {
                const ext = searchExtension();
                return island._hoverSearchOwner === ext && !!ext?._popupOpen;
            },
            get box() { return searchExtension()?._box; },
            open() {
                const ext = searchExtension();
                if (!ext?._alive || !ext._openPopup) return;
                if (!ext._popupOpen) island._hoverSearchOwner = ext;
                ext._openPopup();
            },
            close() {
                island._hoverSearchOwner?._closePopup?.();
                island._hoverSearchOwner = null;
            },
        });
        this._mergedPopups();
    }

    _syncSearch() {
        this._mergeSearch();
        const indicator = Main.panel.statusArea['desktop-app-search@local'];
        if (indicator && indicator !== this._hiddenSearch) {
            this._hiddenSearch = indicator;
            this._style(indicator, 'island-original-search');
            this._set(indicator.container, 'visible', false);
            this._connect(indicator.container, 'notify::visible', () => {
                if (this._alive && indicator.container.visible) indicator.container.hide();
            });
        }
    }

    _attachBattery() {
        const privacy = new Set([this._quick._remoteAccess, this._quick._camera,
            this._quick._volumeInput, this._quick._location]);
        for (const actor of this._quick._indicators.get_children()) {
            if (!privacy.has(actor) && !this._mutedIndicators.has(actor)) {
                this._mutedIndicators.add(actor);
                this._set(actor, 'visible', false);
                this._connect(actor, 'notify::visible', () => {
                    if (this._alive && actor.visible) actor.hide();
                });
            }
        }
        const proxy = this._quick._system?._systemItem?.powerToggle?._proxy;
        if (proxy && proxy !== this._proxy) {
            this._proxy = proxy;
            this._connect(proxy, 'g-properties-changed', () => this._updateBattery());
            this._updateBattery();
        }
    }

    _updateClock() {
        const now = GLib.DateTime.new_now_local();
        // Explicit AM/PM, independent of the locale's date or 24-hour preferences.
        this._time.text = `${now.get_hour() % 12 || 12}:${String(now.get_minute()).padStart(2, '0')} ${now.get_hour() < 12 ? 'AM' : 'PM'}`;
    }

    _updateBattery() {
        const p = this._proxy;
        this._percentage = p.IsPresent ? Math.max(0, Math.min(100, p.Percentage)) : null;
        const charging = p.IsPresent && p.State === UPower.DeviceState.CHARGING;
        this._chargingBolt.visible = charging;
        this._quick.accessible_name = this._percentage === null ? 'System controls' :
            `Battery ${Math.round(this._percentage)} percent.${charging ? ' Charging.' : ''} System controls`;
        this._batteryDetails.visible = !!p.IsPresent;
        if (p.IsPresent) {
            const states = new Map([
                [UPower.DeviceState.CHARGING, 'Charging'],
                [UPower.DeviceState.DISCHARGING, 'On battery'],
                [UPower.DeviceState.FULLY_CHARGED, 'Fully charged'],
                [UPower.DeviceState.PENDING_CHARGE, 'Charging paused'],
                [UPower.DeviceState.PENDING_DISCHARGE, 'Plugged in'],
            ]);
            const status = states.get(p.State) ?? 'Battery';
            const seconds = charging ? p.TimeToFull :
                p.State === UPower.DeviceState.DISCHARGING ? p.TimeToEmpty : 0;
            let estimate = '';
            if (Number.isFinite(seconds) && seconds > 0) {
                const minutes = Math.max(1, Math.round(seconds / 60));
                const hours = Math.floor(minutes / 60);
                const duration = hours ? `${hours}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`;
                estimate = ` · About ${duration} ${charging ? 'until full' : 'remaining'}`;
            }
            this._batteryDetails.text = `${Math.round(this._percentage)}% · ${status}${estimate}`;
        }
        this._gauge.queue_repaint();
    }

    _drawGauge(area) {
        const [width, height] = area.get_surface_size();
        const cr = area.get_context();
        const level = this._percentage ?? 0;
        const color = level <= 20 ? [0.96, 0.27, 0.30] :
            level <= 40 ? [1, 0.72, 0.24] : [1, 1, 1];
        // Draw in logical coordinates so the outline stays crisp at HiDPI scales.
        cr.save();
        cr.scale(width / 30, height / 20);
        const roundedRect = (x, y, w, h, r) => {
            cr.newSubPath();
            cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
            cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
            cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
            cr.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
            cr.closePath();
        };
        roundedRect(0.75, 2.75, 25.5, 14.5, 3.25);
        cr.setSourceRGBA(0.94, 0.92, 0.88, 0.10);
        cr.fillPreserve();
        cr.setLineWidth(1.1);
        cr.setSourceRGBA(...color, this._percentage === null ? 0.35 : 0.70);
        cr.stroke();
        // The tinted fill gives a quick level cue without competing with the number.
        cr.save();
        roundedRect(2.5, 4.5, 22, 11, 1.5);
        cr.clip();
        cr.rectangle(2.5, 4.5, 22 * level / 100, 11);
        cr.setSourceRGBA(...color, 0.22);
        cr.fill();
        cr.restore();
        roundedRect(27.25, 7, 2, 6, 1);
        cr.setSourceRGBA(...color, 0.55);
        cr.fill();
        cr.restore();
        // Center the number within the battery body, excluding the terminal.
        const node = area.get_theme_node();
        const layout = PangoCairo.create_layout(cr);
        layout.set_font_description(node.get_font());
        layout.set_text(this._percentage === null ? '—' : `${Math.round(level)}`, -1);
        const [ink] = layout.get_extents();
        cr.moveTo(width * 13.5 / 30 - (ink.x + ink.width / 2) / Pango.SCALE,
            height / 2 - (ink.y + ink.height / 2) / Pango.SCALE);
        const foreground = node.get_foreground_color();
        cr.setSourceRGBA(foreground.red / 255, foreground.green / 255,
            foreground.blue / 255, foreground.alpha / 255);
        PangoCairo.show_layout(cr, layout);
        cr.$dispose();
    }

    disable() {
        this._alive = false;
        for (const [object, id] of this._signals ?? []) {
            try { object.disconnect(id); } catch (_) { /* actor may have been removed */ }
        }
        this._signals = [];
        for (const restore of (this._restore ?? []).reverse()) {
            try { restore(); } catch (error) { console.warn(`Island Panel restore: ${error.message}`); }
        }
        this._restore = [];
        this._search?.destroy();
        this._group?.destroy();
        this._time = this._battery = this._search = this._group = null;
        this._chargingBolt = this._expansion = this._expansionShadow = this._mergedSearch = null;
        this._readyPopup = null;
        this._expansionResizing = false;
        this._proxy = this._hiddenSearch = null;
    }
}
