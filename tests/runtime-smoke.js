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
            assert(widget?._box != null, 'Extension starts in GNOME 46');
            const loadProviders = widget._loadProviders;
            widget._loadProviders = () => {};
            widget._providers = [];
            widget._entry.set_text('');
            global.stage.set_key_focus(null);
            widget._syncUI();
            await wait(250);
            assert(widget._box.visible, 'Visible on desktop');
            assert(!widget._askButton.reactive, 'Empty queries cannot send');
            await this.shot(widget, '01-idle');
            const idleHeight = widget._box.height;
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
            const followUp = 'Pin your favorite apps, choose a wallpaper, and adjust the dock in Settings.';
            emit({type:'delta', text:followUp});
            await wait(180);
            emit({type:'done', response:followUp, history_used:request.history});
            finish(null);
            await wait(200);
            assert(widget._turns.length === 2 && widget._history.length === 2 &&
                firstTurn.response.includes('A desktop that fits you'), 'Both exchanges remain in the session transcript');
            assert(widget._replyEntry.get_text() === draft, 'A draft typed during generation survives completion');
            widget._answerScroll.vadjustment.value = 0;
            await this.shot(widget, '07-conversation');
            await press(Clutter.KEY_Escape);
            await wait(200);
            assert(!widget._answerBox.visible && widget._box.height === idleHeight, 'Escape collapses panel without deleting history');
            assert(widget._history.length === 2 && widget._turns.length === 2, 'Dismiss preserves the full conversation');
            widget._conversationButton.emit('clicked', 1);
            await wait(150);
            assert(widget._answerBox.visible && widget._replyEntry.get_text() === draft,
                'Resume conversation restores the transcript and unsent draft');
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
            widget._runStream = stream;
            widget._newChat();
            assert(widget._history.length === 0 && widget._turns.length === 0 &&
                widget._answerContent.get_n_children() === 0 && !widget._replyEntry.get_text(),
                'New conversation clears transcript, AI context, and reply draft together');
            const ids = await widget._appProvider.getInitialResultSet(['files'], new Gio.Cancellable());
            assert(Array.isArray(ids), 'Real GNOME app provider responds');
            widget._loadProviders = loadProviders;
            widget.disable();
            assert(widget._timer === null && widget._copyTimer === null, 'Disable cleans up timers');
            widget.enable();
            await wait(200);
            assert(widget._box != null, 'Extension can be re-enabled');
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
