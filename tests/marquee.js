import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
const delay=ms=>new Promise(resolve=>GLib.timeout_add_once(GLib.PRIORITY_DEFAULT,ms,resolve));
const assert=(value,message)=>{if(!value)throw Error(message);};
async function until(check,message,ms=3000){
    const end=GLib.get_monotonic_time()+ms*1000;
    while(!check()){assert(GLib.get_monotonic_time()<end,message);await delay(15);}
}
export async function runMarquee(extension,root){
    const settings=extension.getSettings(),context=St.ThemeContext.get_for_stage(global.stage);
    const iface=new Gio.Settings({schema_id:'org.gnome.desktop.interface'});
    const animations=iface.get_boolean('enable-animations'),hotCorners=iface.get_boolean('enable-hot-corners'),originalScale=context.scale_factor;
    const saved=settings.get_string('stacks'),popupWidth=settings.get_int('popup-width'),popupHeight=settings.get_int('popup-height'),samples=[];
    let maxGap=0,last=GLib.get_monotonic_time();
    const heartbeat=GLib.timeout_add(GLib.PRIORITY_DEFAULT,16,()=>{const now=GLib.get_monotonic_time();maxGap=Math.max(maxGap,(now-last)/1000);last=now;return GLib.SOURCE_CONTINUE;});
    const pointer=global.stage.context.get_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const hover=async actor=>{const [x,y]=actor.get_transformed_position(),[w,h]=actor.get_transformed_size();pointer.notify_absolute_motion(GLib.get_monotonic_time(),x+w/2,y+h/2);await until(()=>{assert(!actor._destroyed,'hover target destroyed');return actor.hover;},'native hover failed',400);};
    const capture=async name=>{const stream=Gio.File.new_for_path(root+'/'+name).replace(null,false,Gio.FileCreateFlags.NONE,null);try{await new Shell.Screenshot().screenshot(false,stream);}finally{stream.close(null);}};
    try{
        iface.set_boolean('enable-animations',true);
        iface.set_boolean('enable-hot-corners',false);
        settings.set_string('stacks',JSON.stringify([{name:'Downloads',path:root+'/home/Downloads',icon:'folder-download'}]));
        Main.overview.show();
        await until(()=>extension._buttons.some(item=>item._stackButton),'stack fixture missing');await delay(1400);
        for(const scale of [1,2]){
            context.scale_factor=scale;
            settings.set_int('popup-width',400*scale);settings.set_int('popup-height',300*scale);
            await delay(250);
            const button=extension._buttons.find(item=>item._stackButton)._stackButton;
            button._togglePopup();
            await until(()=>button.popup?.grid.get_children().flatMap(row=>row.get_children()).length===4,'popup files missing');
            const items=button.popup.grid.get_children().flatMap(row=>row.get_children());
            await until(()=>items.every(item=>item._filenameMarquee.actor.width>0&&item.mapped),'labels not allocated');await delay(100);
            const long=items.find(item=>item.path.endsWith('oswiadczenie_pierwsze.pdf'));
            const short=items.find(item=>item.path.endsWith('a.txt'));
            const unicode=items.find(item=>item.path.endsWith('żółć_资料_druga.pdf'));
            const marquee=long._filenameMarquee;
            const tileSize=long.get_size();
            const bounds=JSON.stringify(items.map(item=>[...item.get_position(),...item.get_size()]));
            const popupSize=button.popup.get_size();
            assert(marquee.label.clutter_text.get_layout().is_ellipsized(),'long name is not initially ellipsized');
            await capture(`idle-${scale}.png`);
            const start=GLib.get_monotonic_time();await hover(long);
            await until(()=>marquee.actor.hadjustment.value>0,'clipped name never scrolled',400);
            const feedbackMs=(GLib.get_monotonic_time()-start)/1000;
            assert(feedbackMs<400,'marquee feedback exceeded400ms');
            await delay(700);assert(marquee.actor.hadjustment.value>10*scale,'marquee did not advance');
            assert(JSON.stringify(items.map(item=>[...item.get_position(),...item.get_size()]))===bounds,'hover changed grid geometry');
            assert(JSON.stringify(button.popup.get_size())===JSON.stringify(popupSize),'hover resized popup');
            await capture(`scrolling-${scale}.png`);
            const adjustment=marquee.actor.hadjustment;
            await until(()=>Math.abs(adjustment.value-(adjustment.upper-adjustment.page_size))<1,'filename suffix never revealed',8000);
            await capture(`suffix-${scale}.png`);
            await hover(short);await delay(40);
            assert(!marquee._timerId&&!adjustment.get_transition('value')&&adjustment.value===0,'leave did not cancel/reset marquee');
            assert(marquee.label.clutter_text.ellipsize===Pango.EllipsizeMode.END,'leave lost ellipsis');
            await delay(250);
            assert(!short._filenameMarquee._timerId&&!short._filenameMarquee.actor.hadjustment.get_transition('value'),'fitting name animated');
            await hover(unicode);await until(()=>unicode._filenameMarquee.actor.hadjustment.value>0,'Unicode name did not scroll',400);
            assert(unicode.accessible_name==='żółć_资料_druga.pdf','full accessible name lost');
            await hover(short);iface.set_boolean('enable-animations',false);await delay(40);await hover(long);
            assert(marquee._tooltip?.text==='oswiadczenie_pierwsze.pdf','reduced motion lacks full-name tooltip');
            assert(!marquee._timerId&&!adjustment.get_transition('value'),'reduced motion animated');
            await capture(`reduced-motion-${scale}.png`);
            await hover(short);assert(!marquee._tooltip,'tooltip survived pointer leave');
            iface.set_boolean('enable-animations',true);await delay(40);await hover(long);
            button._closePopup();await delay(300);
            assert(!marquee._timerId&&!marquee._tooltip,'popup destruction leaked a timer/tooltip');
            samples.push({scale,feedbackMs,popupSize,tileSize});
        }
        assert(maxGap<400,'Shell heartbeat exceeded400ms');
        return {pass:true,samples,maxGap,shortNameStatic:true,unicode:true,reducedMotion:true,cleanup:true,fixedGrid:true};
    }finally{GLib.source_remove(heartbeat);iface.set_boolean('enable-animations',animations);iface.set_boolean('enable-hot-corners',hotCorners);context.scale_factor=originalScale;settings.set_int('popup-width',popupWidth);settings.set_int('popup-height',popupHeight);settings.set_string('stacks',saved);}
}
