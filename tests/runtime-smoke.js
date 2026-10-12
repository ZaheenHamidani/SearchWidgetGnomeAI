import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { resolve(); return GLib.SOURCE_REMOVE; }));
const out = GLib.getenv('DESKTOP_SEARCH_QA_OUTPUT');
export default class WidgetQA extends Extension {
    enable() { this.run(); }
    disable() {}
    async run() {
        const checks = [];
        const assert = (condition, message) => { if (!condition) throw new Error(message); checks.push(message); };
        try {
            await wait(1600);
            Main.overview.hide();
            await wait(600);
            const widget = Main.extensionManager.lookup('desktop-app-search@local')?.stateObj;
            assert(widget?._box != null, 'Extension starts in the supported GNOME session');
            const loadProviders = widget._loadProviders;
            widget._loadProviders = () => {};
            widget._providers = [];
            widget._entry.set_text('');
            global.stage.set_key_focus(null);
            widget._syncUI();
            await wait(250);
            assert(!widget._box.visible && widget._indicator.visible, 'Only the top-panel icon is visible at startup');
            const pointer = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
            const click = async (x, y) => {
                pointer.notify_absolute_motion(Clutter.get_current_event_time(), x, y);
                await wait(80);
                pointer.notify_button(Clutter.get_current_event_time(), 1, Clutter.ButtonState.PRESSED);
                pointer.notify_button(Clutter.get_current_event_time(), 1, Clutter.ButtonState.RELEASED);
                await wait(150);
            };
            const clickIcon = async () => {
                const [x, y] = widget._indicator.get_transformed_position();
                await click(x + widget._indicator.width / 2, y + widget._indicator.height / 2);
            };
            await clickIcon();
            assert(widget._popupOpen && widget._box.visible, 'Panel icon click opens the existing interface');
            await clickIcon();
            assert(!widget._popupOpen && !widget._box.visible, 'Clicking the panel icon again dismisses the popup');
            await clickIcon();
            assert(!widget._askButton.reactive, 'Empty queries cannot send');
            await this.shot(widget, '01-idle');
            widget._entry.grab_key_focus();
            widget._entry.set_text('file');
            await wait(250);
            const provider = {appInfo: {get_name: () => 'Applications'}, canLaunchSearch: false};
            const metas = [
                {id:'files.desktop', name:'Files', description:'Browse your folders and documents', createIcon: size => new St.Icon({icon_name:'org.gnome.Nautilus', icon_size:size})},
                {id:'archive.desktop', name:'Archive Manager', description:'Open and create compressed files', createIcon:size => new St.Icon({icon_name:'org.gnome.FileRoller', icon_size:size})},
            ];
            widget._render([{provider, metas}], ['file'], 0);
            await wait(250);
            assert(widget._selectedIndex === 0, 'First result is visibly selected');
            assert(widget._scroll.height < 240, 'Two results use natural height');
            assert(widget._clearButton.visible && widget._hints.visible, 'Clear and keyboard guidance appear');
            await this.shot(widget, '02-results');
            const keyboard = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
            const press = async key => {
                keyboard.notify_keyval(Clutter.get_current_event_time(), key, Clutter.KeyState.PRESSED);
                keyboard.notify_keyval(Clutter.get_current_event_time(), key, Clutter.KeyState.RELEASED);
                await wait(100);
            };
            await press(Clutter.KEY_Down);
            assert(widget._selectedIndex === 1, 'Down key selects second result');
            await press(Clutter.KEY_Up);
            assert(widget._selectedIndex === 0, 'Up key selects previous result');
            await press(Clutter.KEY_Down);
            widget._render([{provider, metas:[{id:'new.desktop',name:'New result'}, ...metas]}], ['file'], 0);
            assert(widget._matches[widget._selectedIndex].meta.id === 'archive.desktop', 'Async arrivals preserve selected result');
            let activated = null;
            const activate = widget._activate;
            widget._activate = match => { activated = match.meta.id; };
            await press(Clutter.KEY_Return);
            assert(activated === 'archive.desktop', 'Enter activates selected result');
            let sent = false;
            const send = widget._send;
            widget._send = () => { sent = true; };
            activated = null;
            keyboard.notify_keyval(Clutter.get_current_event_time(), Clutter.KEY_Control_L, Clutter.KeyState.PRESSED);
            await press(Clutter.KEY_Return);
            keyboard.notify_keyval(Clutter.get_current_event_time(), Clutter.KEY_Control_L, Clutter.KeyState.RELEASED);
            await wait(100);
            assert(sent && !activated, 'Ctrl+Enter sends to AI without launching an app');
            widget._send = send;
            widget._activate = activate;
            widget._render([{provider, metas:Array.from({length:18}, (_,i) => ({id:`result-${i}`, name:`Result ${i + 1}`, description:'A longer result list to verify keyboard scrolling'}))}], ['file'], 0);
            await wait(200);
            for (let i=0; i<17; i++) await press(Clutter.KEY_Down);
            GLib.file_set_contents(`${out}/scroll-debug.json`, JSON.stringify({selected:widget._selectedIndex, height:widget._scroll.height,resultsHeight:widget._results.height,adjustment:widget._scroll.vadjustment.get_values(),last:widget._resultButtons[17]?.y}));
            assert(widget._selectedIndex === 17 && widget._scroll.vadjustment.value > 0, 'Keyboard keeps last result visible in a scrolling list');
            await this.shot(widget, '05-scrolling');
            widget._clearButton.emit('clicked', 1);
            await wait(150);
            assert(widget._entry.get_text() === '' && !widget._scroll.visible, 'Clear empties query and closes results');
            widget._entry.set_text('zzxxyynoresults');
            await wait(300);
            assert(widget._matches.length === 0 && widget._resultCount.text === '0 results', 'Empty state has accurate result count');
            await this.shot(widget, '03-empty');
            widget._entry.set_text('Summarize the benefits of Linux');
            const stream = widget._runStream;
            widget._runStream = (_args, _input, event, done) => {
                event({type:'delta', text:'## A desktop that fits you\n\n- **Flexible:** arrange your tools the way you prefer.\n- **Local:** your queries are processed on your computer.\n\nYou can continue with a follow-up question.'});
                event({type:'done', response:widget._responseText, history_used:[]});
                done(null);
            };
            widget._send();
            widget._runStream = stream;
            await wait(250);
            assert(widget._answerBox.visible && !widget._busy && widget._history.length === 1, 'Stream completion renders Markdown and retains conversation');
            await this.shot(widget, '04-answer');
            widget._copyButton.emit('clicked', 1);
            assert(widget._copyButton.label === '✓ Copied', 'Copy action confirms success');
            const firstTurn = widget._turns[0];
            const firstBody = firstTurn.content.get_children()[0];
            const searchGeneration = widget._generation;
            widget._replyEntry.set_text('How can I customize it?');
            await wait(150);
            assert(widget._answerBox.visible && firstBody.get_parent() === firstTurn.content,
                'Typing a follow-up keeps the previous answer visible');
            assert(widget._generation === searchGeneration && !widget._scroll.visible,
                'Reply typing never invokes desktop search');
            assert(widget._replySendButton.reactive, 'Non-empty reply enables Send');
            await this.shot(widget, '06-reply-draft');
            widget._search();
            assert(widget._answerBox.visible, 'Provider refresh preserves an open conversation');
            let request, emit, finish;
            widget._runStream = (_args, input, event, done) => {
                request = JSON.parse(input); emit = event; finish = done;
            };
            await press(Clutter.KEY_Return);
            assert(request.message === 'How can I customize it?' && request.history.length === 1,
                'Enter in reply composer sends the follow-up with prior AI context');
            assert(widget._busy && widget._turns.length === 2 && firstBody.get_parent() === firstTurn.content,
                'New request appends a turn without replacing the prior answer');
            assert(!widget._replySendButton.reactive && !widget._clearChatButton.reactive,
                'Duplicate send and conversation reset are disabled while generating');
            const draft = 'What else would you suggest?';
            widget._replyEntry.set_text(draft);
            await press(Clutter.KEY_Return);
            assert(widget._turns.length === 2, 'Enter during generation cannot submit twice');
            emit({type:'delta', text:'Start with your favorite apps.'});
            await wait(150);
            emit({type:'reset'});
            assert(firstBody.get_parent() === firstTurn.content && widget._answerBox.visible,
                'A backend stream reset only clears the current answer');
            await click(40, 700);
            assert(!widget._box.visible && widget._busy, 'Generating AI can be dismissed with an outside click');
            const focusWhileHidden = global.stage.get_key_focus();
            const followUp = 'Pin your favorite apps, choose a wallpaper, and adjust the dock in Settings.';
            emit({type:'delta', text:followUp});
            await wait(180);
            emit({type:'done', response:followUp, history_used:request.history});
            finish(null);
            await wait(200);
            assert(!widget._box.visible && global.stage.get_key_focus() === focusWhileHidden, 'Background completion does not reopen the popup or steal focus');
            await clickIcon();
            assert(widget._turns.length === 2 && widget._history.length === 2 &&
                firstTurn.response.includes('A desktop that fits you'), 'Both exchanges remain in the session transcript');
            assert(widget._replyEntry.get_text() === draft, 'A draft typed during generation survives completion');
            widget._answerScroll.vadjustment.value = 0;
            await this.shot(widget, '07-conversation');
            await press(Clutter.KEY_Escape);
            await wait(200);
            assert(!widget._box.visible && !widget._popupOpen && widget._answerBox.visible, 'Escape dismisses without changing the conversation view');
            assert(widget._history.length === 2 && widget._turns.length === 2, 'Dismiss preserves the full conversation');
            await clickIcon();
            await wait(150);
            assert(widget._answerBox.visible && widget._replyEntry.get_text() === draft,
                'Resume conversation restores the transcript and unsent draft');
            const readingPosition = widget._answerScroll.vadjustment.value;
            await click(40, 700);
            assert(!widget._box.visible && !widget._popupOpen, 'Click outside dismisses the popup');
            await clickIcon();
            assert(widget._replyEntry.get_text() === draft && widget._answerScroll.vadjustment.value === readingPosition,
                'Outside-click dismissal preserves the draft and reading position');
            widget._entry.set_text('files');
            await wait(200);
            assert(widget._scroll.visible && widget._turns.length === 2, 'Desktop search leaves the session transcript intact');
            widget._openConversation();
            widget._replyEntry.set_text('Give me a detailed checklist');
            keyboard.notify_keyval(Clutter.get_current_event_time(), Clutter.KEY_Control_L, Clutter.KeyState.PRESSED);
            await press(Clutter.KEY_Return);
            keyboard.notify_keyval(Clutter.get_current_event_time(), Clutter.KEY_Control_L, Clutter.KeyState.RELEASED);
            assert(request.message === 'Give me a detailed checklist' && widget._turns.length === 3,
                'Ctrl+Enter in composer submits its draft instead of the search field');
            const longReply = Array.from({length:16}, (_,i) => `Step ${i + 1}: Personalize your workspace and review the settings.`).join('\n\n');
            emit({type:'delta', text:longReply});
            await wait(250);
            widget._answerScroll.vadjustment.value = 0;
            widget._replyEntry.set_text('Keep this draft while I read');
            emit({type:'delta', text:'\n\nOne more suggestion.'});
            await wait(200);
            assert(widget._answerScroll.vadjustment.value === 0,
                'Streaming respects the reading position when scrolled to older messages');
            const finalReply = longReply + '\n\nOne more suggestion.';
            emit({type:'done', response:finalReply, history_used:request.history});
            finish(null);
            await wait(200);
            assert(widget._answerScroll.vadjustment.value === 0,
                'Final Markdown rendering preserves the reading position');
            await this.shot(widget, '08-reading-history');
            widget._replyEntry.set_text('A question to retry');
            widget._replySendButton.emit('clicked', 1);
            emit({type:'delta', text:'A partial answer'});
            await wait(100);
            emit({type:'error', error:'Simulated connection interruption'});
            finish(null);
            await wait(150);
            assert(widget._turns.length === 4 && firstBody.get_parent() === firstTurn.content &&
                widget._replyEntry.get_text() === 'A question to retry' && !widget._busy,
                'Failed replies preserve previous messages and restore the text for retry');
            const {imageRequest} = await import(`file://${widget.path}/image-request.js`);
            assert(imageRequest('Generate an image of a lighthouse') === 'a lighthouse' &&
                imageRequest('Genera una imagen de un faro') === 'un faro' &&
                imageRequest('/image a purple robot') === 'a purple robot' &&
                imageRequest('How do I generate an image?') === null, 'Explicit English, Spanish, and /image requests route to the image runner');
            const textHistory = widget._history.length;
            const landscapeRequest = 'Generate a realistic image of a landscape with grass on the front but an big icy mountain far away on the background';
            widget._entry.set_text(landscapeRequest);
            let imageArgs;
            widget._runStream = (args, input, event, done) => {
                imageArgs = args; request = JSON.parse(input); emit = event; finish = done;
            };
            widget._send();
            await wait(150);
            assert(imageArgs.some(arg => arg.endsWith('image_bridge.py')) && request.prompt === landscapeRequest.replace('Generate a ', ''),
                'The exact realistic-landscape request bypasses text chat and uses the image bridge');
            assert(widget._imageProgressBox.visible && widget._busy, 'Image requests show a progress bar while preparing');
            emit({type:'progress', fraction:.5, text:'Generating image · Step 4/8 · ~2m 00s sampling left'});
            await wait(200);
            assert(widget._imageProgressFraction === .5 && widget._imageProgressTrack instanceof St.DrawingArea && widget._imageProgressTrack.width > 0 &&
                widget._imageProgressLabel.text.includes('Step 4/8'),
                'Reported denoising progress updates the visible bar and remaining-time label');
            await this.shot(widget, '09-image-progress');
            emit({type:'progress', fraction:.25, text:'Generating image'});
            assert(widget._imageProgressFraction === .5, 'Progress never moves backwards');
            const nextImageDraft = 'My next question';
            widget._replyEntry.set_text(nextImageDraft);
            await click(40, 700);
            emit({type:'progress', fraction:.98, text:'Restoring Local AI…'});
            emit({type:'image', path:GLib.getenv('DESKTOP_SEARCH_QA_IMAGE'), width:256, height:256, steps:8});
            emit({type:'done', response:'Generated image · 8 steps · 256 × 256'});
            finish(null);
            await wait(200);
            assert(!widget._box.visible && !widget._busy && widget._activeTurn.image &&
                widget._imageProgressFraction === 1, 'Image generation finishes in the background without reopening the popup');
            assert(widget._history.length === textHistory && widget._replyEntry.get_text() === nextImageDraft,
                'Generated images preserve text context and the next unsent draft');
            await clickIcon();
            widget._answerScroll.vadjustment.value = widget._answerScroll.vadjustment.upper;
            await wait(250);
            assert(widget._activeTurn.content.get_children().some(actor => actor.style_class === 'lai-image-preview'),
                'Completed images appear inline with an Open image action and saved path');
            await this.shot(widget, '10-image-complete');
            widget._replyEntry.set_text('/image retry this picture');
            widget._send(widget._replyEntry);
            emit({type:'error', error:'Simulated image runner failure'});
            finish(null);
            assert(!widget._busy && widget._replyEntry.get_text() === '/image retry this picture' &&
                widget._imageProgressLabel.text.includes('failed'), 'Image failures show a retry state and restore the submitted prompt');
            widget._runStream = stream;
            widget._newChat();
            assert(widget._history.length === 0 && widget._turns.length === 0 &&
                widget._answerContent.get_n_children() === 0 && !widget._replyEntry.get_text() && !widget._imageProgressBox.visible,
                'New conversation clears transcript, AI context, and reply draft together');
            const ids = await widget._appProvider.getInitialResultSet(['files'], new Gio.Cancellable());
            assert(Array.isArray(ids), 'Real GNOME app provider responds');
            widget._loadProviders = loadProviders;
            widget.disable();
            assert(widget._grabHelper === null && widget._indicator === null && widget._copyTimer === null, 'Disable removes the panel icon, modal grab, and timers');
            widget.enable();
            await wait(200);
            assert(widget._box != null && !widget._box.visible && Main.panel.statusArea[widget.uuid] === widget._indicator, 'Re-enable creates one icon and keeps the popup hidden');
            GLib.file_set_contents(`${out}/report.json`, JSON.stringify({ok:true,checks},null,2));
        } catch (error) {
            GLib.file_set_contents(`${out}/report.json`, JSON.stringify({ok:false,checks,error:error.message,stack:error.stack},null,2));
        }
        global.context.terminate();
    }
    async shot(widget, name) {
        await wait(120);
        const layout = actor => ({type: actor.constructor.name, style:actor.style_class, x:actor.x,y:actor.y,width:actor.width,height:actor.height,visible:actor.visible,preferred:actor.get_preferred_height(actor.width),children:actor.get_children().map(layout)});
        GLib.file_set_contents(`${out}/${name}-layout.json`, JSON.stringify(layout(widget._box),null,2));
        for (const child of widget._box.get_children().filter(child => child.visible)) {
            if (child.y + child.height > widget._box.height - 5)
                throw new Error(`${name}: ${child.style_class} overflows panel: ${child.y + child.height} > ${widget._box.height}`);
        }
        const stream = Gio.File.new_for_path(`${out}/${name}.png`).replace(null, false, Gio.FileCreateFlags.NONE, null);
        const shot = new Shell.Screenshot();
        await new Promise((resolve,reject) => shot.screenshot_area(Math.round(widget._box.x - 24), 30, Math.round(widget._box.width + 48), Math.round(widget._box.height + 50), stream, (source,result) => {
            try { source.screenshot_area_finish(result); stream.close(null); resolve(); } catch(error) { reject(error); }
        }));
    }
}
