import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Pango from 'gi://Pango';
import * as AppDisplay from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as RemoteSearch from 'resource:///org/gnome/shell/ui/remoteSearch.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import * as ParentalControls from 'resource:///org/gnome/shell/misc/parentalControlsManager.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as GrabHelper from 'resource:///org/gnome/shell/ui/grabHelper.js';
import {parseMarkdown, inlineMarkup, escapeMarkup, mathMarkup} from './markdown.js';
import {imageRequest} from './image-request.js';

export default class DesktopAppSearch extends Extension {
    enable() {
        this._alive = true;
        this._aiEpoch = {};
        this._generation = 0;
        this._signals = [];
        this._matches = [];
        this._resultButtons = [];
        this._selectedIndex = -1;
        this._busy = false;
        this._history = [];
        this._turns = [];
        this._activeTurn = null;
        this._followTail = true;
        this._processes = new Set();
        this._backend = GLib.build_filenamev([this.path, 'backend', 'bridge.py']);
        this._loadConfiguration();
        this._box = new St.BoxLayout({vertical: true, reactive: true,
            style_class: 'desktop-app-search'});
        this._entry = new St.Entry({hint_text: 'Search apps, files, calculate…', can_focus: true,
            x_expand: true, style_class: 'desktop-app-search-entry',
            accessible_name: 'Search your desktop'});
        this._entry.set_primary_icon(new St.Icon({icon_name: 'edit-find-symbolic', icon_size: 18}));
        const inputRow = new St.BoxLayout({style_class: 'desktop-search-input-row'});
        inputRow.add_child(this._entry);
        this._clearButton = new St.Button({style_class: 'desktop-search-clear', can_focus: true,
            y_align: Clutter.ActorAlign.CENTER, accessible_name: 'Clear search'});
        this._clearButton.set_child(new St.Icon({icon_name: 'edit-clear-symbolic', icon_size: 16}));
        this._clearButton.connect('clicked', () => {
            this._entry.set_text('');
            this._entry.grab_key_focus();
        });
        inputRow.add_child(this._clearButton);
        this._clearButton.hide();
        this._mic = new St.Button({style_class: 'desktop-search-mic', can_focus: true,
            y_align: Clutter.ActorAlign.CENTER, accessible_name: 'Dictate a query'});
        this._micIcon = new St.Icon({icon_name: 'audio-input-microphone-symbolic', icon_size: 18});
        this._mic.set_child(this._micIcon);
        this._mic.connect('clicked', () => this._record());
        inputRow.add_child(this._mic);
        this._mic.visible = this._voice.enabled;
        this._askButton = new St.Button({label: 'Local AI', style_class: 'desktop-search-ask',
            y_align: Clutter.ActorAlign.CENTER,
            can_focus: true, accessible_name: 'Ask Local AI · Control plus Enter'});
        this._askButton.connect('clicked', () => this._send());
        inputRow.add_child(this._askButton);
        this._conversationButton = new St.Button({style_class: 'desktop-search-new',
            y_align: Clutter.ActorAlign.CENTER, can_focus: true, accessible_name: 'Resume conversation'});
        this._conversationButton.set_child(new St.Icon({icon_name: 'mail-reply-all-symbolic', icon_size: 16}));
        this._conversationButton.connect('clicked', () => this._openConversation());
        inputRow.add_child(this._conversationButton);
        this._conversationButton.hide();
        this._box.add_child(inputRow);
        this._resultsHeader = new St.BoxLayout({style_class: 'desktop-search-results-header'});
        this._resultsHeader.add_child(new St.Label({text: 'RESULTS', x_expand: true,
            style_class: 'desktop-search-eyebrow'}));
        this._resultCount = new St.Label({style_class: 'desktop-search-count'});
        this._resultsHeader.add_child(this._resultCount);
        this._box.add_child(this._resultsHeader);
        this._resultsHeader.hide();
        this._results = new St.BoxLayout({vertical: true, style_class: 'desktop-app-search-results'});
        this._scroll = new St.ScrollView({overlay_scrollbars: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC});
        this._scroll.add_child(this._results);
        this._results.connect('notify::height', () => this._position());
        this._box.add_child(this._scroll);
        this._scroll.hide();
        this._status = new St.Label({style_class: 'desktop-search-ai-status'});
        this._box.add_child(this._status);
        this._status.hide();
        this._answerBox = new St.BoxLayout({vertical: true, style_class: 'lai-answer-box'});
        const answerHeader = new St.BoxLayout({style_class: 'lai-answer-header'});
        answerHeader.add_child(new St.Label({text: 'LOCAL AI · CONVERSATION', style_class: 'desktop-search-eyebrow'}));
        this._answerBox.add_child(answerHeader);
        this._answerScroll = new St.ScrollView({style_class: 'lai-scroll',
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC});
        this._answerContent = new St.BoxLayout({vertical: true, style_class: 'lai-conversation', x_expand: true});
        this._answerScroll.add_child(this._answerContent);
        this._answerContent.connect('notify::height', () => this._position());
        const conversationScroll = this._answerScroll.vadjustment;
        conversationScroll.connect('notify::value', () => {
            if (!this._adjustingScroll) this._followTail = this._atConversationEnd();
        });
        conversationScroll.connect('changed', () => {
            if (this._followTail) this._scrollConversationToEnd();
        });
        this._answerBox.add_child(this._answerScroll);
        this._imageProgressBox = new St.BoxLayout({vertical: true, style_class: 'lai-image-progress', x_expand: true});
        this._imageProgressLabel = this._markdownLabel('Preparing image…', 'lai-image-progress-label');
        this._imageProgressTrack = new St.DrawingArea({style_class: 'lai-image-progress-track', x_expand: true});
        this._imageProgressTrack.connect('repaint', area => {
            const [width, height] = area.get_surface_size();
            const cr = area.get_context();
            cr.setSourceRGBA(.733, .655, .945, 1);
            cr.rectangle(0, 0, width * (this._imageProgressFraction ?? 0), height);
            cr.fill();
            cr.$dispose();
        });
        this._imageProgressBox.add_child(this._imageProgressLabel);
        this._imageProgressBox.add_child(this._imageProgressTrack);
        this._answerBox.add_child(this._imageProgressBox);
        this._imageProgressBox.hide();
        const footer = new St.BoxLayout({style_class: 'lai-footer'});
        this._copyButton = new St.Button({label: 'Copy latest reply', style_class: 'lai-text-button', can_focus: true});
        this._copyButton.connect('clicked', () => {
            if (!this._responseText) return;
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, this._responseText);
            this._copyButton.label = '✓ Copied';
            if (this._copyTimer) GLib.source_remove(this._copyTimer);
            this._copyTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1800, () => {
                this._copyTimer = null;
                this._copyButton.label = 'Copy latest reply';
                return GLib.SOURCE_REMOVE;
            });
        });
        this._clearChatButton = new St.Button({label: 'New conversation', style_class: 'lai-text-button', can_focus: true});
        this._clearChatButton.connect('clicked', () => this._newChat());
        footer.add_child(this._copyButton);
        footer.add_child(this._clearChatButton);
        this._answerBox.add_child(footer);
        const replyRow = new St.BoxLayout({style_class: 'lai-reply-row'});
        this._replyEntry = new St.Entry({hint_text: 'Reply to Local AI…', can_focus: true,
            x_expand: true, style_class: 'lai-reply-entry', accessible_name: 'Reply to this conversation'});
        this._replyEntry.clutter_text.connect('text-changed', () => this._syncUI());
        this._replyEntry.clutter_text.connect('activate', () => this._send(this._replyEntry));
        this._replySendButton = new St.Button({label: 'Send', style_class: 'desktop-search-ask lai-reply-send',
            can_focus: true, y_align: Clutter.ActorAlign.CENTER, accessible_name: 'Send reply'});
        this._replySendButton.connect('clicked', () => this._send(this._replyEntry));
        replyRow.add_child(this._replyEntry);
        replyRow.add_child(this._replySendButton);
        this._answerBox.add_child(replyRow);
        this._box.add_child(this._answerBox);
        this._answerBox.hide();
        this._hints = new St.BoxLayout({style_class: 'desktop-search-hints'});
        this._navigationHint = new St.Label({text: 'Apps · Files · Calculations', x_expand: true});
        this._hints.add_child(this._navigationHint);
        this._hints.add_child(new St.Label({text: 'Ctrl ↵  AI    Esc  Close'}));
        this._box.add_child(this._hints);
        this._hints.hide();
        this._responseText = '';
        this._searchSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.search-providers'});
        this._appProvider = new AppDisplay.AppSearchProvider();
        this._parentalControls = ParentalControls.getDefault();
        this._signals.push([this._searchSettings, this._searchSettings.connect('changed', () => this._loadProviders())]);
        this._signals.push([Shell.AppSystem.get_default(), Shell.AppSystem.get_default().connect('installed-changed', () => this._loadProviders())]);
        this._signals.push([this._parentalControls, this._parentalControls.connect('app-filter-changed', () => this._loadProviders())]);
        this._loadProviders();
        this._results.hide();
        this._entry.clutter_text.connect('text-changed', () => this._search());
        this._entry.clutter_text.connect('activate', () => {
            if (this._matches.length && this._scroll.visible)
                this._activate(this._matches[Math.max(0, this._selectedIndex)]);
        });
        // Capture Ctrl+Enter before Clutter.Text emits activate for the first result.
        this._box.connect('captured-event', (_actor, event) => this._onKeyPress(event));
        this._signals.push([global.stage, global.stage.connect('notify::key-focus', () => this._syncUI())]);
        this._popupOpen = false;
        this._box.hide();
        Main.layoutManager.addChrome(this._box, {affectsStruts: false});
        this._grabHelper = new GrabHelper.GrabHelper(this._box,
            {actionMode: Shell.ActionMode.POPUP});
        this._indicator = new PanelMenu.Button(0.5, 'Desktop App Search', true);
        this._indicator.add_child(new St.Icon({icon_name: 'edit-find-symbolic',
            style_class: 'system-status-icon'}));
        this._indicator.connect('button-release-event', (_actor, event) => {
            if (event.get_button() !== 1) return Clutter.EVENT_PROPAGATE;
            this._togglePopup();
            return Clutter.EVENT_STOP;
        });
        this._indicator.connect('touch-event', (_actor, event) => {
            if (event.type() !== Clutter.EventType.TOUCH_END) return Clutter.EVENT_PROPAGATE;
            this._togglePopup();
            return Clutter.EVENT_STOP;
        });
        this._indicator.connect('key-press-event', (_actor, event) => {
            if (![Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_space].includes(event.get_key_symbol()))
                return Clutter.EVENT_PROPAGATE;
            this._togglePopup();
            return Clutter.EVENT_STOP;
        });
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'right');
        for (const [obj, signal, fn] of [
            [Main.layoutManager, 'monitors-changed', () => this._position()],
            [St.ThemeContext.get_for_stage(global.stage), 'notify::scale-factor', () => this._position()],
            [Main.overview, 'showing', () => this._closePopup()],
            [Main.sessionMode, 'updated', () => this._visibility()],
            [global.workspace_manager, 'active-workspace-changed', () => this._closePopup()],
        ]) this._signals.push([obj, obj.connect(signal, fn)]);
        this._syncUI();
    }

    _loadConfiguration() {
        const read = path => {
            const [, bytes] = Gio.File.new_for_path(path).load_contents(null);
            return JSON.parse(new TextDecoder().decode(bytes));
        };
        const defaults = read(GLib.build_filenamev([this.path, 'backend', 'config.json']));
        const path = GLib.getenv('DESKTOP_APP_SEARCH_CONFIG') ??
            GLib.build_filenamev([GLib.get_user_config_dir(), 'desktop-app-search', 'config.json']);
        let config = {};
        try {
            if (Gio.File.new_for_path(path).query_exists(null)) config = read(path);
        } catch (error) {
            console.error(`Desktop App Search configuration: ${error.message}`);
        }
        this._widget = {...defaults.widget};
        const limits = {width: [360, 1400], top_offset: [0, 300],
            results_height: [100, 1000], conversation_height: [100, 1000]};
        for (const [key, [min, max]] of Object.entries(limits)) {
            const value = config?.widget?.[key];
            if (Number.isInteger(value) && value >= min && value <= max) this._widget[key] = value;
        }
        this._voice = {...defaults.voice, ...(config?.voice ?? {})};
        this._voice.enabled = this._voice.enabled === true;
        if (typeof this._voice.input_source !== 'string') this._voice.input_source = 'default';
        if (!Number.isInteger(this._voice.max_seconds) || this._voice.max_seconds < 1 || this._voice.max_seconds > 600)
            this._voice.max_seconds = 60;
        const venv = GLib.build_filenamev([GLib.get_user_data_dir(), 'desktop-app-search', 'voice-venv', 'bin', 'python']);
        this._voicePython = GLib.file_test(venv, GLib.FileTest.IS_EXECUTABLE) ? venv : 'python3';
    }

    _position() {
        if (!this._alive || !Main.layoutManager.primaryMonitor || !this._box?.get_stage()) return;
        const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        this._box.set_width(Math.min(this._widget.width * scale, area.width - 28 * scale));
        this._box.set_height(-1);
        this._box.set_position(Main.layoutManager.primaryMonitor.x +
            (Main.layoutManager.primaryMonitor.width - this._box.width) / 2,
            Math.max(area.y, Main.layoutManager.primaryMonitor.y + this._widget.top_offset * scale));
        const contentWidth = Math.max(1, this._box.width -
            this._box.get_theme_node().get_horizontal_padding() - 12 * scale);
        if (this._scroll.visible) {
            const [, resultHeight] = this._results.get_preferred_height(contentWidth);
            this._scroll.set_height(Math.min(resultHeight, this._widget.results_height * scale,
                Math.max(48 * scale, area.y + area.height - this._box.y - 160 * scale)));
        }
        if (this._answerBox.visible) {
            const [, contentHeight] = this._answerContent.get_preferred_height(contentWidth);
            const [, boxHeight] = this._box.get_preferred_height(this._box.width);
            const [, viewportHeight] = this._answerScroll.get_preferred_height(contentWidth);
            const otherHeight = Math.max(0, boxHeight - viewportHeight);
            const available = Math.max(32 * scale, area.y + area.height - this._box.y - 24 * scale - otherHeight);
            this._answerScroll.set_height(Math.ceil(Math.min(Math.max(32 * scale, contentHeight),
                this._widget.conversation_height * scale, available)));
        }
        // Chrome actors use a fixed layout. Recompute the panel height after children change.
        const [, naturalHeight] = this._box.get_preferred_height(this._box.width);
        this._box.set_height(Math.ceil(naturalHeight));
        this._visibility();
    }

    _syncUI() {
        if (!this._alive || !this._box) return;
        const focus = global.stage.get_key_focus();
        const focused = !!focus && this._box.contains(focus);
        const query = !!this._entry.get_text().trim();
        this._clearButton.visible = query && !this._busy && !this._recorder;
        this._askButton.reactive = query && !this._busy && !this._recorder;
        this._askButton.can_focus = this._askButton.reactive;
        this._askButton.label = this._busy ? 'Working…' : 'Local AI';
        this._mic.can_focus = this._mic.reactive;
        this._conversationButton.visible = this._turns.length > 0;
        this._replySendButton.reactive = !!this._replyEntry.get_text().trim() && !this._busy && !this._recorder;
        this._replySendButton.can_focus = this._replySendButton.reactive;
        this._replySendButton.label = this._busy ? 'Working…' : 'Send';
        this._clearChatButton.reactive = !this._busy && !this._recorder;
        this._clearChatButton.can_focus = this._clearChatButton.reactive;
        this._resultsHeader.visible = this._scroll.visible;
        this._hints.visible = !this._busy && !this._recorder && (focused || this._scroll.visible);
        this._navigationHint.text = this._scroll.visible ? '↑ ↓  Navigate    ↵  Open' :
            this._answerBox.visible ? '↵  Send reply below' : 'Apps · Files · Calculations';
        this._box[focused ? 'add_style_pseudo_class' : 'remove_style_pseudo_class']('focus-within');
        const expanded = this._scroll.visible || this._answerBox.visible || this._status.visible || this._hints.visible;
        this._box[expanded ? 'add_style_class_name' : 'remove_style_class_name']('is-expanded');
        this._position();
    }

    _onKeyPress(event) {
        if (event.type() !== Clutter.EventType.KEY_PRESS) return Clutter.EVENT_PROPAGATE;
        const key = event.get_key_symbol();
        const ctrl = event.get_state() & Clutter.ModifierType.CONTROL_MASK;
        if (key === Clutter.KEY_Escape) {
            this._closePopup();
            return Clutter.EVENT_STOP;
        }
        if (ctrl && (key === Clutter.KEY_Return || key === Clutter.KEY_KP_Enter)) {
            const focus = global.stage.get_key_focus();
            this._send(focus && this._answerBox.contains(focus) ? this._replyEntry : this._entry);
            return Clutter.EVENT_STOP;
        }
        const focus = global.stage.get_key_focus();
        const inResults = focus && this._results.contains(focus);
        const inEntry = focus === this._entry.clutter_text || focus === this._entry;
        if (this._scroll.visible && this._matches.length && (inEntry || inResults)) {
            if (key === Clutter.KEY_Down || key === Clutter.KEY_Up) {
                this._selectResult(Math.max(0, Math.min(this._matches.length - 1,
                    this._selectedIndex + (key === Clutter.KEY_Down ? 1 : -1))));
                this._entry.grab_key_focus();
                return Clutter.EVENT_STOP;
            }
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _selectResult(index, scroll = true) {
        this._resultButtons[this._selectedIndex]?.remove_style_pseudo_class('selected');
        this._selectedIndex = index;
        const button = this._resultButtons[index];
        if (!button) return;
        button.add_style_pseudo_class('selected');
        if (scroll) {
            let top = button.y;
            for (let actor = button.get_parent(); actor && actor !== this._results; actor = actor.get_parent())
                top += actor.y;
            const adjustment = this._scroll.vadjustment;
            if (top < adjustment.value) adjustment.value = top;
            else if (top + button.height > adjustment.value + adjustment.page_size)
                adjustment.value = top + button.height - adjustment.page_size;
        }
    }

    _loadProviders() {
        this._providers = [this._appProvider, ...RemoteSearch.loadRemoteSearchProviders(this._searchSettings)
            .filter(provider => this._parentalControls.shouldShowApp(provider.appInfo))];
        this._search();
    }

    _search() {
        if (this._suppressSearch) return;
        const generation = ++this._generation;
        if (this._searchTimer) GLib.source_remove(this._searchTimer);
        this._searchTimer = null;
        this._cancellable?.cancel();
        this._matches = [];
        this._resultButtons = [];
        this._selectedIndex = -1;
        this._results.destroy_all_children();
        this._terms = this._entry.get_text().trim().split(/\s+/).filter(Boolean);
        if (!this._busy) {
            if (this._terms.length) this._answerBox.hide();
            if (!this._answerBox.visible) this._status.hide();
        }
        this._scroll.visible = this._results.visible = this._terms.length > 0 && !this._busy;
        this._resultCount.text = 'Searching…';
        if (!this._terms.length || this._busy) {
            this._syncUI();
            return;
        }
        this._results.add_child(new St.Label({text: 'Searching your desktop…', style_class: 'desktop-search-empty'}));
        const adjustment = this._scroll.vadjustment;
        if (adjustment) adjustment.value = 0;
        this._syncUI();
        this._searchTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            this._searchTimer = null;
            this._runSearch(generation);
            return GLib.SOURCE_REMOVE;
        });
    }

    async _runSearch(generation) {
        const terms = [...this._terms];
        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;
        const groups = this._providers.map(provider => ({provider, metas: []}));
        if (!groups.length) {
            this._render(groups, terms, 0);
            return;
        }
        let pending = groups.length;
        await Promise.all(groups.map(async group => {
            try {
                const ids = await group.provider.getInitialResultSet(terms, cancellable);
                if (!this._alive || generation !== this._generation) return;
                const selected = group.provider.filterResults(ids, 6);
                if (selected.length)
                    group.metas = await group.provider.getResultMetas(selected, cancellable);
            } catch (error) {
                if (!cancellable.is_cancelled()) console.error(`Desktop search: ${error.message}`);
            } finally {
                pending--;
                if (this._alive && generation === this._generation)
                    this._render(groups, terms, pending);
            }
        }));
    }

    _render(groups, terms, pending) {
        const previous = this._matches[this._selectedIndex];
        const focus = global.stage.get_key_focus();
        const hadResultFocus = focus && this._results.contains(focus);
        // Providers finish independently; keep focus and selection stable as groups arrive.
        if (hadResultFocus) this._entry.grab_key_focus();
        this._results.destroy_all_children();
        this._matches = [];
        this._resultButtons = [];
        this._selectedIndex = -1;
        for (const {provider, metas} of groups) {
            if (!metas.length) continue;
            const section = new St.BoxLayout({vertical: true, style_class: 'desktop-search-section'});
            const heading = new St.Button({label: provider.appInfo?.get_name() ?? 'Apps & actions',
                can_focus: !!provider.canLaunchSearch, reactive: !!provider.canLaunchSearch,
                x_align: Clutter.ActorAlign.START, style_class: 'desktop-search-heading'});
            if (provider.canLaunchSearch) heading.connect('clicked', () => {
                provider.launchSearch(terms);
                this._entry.set_text('');
                this._closePopup();
            });
            section.add_child(heading);
            for (const meta of metas) {
                const match = {provider, meta, terms};
                this._matches.push(match);
                const button = new St.Button({can_focus: true, x_expand: true,
                    style_class: 'desktop-app-search-result', accessible_name: meta.name});
                this._resultButtons.push(button);
                const index = this._matches.length - 1;
                // St.Button uses a bin layout: align the entire icon/text row, not only its text.
                const row = new St.BoxLayout({x_expand: true,
                    x_align: Clutter.ActorAlign.FILL, style_class: 'desktop-search-result-row'});
                const icon = meta.createIcon?.(30) ?? new St.Icon({icon_name: 'system-search-symbolic', icon_size: 30});
                icon.y_align = Clutter.ActorAlign.CENTER;
                row.add_child(icon);
                const labels = new St.BoxLayout({vertical: true, x_expand: true,
                    y_align: Clutter.ActorAlign.CENTER, style_class: 'desktop-search-result-labels'});
                const title = new St.Label({text: meta.name ?? '', x_expand: true,
                    style_class: 'desktop-search-result-title'});
                title.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
                labels.add_child(title);
                if (meta.description) {
                    const description = new St.Label({text: meta.description.replace(/\s+/g, ' '),
                        x_expand: true, style_class: 'desktop-search-description'});
                    description.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
                    labels.add_child(description);
                }
                row.add_child(labels);
                row.add_child(new St.Label({text: '↵', y_align: Clutter.ActorAlign.CENTER,
                    style_class: 'desktop-search-result-arrow'}));
                button.set_child(row);
                button.connect('clicked', () => this._activate(match));
                button.connect('key-focus-in', () => this._selectResult(index));
                section.add_child(button);
            }
            this._results.add_child(section);
        }
        if (!this._matches.length) {
            const empty = new St.BoxLayout({vertical: true, style_class: 'desktop-search-empty'});
            empty.add_child(new St.Label({text: pending ? 'Searching your desktop…' : 'No results found',
                style_class: 'desktop-search-empty-title'}));
            if (!pending) {
                empty.add_child(new St.Label({text: 'Try another name, or ask your local AI.',
                    style_class: 'desktop-search-description'}));
                const ask = new St.Button({label: 'Ask Local AI  →', can_focus: true,
                    x_align: Clutter.ActorAlign.START, style_class: 'desktop-search-empty-action'});
                ask.connect('clicked', () => this._send());
                empty.add_child(ask);
            }
            this._results.add_child(empty);
        }
        const restored = previous ? this._matches.findIndex(match =>
            match.provider === previous.provider && match.meta.id === previous.meta.id) : -1;
        if (this._matches.length) this._selectResult(Math.max(0, restored), false);
        this._resultCount.text = pending ? 'Searching…' :
            `${this._matches.length} ${this._matches.length === 1 ? 'result' : 'results'}`;
        this._syncUI();
    }

    _activate({provider, meta, terms}) {
        if (provider.isRemoteProvider) {
            provider.activateResult(meta.id, terms);
            if (meta.clipboardText)
                St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, meta.clipboardText);
        } else if (meta.id.endsWith('.desktop')) {
            Shell.AppSystem.get_default().lookup_app(meta.id)?.activate();
        } else {
            SystemActions.getDefault().activateAction(meta.id);
        }
        this._entry.set_text('');
        this._closePopup();
    }

    _togglePopup() {
        if (this._popupOpen) this._closePopup();
        else this._openPopup();
    }

    _openPopup() {
        if (!this._alive || this._popupOpen || Main.sessionMode.isLocked || Main.overview.visible) return;
        this._popupOpen = true;
        this._box.show();
        Main.uiGroup.set_child_above_sibling(this._box, null);
        this._position();
        const entry = this._answerBox.visible ? this._replyEntry : this._entry;
        const grabbed = this._grabHelper.grab({actor: this._box, focus: entry.clutter_text,
            onUngrab: () => this._hidePopup()});
        if (!grabbed) this._hidePopup();
        else this._indicator.add_style_pseudo_class('active');
    }

    _hidePopup() {
        this._popupOpen = false;
        this._box.hide();
        this._indicator?.remove_style_pseudo_class('active');
        // Finish recording when dismissed; transcription can complete in the background.
        if (this._alive && this._recorder) this._recorder.send_signal(2);
    }

    _closePopup() {
        if (!this._popupOpen) return;
        this._grabHelper.ungrab({actor: this._box});
    }

    _visibility() {
        if (Main.overview.visible || Main.sessionMode.isLocked) this._closePopup();
    }

    _markdownLabel(markup, style = 'lai-answer') {
        const label = new St.Label({style_class: style, x_expand: true});
        label.clutter_text.set_line_wrap(true);
        label.clutter_text.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR);
        label.clutter_text.set_ellipsize(Pango.EllipsizeMode.NONE);
        label.clutter_text.set_selectable(true);
        label.clutter_text.set_markup(markup);
        return label;
    }

    _atConversationEnd() {
        const adjustment = this._answerScroll.vadjustment;
        return adjustment.value + adjustment.page_size >= adjustment.upper - 24;
    }

    _scrollConversationToEnd() {
        const adjustment = this._answerScroll.vadjustment;
        this._adjustingScroll = true;
        adjustment.value = Math.max(adjustment.lower, adjustment.upper - adjustment.page_size);
        this._adjustingScroll = false;
    }

    _openConversation() {
        if (!this._turns.length) return;
        this._suppressSearch = true;
        this._entry.set_text('');
        this._suppressSearch = false;
        this._search();
        this._answerBox.show();
        this._replyEntry.grab_key_focus();
        this._syncUI();
    }

    _appendTurn(message) {
        const container = new St.BoxLayout({vertical: true, style_class: 'lai-turn'});
        const question = new St.BoxLayout({vertical: true, style_class: 'lai-user-message'});
        question.add_child(new St.Label({text: 'YOU', style_class: 'lai-speaker'}));
        question.add_child(this._markdownLabel(escapeMarkup(message), 'lai-prompt'));
        container.add_child(question);
        container.add_child(new St.Label({text: 'LOCAL AI', style_class: 'lai-speaker'}));
        const content = new St.BoxLayout({vertical: true, style_class: 'lai-markdown', x_expand: true});
        content.add_child(this._markdownLabel('Thinking…'));
        container.add_child(content);
        const turn = {message, response: '', container, content};
        this._turns.push(turn);
        this._activeTurn = turn;
        this._answerContent.add_child(container);
    }

    _renderResponse(text) {
        this._responseText = text;
        const content = this._activeTurn.content;
        this._activeTurn.response = text;
        content.destroy_all_children();
        const links = [];
        for (const block of parseMarkdown(text)) {
            if (block.type === 'rule') {
                content.add_child(new St.Widget({style_class: 'lai-rule'}));
            } else if (block.type === 'math') {
                content.add_child(this._markdownLabel(mathMarkup(block.text), 'lai-math'));
            } else if (block.type === 'code') {
                const box = new St.BoxLayout({vertical: true, style_class: 'lai-code-box'});
                if (block.language) box.add_child(new St.Label({text: block.language, style_class: 'lai-code-language'}));
                box.add_child(this._markdownLabel(`<tt>${escapeMarkup(block.text)}</tt>`, 'lai-code'));
                content.add_child(box);
            } else if (block.type === 'list') {
                const row = new St.BoxLayout({style_class: 'lai-list', style: `padding-left: ${block.indent * 12}px;`});
                row.add_child(new St.Label({text: block.marker, style_class: 'lai-list-marker'}));
                row.add_child(this._markdownLabel(inlineMarkup(block.text, links)));
                content.add_child(row);
            } else if (block.type === 'table') {
                const table = new St.BoxLayout({vertical: true, style_class: 'lai-table'});
                const layout = new Clutter.GridLayout();
                const grid = new St.Widget({layout_manager: layout, x_expand: true});
                block.rows.forEach((cells, row) => cells.forEach((cell, column) => {
                    const markup = inlineMarkup(cell, links);
                    const label = this._markdownLabel(row === 0 ? `<b>${markup}</b>` : markup,
                        row === 0 ? 'lai-table-heading' : 'lai-table-cell');
                    label.y_align = Clutter.ActorAlign.START;
                    layout.attach(label, column, row, 1, 1);
                }));
                table.add_child(grid);
                content.add_child(table);
            } else {
                const style = block.type === 'heading' ? 'lai-heading' : block.type === 'quote' ? 'lai-quote' : 'lai-answer';
                const markup = inlineMarkup(block.text, links);
                content.add_child(this._markdownLabel(block.type === 'heading' ? `<b>${markup}</b>` : markup, style));
            }
        }
        for (const link of links) {
            const button = new St.Button({style_class: 'lai-link', can_focus: true, x_align: Clutter.ActorAlign.START});
            button.set_child(this._markdownLabel(inlineMarkup(link.label), 'lai-link-label'));
            button.accessible_name = `Open ${link.label}`;
            button.connect('clicked', () => {
                try { Gio.AppInfo.launch_default_for_uri(link.url, null); }
                catch (_error) { this._showStatus('Could not open the link'); }
            });
            content.add_child(button);
        }
    }

    _run(args, input, callback) {
        try {
            const flags = Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE |
                (input !== null ? Gio.SubprocessFlags.STDIN_PIPE : 0);
            const proc = Gio.Subprocess.new(args, flags);
            this._processes.add(proc);
            proc.communicate_utf8_async(input, null, (source, result) => {
                this._processes.delete(proc);
                try {
                    const [, stdout, stderr] = source.communicate_utf8_finish(result);
                    if (this._alive)
                        callback(stdout, source.get_successful() ? null : (stderr || stdout || 'Operation failed.'));
                } catch (error) {
                    if (this._alive) callback('', error.message);
                }
            });
            return proc;
        } catch (error) {
            callback('', error.message);
            return null;
        }
    }

    _showStatus(message) {
        if (message === 'Starting llama.cpp with your existing GPU settings…')
            message = 'Starting Local AI…';
        if (this._status.visible && this._status.text === message) return;
        this._status.text = message;
        this._status.show();
        this._syncUI();
    }

    _setBusy(busy, status) {
        this._busy = busy;
        this._entry.clutter_text.set_editable(!busy);
        this._askButton.reactive = !busy;
        this._mic.reactive = !busy;
        if (status) this._showStatus(status);
        this._syncUI();
    }

    _newChat() {
        if (this._busy || this._recorder) return;
        this._history = [];
        this._turns = [];
        this._activeTurn = null;
        this._followTail = true;
        this._answerBox.hide();
        this._imageProgressBox.hide();
        this._answerContent.destroy_all_children();
        this._replyEntry.set_text('');
        this._responseText = '';
        this._streamLabel = null;
        this._status.hide();
        this._entry.set_text('');
        this._entry.grab_key_focus();
        this._syncUI();
    }

    _runStream(args, input, onEvent, callback) {
        const epoch = this._aiEpoch;
        const current = () => this._alive && this._aiEpoch === epoch;
        let proc;
        try {
            proc = Gio.Subprocess.new(args, Gio.SubprocessFlags.STDIN_PIPE |
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE);
            this._processes.add(proc);
        } catch (error) {
            callback(error.message);
            return;
        }
        const output = new Gio.DataInputStream({base_stream: proc.get_stdout_pipe()});
        const stdin = proc.get_stdin_pipe();
        let diagnostics = '';
        const write = new Promise((resolve, reject) => {
            stdin.write_all_async(new TextEncoder().encode(input), GLib.PRIORITY_DEFAULT, null,
                (source, result) => {
                    try { source.write_all_finish(result); source.close(null); resolve(); }
                    catch (error) { reject(error); }
                });
        });
        const read = async () => {
            while (true) {
                const line = await new Promise((resolve, reject) => {
                    output.read_line_async(GLib.PRIORITY_DEFAULT, null, (source, result) => {
                        try { resolve(source.read_line_finish_utf8(result)[0]); }
                        catch (error) { reject(error); }
                    });
                });
                if (line === null) break;
                if (!current()) continue;
                let event;
                try { event = JSON.parse(line); }
                catch (_) { diagnostics = (diagnostics + line + '\n').slice(-2000); continue; }
                onEvent(event);
            }
        };
        Promise.all([write, read()]).then(() => {
            proc.wait_check_async(null, (source, result) => {
                this._processes.delete(proc);
                output.close(null);
                try {
                    source.wait_check_finish(result);
                    if (current()) callback(null);
                } catch (error) {
                    if (current()) callback(diagnostics || error.message);
                }
            });
        }).catch(error => {
            proc.force_exit();
            this._processes.delete(proc);
            if (current()) callback(error.message);
        });
    }

    _updateStreamText() {
        if (this._streamRenderTimer) return;
        this._streamRenderTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
            this._streamRenderTimer = null;
            if (!this._alive) return GLib.SOURCE_REMOVE;
            if (!this._streamLabel) {
                this._activeTurn.content.destroy_all_children();
                this._streamLabel = this._markdownLabel('');
                this._activeTurn.content.add_child(this._streamLabel);
            }
            this._streamLabel.clutter_text.set_text(this._responseText);
            this._activeTurn.response = this._responseText;
            this._answerBox.show();
            this._syncUI();
            return GLib.SOURCE_REMOVE;
        });
    }

    _sizeImageProgress() {
        this._imageProgressTrack.queue_repaint();
    }

    _setImageProgress(event) {
        const fraction = Number.isFinite(event.fraction) ? Math.max(0, Math.min(1, event.fraction)) : 0;
        this._imageProgressFraction = Math.max(this._imageProgressFraction ?? 0, fraction);
        const text = event.text || 'Generating image…';
        this._imageProgressLabel.clutter_text.set_text(text);
        this._imageProgressTrack.accessible_name = `${text} · ${Math.round(this._imageProgressFraction * 100)} percent`;
        this._imageProgressBox.show();
        this._sizeImageProgress();
        this._syncUI();
    }

    _renderImage(image) {
        if (typeof image.path !== 'string' || !GLib.path_is_absolute(image.path) ||
            !GLib.file_test(image.path, GLib.FileTest.IS_REGULAR) ||
            !Number.isInteger(image.width) || !Number.isInteger(image.height) ||
            image.width <= 0 || image.height <= 0 || image.width > 16384 || image.height > 16384)
            throw new Error('The image output is missing or invalid.');
        const file = Gio.File.new_for_path(image.path);
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const ratio = Math.min(320 * scale / image.width, 250 * scale / image.height);
        const texture = St.TextureCache.get_default().load_file_async(file,
            Math.round(image.width * ratio / scale), Math.round(image.height * ratio / scale), scale, 1);
        texture.set_size(Math.round(image.width * ratio), Math.round(image.height * ratio));
        const preview = new St.Bin({child: texture, x_align: Clutter.ActorAlign.CENTER,
            style_class: 'lai-image-preview', accessible_name: 'Generated image preview'});
        this._activeTurn.content.add_child(preview);
        const open = new St.Button({label: 'Open image', can_focus: true,
            style_class: 'lai-text-button', x_align: Clutter.ActorAlign.START});
        open.connect('clicked', () => {
            this._closePopup();
            try { Gio.AppInfo.launch_default_for_uri(file.get_uri(), null); }
            catch (_error) { this._showStatus('Could not open the image'); }
        });
        this._activeTurn.content.add_child(open);
        this._activeTurn.content.add_child(this._markdownLabel(escapeMarkup(image.path), 'lai-image-path'));
        this._activeTurn.image = image;
    }

    _send(entry = this._entry) {
        const message = entry.get_text().trim();
        if (!message || this._busy || this._recorder) return;
        const prompt = imageRequest(message);
        const history = [...this._history];
        this._imageProgressFraction = 0;
        this._imageProgressBox.hide();
        this._aiEpoch = {};
        this._streamLabel = null;
        this._responseText = '';
        this._followTail = this._atConversationEnd();
        this._copyButton.label = 'Copy latest reply';
        this._appendTurn(message);
        // Only the submitted field is cleared; a separate reply draft is preserved.
        this._suppressSearch = true;
        entry.set_text('');
        this._suppressSearch = false;
        this._answerBox.show();
        this._setBusy(true, prompt ? 'Preparing image…' : 'Thinking…');
        if (prompt) {
            this._activeTurn.content.destroy_all_children();
            this._activeTurn.content.add_child(this._markdownLabel('Z-Image-Turbo · Local image generation'));
            this._setImageProgress({fraction: 0, text: 'Preparing local image generation…'});
        }
        this._search();
        let completed = false;
        let failure = null;
        let finalText = '';
        let historyUsed = [];
        let generatedImage = null;
        const args = prompt ? ['python3', GLib.build_filenamev([this.path, 'backend', 'image_bridge.py'])] :
            ['python3', this._backend, 'chat', '--stream'];
        this._runStream(args, JSON.stringify(prompt ? {prompt} : {message, history}), event => {
            if (prompt && event.type === 'progress') this._setImageProgress(event);
            else if (prompt && event.type === 'image') generatedImage = event;
            else if (event.type === 'status') this._showStatus(event.text);
            else if (event.type === 'reset') {
                this._responseText = '';
                this._streamLabel = null;
                this._activeTurn.content.destroy_all_children();
                this._activeTurn.content.add_child(this._markdownLabel('Thinking…'));
            } else if (event.type === 'delta') {
                this._responseText += event.text;
                this._showStatus('Writing response…');
                this._updateStreamText();
            } else if (event.type === 'done') {
                completed = true;
                finalText = event.response;
                historyUsed = event.history_used ?? [];
            } else if (event.type === 'error') failure = event.error;
        }, error => {
            if (this._streamRenderTimer) GLib.source_remove(this._streamRenderTimer);
            this._streamRenderTimer = null;
            this._streamLabel = null;
            failure = failure || error || (!completed ? 'The response was interrupted. Please try again.' : null);
            if (prompt && !failure && !generatedImage) failure = 'No image was returned. Please try again.';
            // Preserve partial text if the backend or a tool fails mid-answer.
            const text = failure ? [this._responseText, `Error: ${failure}`].filter(Boolean).join('\n\n') : finalText;
            this._renderResponse(text || 'No response was received.');
            if (prompt && !failure) {
                try { this._renderImage(generatedImage); }
                catch (error) {
                    failure = error.message;
                    this._renderResponse(`Error: ${failure}`);
                }
            }
            if (prompt) {
                this._setImageProgress({fraction: failure ? this._imageProgressFraction : 1,
                    text: failure ? 'Image generation failed · Please try again' : 'Image complete · Saved locally'});
            }
            if (!failure && !prompt) {
                this._history = [...historyUsed, {user: message, assistant: finalText}];
            } else if (failure && !this._replyEntry.get_text().trim()) {
                this._replyEntry.set_text(message);
            }
            this._setBusy(false, failure ? 'Could not complete the response · Please try again' : null);
            if (!failure) this._status.hide();
            this._scroll.hide();
            this._results.hide();
            this._answerBox.show();
            this._syncUI();
        });
        this._replyEntry.grab_key_focus();
    }

    _record() {
        if (this._recorder) {
            this._recorder.send_signal(2);
            return;
        }
        if (this._busy || !this._voice.enabled)
            return;
        const [fd, path] = GLib.file_open_tmp('local-ai-desktop-XXXXXX.wav');
        GLib.close(fd);
        this._audio = path;
        this._entry.clutter_text.set_editable(false);
        this._askButton.reactive = false;
        this._showStatus('Listening… click the microphone to finish');
        this._mic.add_style_class_name('lai-recording');
        this._micIcon.icon_name = 'media-playback-stop-symbolic';
        this._mic.accessible_name = 'Stop dictation';
        this._recorder = this._run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-y',
            '-f', 'pulse', '-i', this._voice.input_source, '-t', String(this._voice.max_seconds), '-ac', '1', '-ar', '16000', path], null,
        (_out, error) => {
            this._recorder = null;
            this._mic.remove_style_class_name('lai-recording');
            this._micIcon.icon_name = 'audio-input-microphone-symbolic';
            this._mic.accessible_name = 'Dictate a query';
            // ffmpeg exits 255 after SIGINT even when a valid WAV was finalized.
            if (error && error !== 'Operation failed.') {
                this._setBusy(false, 'Could not access the microphone');
                GLib.unlink(path);
                this._audio = null;
                return;
            }
            this._setBusy(true, 'Transcribing your voice…');
            this._run([this._voicePython, this._backend, 'transcribe', path], null, (text, failure) => {
                GLib.unlink(path);
                this._audio = null;
                if (!failure && text.trim()) {
                    this._suppressSearch = true;
                    this._entry.set_text(text.trim());
                    this._suppressSearch = false;
                }
                this._setBusy(false, failure ? 'Transcription failed. Please try again.' :
                    text.trim() ? 'Review your text, then click Local AI' : 'No speech detected');
            });
        });
        this._generation++;
        this._cancellable?.cancel();
        if (this._searchTimer) GLib.source_remove(this._searchTimer);
        this._searchTimer = null;
        this._scroll.hide();
        this._results.hide();
        this._syncUI();
    }

    disable() {
        this._alive = false;
        this._aiEpoch = null;
        if (this._copyTimer) GLib.source_remove(this._copyTimer);
        this._copyTimer = null;
        if (this._streamRenderTimer) GLib.source_remove(this._streamRenderTimer);
        this._streamRenderTimer = null;
        this._streamLabel = null;
        for (const proc of this._processes ?? []) proc.force_exit();
        this._processes?.clear();
        if (this._audio) GLib.unlink(this._audio);
        this._audio = null;
        this._recorder = null;
        this._generation++;
        this._cancellable?.cancel();
        this._cancellable = null;
        if (this._searchTimer) GLib.source_remove(this._searchTimer);
        this._searchTimer = null;
        this._closePopup();
        this._grabHelper = null;
        this._indicator?.destroy();
        this._indicator = null;
        for (const [obj, id] of this._signals ?? []) obj.disconnect(id);
        this._signals = [];
        if (this._box) {
            Main.layoutManager.removeChrome(this._box);
            this._box.destroy();
        }
        this._providers = [];
        this._searchSettings = null;
        this._appProvider = null;
        this._parentalControls = null;
        this._scroll = null;
        this._box = null;
        this._entry = null;
        this._results = null;
        this._matches = [];
    }
}
