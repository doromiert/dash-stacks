import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class FilenameMarquee {
    constructor(owner,text) {
        this._owner=owner;
        this.actor=new St.ScrollView({style_class:'stack-item-label',
            hscrollbar_policy:St.PolicyType.EXTERNAL,vscrollbar_policy:St.PolicyType.NEVER,
            enable_mouse_scrolling:false,x_align:Clutter.ActorAlign.CENTER});
        const content=new St.BoxLayout();
        this.label=new St.Label({text,x_expand:true});
        this.label.clutter_text.line_wrap=false;
        this.label.clutter_text.ellipsize=Pango.EllipsizeMode.END;
        content.add_child(this.label);this.actor.add_child(content);
        owner.accessible_name=text;
        owner.connect('notify::hover',()=>owner.hover?this.start():this.stop());
        owner.connect('notify::mapped',()=>{if(!owner.mapped)this.stop();});
        owner.connect('destroy',()=>this.stop());
    }
    start() {
        this.stop();
        if(!this._owner.mapped||!this.actor.width)return;
        const layout=this.label.clutter_text.get_layout().copy();
        layout.set_width(-1);layout.set_ellipsize(Pango.EllipsizeMode.NONE);
        const [width]=layout.get_pixel_size();
        if(width<=this.actor.width+1)return;
        if(!St.Settings.get().enable_animations){this._showTooltip();return;}
        this.label.clutter_text.ellipsize=Pango.EllipsizeMode.NONE;
        this.label.width=width;
        // Allow one allocation before reading the native scroll adjustment's extent.
        this._pause(180,()=>this._travel(true));
    }
    _pause(ms,callback) {
        this._timerId=GLib.timeout_add(GLib.PRIORITY_DEFAULT,ms,()=>{
            this._timerId=0;callback();return GLib.SOURCE_REMOVE;
        });
    }
    _travel(forward) {
        if(!this._owner.hover||!this._owner.mapped){this.stop();return;}
        if(!St.Settings.get().enable_animations){this.stop();this._showTooltip();return;}
        const adjustment=this.actor.hadjustment;
        const end=Math.max(0,adjustment.upper-adjustment.page_size);
        const scale=St.ThemeContext.get_for_stage(global.stage).scale_factor;
        adjustment.ease(forward?end:0,{duration:Math.max(600,end/(45*scale)*1000),
            mode:Clutter.AnimationMode.LINEAR,onComplete:()=>this._pause(800,()=>this._travel(!forward))});
    }
    _showTooltip() {
        const monitor=Main.layoutManager.findMonitorForActor(this._owner)??Main.layoutManager.primaryMonitor;
        const scale=St.ThemeContext.get_for_stage(global.stage).scale_factor;
        this._tooltip=new St.Label({text:this.label.text,style_class:'dash-label',
            style:`max-width:${(monitor.width-24)/scale}px;`});
        this._tooltip.clutter_text.line_wrap=true;
        this._tooltip.clutter_text.line_wrap_mode=Pango.WrapMode.WORD_CHAR;
        Main.layoutManager.addTopChrome(this._tooltip);
        const [x,y]=this._owner.get_transformed_position();
        const [,width]=this._tooltip.get_preferred_width(-1);
        const [,height]=this._tooltip.get_preferred_height(width);
        this._tooltip.set_position(Math.max(monitor.x+12,Math.min(x+(this._owner.width-width)/2,monitor.x+monitor.width-width-12)),
            y-height-6>=monitor.y?y-height-6:y+this._owner.height+6);
    }
    stop() {
        if(this._timerId)GLib.source_remove(this._timerId);
        this._timerId=0;
        this.actor.hadjustment.remove_transition('value');
        this.actor.hadjustment.value=0;
        this.label.clutter_text.ellipsize=Pango.EllipsizeMode.END;
        this.label.width=-1;
        this._tooltip?.destroy();this._tooltip=null;
    }
}
