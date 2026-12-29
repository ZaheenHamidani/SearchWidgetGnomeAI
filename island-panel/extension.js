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

// GJS owns native references. Synchronous signal re-entry gets its own handle table.
function instantiate(ext, host) {
    let frame, wasm;
    const decoder = new TextDecoder();
    const save = value => value == null ? 0 : frame.push(value) - 1;
    const env = {
        string: (p,n) => save(decoder.decode(new Uint8Array(wasm.memory.buffer,p,n))),
        number: save, numeric: i => frame[i] == null ? NaN : Number(frame[i]),
        truth: i => !!frame[i], same: (a,b) => frame[a] === frame[b],
        get: (i,k) => save(frame[i]?.[frame[k]]),
        put: (i,k,v) => { if(i===2) host.owned.add(frame[k]); frame[i][frame[k]] = frame[v]; },
        invoke(i,k,p,n) {
            const args = Array.from(new Uint32Array(wasm.memory.buffer,p,n), id => frame[id]);
            return save(frame[i][frame[k]](...args));
        },
    };
    const [, bytes] = ext.dir.get_child('island.wasm').load_contents(null);
    wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes), {env}).exports;
    return (name,...args) => {
        const previous = frame;
        frame = [null,host,ext,true,false,...args];
        try { return wasm[name](); } finally { frame = previous; }
    };
}

class Bindings {
    constructor(ext) {
        this.ext = ext;
        this.owned = new Set(); this.muted = new Set();
        this.keys = [Clutter.KEY_Return,Clutter.KEY_KP_Enter,Clutter.KEY_space];
        this.touchEnd = Clutter.EventType.TOUCH_END;
        this.panel = Main.panel;
        this.manager = Main.extensionManager;
        this.layout = Main.layoutManager;
        this.parking = new St.Widget({visible:false});
        this.center = Clutter.ActorAlign.CENTER;
        this.restore = [];
        this.signals = [];
        this.dispatch = instantiate(ext,this);
    }
    get scale() { return St.ThemeContext.get_for_stage(global.stage).scale_factor; }
    get now() { return GLib.get_monotonic_time()/1000; }
    get pointer() { return global.get_pointer(); }
    get clock() { return GLib.DateTime.new_now_local(); }
    lookup(uuid) { return Extension.lookupByUUID(uuid); }
    overview() { Main.overview.show(); }
    power() { return UPower.Client.new_full(null); }
    widget(kind,css) { return new St[kind]({style_class:css}); }
    button(title) { return new PanelMenu.Button(0.5,title,true); }
    icon(name,size,x) {
        const props = name.endsWith('.svg') ?
            {gicon:new Gio.FileIcon({file:this.ext.dir.get_child(name)}),
             x_align:Clutter.ActorAlign.START,y_align:this.center,visible:false,translation_x:x} :
            {icon_name:name};
        return new St.Icon({...props,icon_size:size});
    }
    binLayout() { return new Clutter.BinLayout(); }
    watch(obj,signal,event,index) {
        const cb = (...args) => {
            if (!this.live) return false;
            const result = this.dispatch(event,index,...args);
            return result === undefined ? undefined : !!result;
        };
        this.signals.push([obj,obj.connect(signal,cb)]);
    }
    timer(ms,event) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT,ms,() => {
            if (!this.live) return GLib.SOURCE_REMOVE;
            this.dispatch(event);
            return GLib.SOURCE_CONTINUE;
        });
        this.restore.push(() => GLib.Source.remove(id));
    }
    change(obj,key,value) {
        const old = obj[key];
        this.restore.push(() => { obj[key] = old; });
        obj[key] = value;
    }
    style(obj,css) {
        obj.add_style_class_name(css);
        this.restore.push(() => obj.remove_style_class_name(css));
    }
    move(actor,parent,index) {
        const old = actor.get_parent(), pos = old?.get_children().indexOf(actor);
        old?.remove_child(actor);
        this.restore.push(() => {
            actor.get_parent()?.remove_child(actor);
            old?.insert_child_at_index(actor,Math.min(pos,old.get_n_children()));
        });
        parent?.insert_child_at_index(actor,index);
    }
    content(button,child,width,height) {
        const old = button.get_first_child();
        if (old) this.move(old,this.parking,-1);
        const bin = new St.Bin({child,width,height});
        this.dispose(bin);
        button.add_child(bin);
    }
    dispose(actor) { this.restore.push(() => actor.destroy()); }
    gesture(button,enabled) {
        const g = button._clickGesture;
        if (!g) return;
        const old = g.get_enabled();
        this.restore.push(() => g.set_enabled(old));
        g.set_enabled(enabled);
    }
    chrome(actor,below) {
        this.signals.push([actor,actor.connect("destroy",() => { this.live = false; })]);
        this.layout.addChrome(actor,{trackFullscreen:false});
        this.restore.push(() => { this.layout.removeChrome(actor); actor.destroy(); });
        this.layout.uiGroup.set_child_below_sibling(actor,below);
    }
    bind(actor,source,key,offset) {
        actor.add_constraint(new Clutter.BindConstraint({source,
            coordinate:Clutter.BindCoordinate[key],offset}));
    }
    anchor(pointer,actor,align) {
        const {setPosition,open,close} = pointer;
        this.change(pointer,'setPosition',() => setPosition.call(pointer,actor,align));
        this.change(pointer,'open',(_,cb) => open.call(pointer,PopupAnimation.NONE,cb));
        this.change(pointer,'close',(_,cb) => close.call(pointer,PopupAnimation.NONE,cb));
    }
    afterPosition(obj,event) {
        const old = obj._position;
        this.restore.push(() => { if (obj._alive) old.call(obj); });
        this.change(obj,'_position',() => { old.call(obj); this.dispatch(event); });
    }
    preserve(box) {
        const opacity = box.opacity;
        this.restore.push(() => {
            box.remove_all_transitions(); box.remove_clip(); box.opacity = opacity;
        });
    }
    allocate(actor,x,y,w,h) {
        actor.set_position(x,y); actor.set_size(w,h);
        actor.allocate(new Clutter.ActorBox({x1:x,y1:y,x2:x+w,y2:y+h}));
    }
    ease(actor,x,y,width,height,duration,event,token) {
        actor.ease({x,y,width,height,duration,mode:Clutter.AnimationMode.EASE_OUT_CUBIC,
            onComplete:() => { if(this.live) this.dispatch(event,token); }});
    }
    fade(actor,opacity,duration) {
        actor.ease({opacity,duration,mode:Clutter.AnimationMode.EASE_OUT_QUAD});
    }
    text(area,cr,label,x,y) {
        const node = area.get_theme_node(), layout = PangoCairo.create_layout(cr);
        layout.set_font_description(node.get_font());
        layout.set_text(label,-1);
        const [ink] = layout.get_extents();
        cr.moveTo(x-(ink.x+ink.width/2)/Pango.SCALE,y-(ink.y+ink.height/2)/Pango.SCALE);
        const c = node.get_foreground_color();
        cr.setSourceRGBA(c.red/255,c.green/255,c.blue/255,c.alpha/255);
        PangoCairo.show_layout(cr,layout);
    }
    stop() {
        this.live = false;
        for (const [obj,id] of this.signals.splice(0)) {
            try { obj.disconnect(id); } catch (_) {}
        }
        for (const undo of this.restore.splice(0).reverse()) {
            try { undo(); } catch (err) { console.warn(err.message); }
        }
    }
}

export default class IslandRust extends Extension {
    enable() {
        if (Main.panel.has_style_class_name("island-panel"))
            throw new Error("Disable the existing Island Panel before running the preview.");
        this._host = new Bindings(this);
        this._host.live = true;
        this._host.dispose(this._host.parking);
        Main.layoutManager.uiGroup.add_child(this._host.parking);
        try { this._host.dispatch('start'); }
        catch (err) { this.disable(); throw err; }
    }
    _updateBattery() { this._host.dispatch('battery'); }
    disable() {
        const host = this._host;
        if (!host) return;
        host.live = false;
        try { host.dispatch('shutdown'); }
        finally {
            host.stop();
            for (const key of host.owned ?? []) delete this[key];
            this._host = null;
        }
    }
}
