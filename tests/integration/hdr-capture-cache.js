// Isolated GNOME only: encoded pixels retained by a paint node must survive another capture target.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import Mtk from 'gi://Mtk';
import Shell from 'gi://Shell';
function copy(texture,context){
    const framebuffer=Cogl.Offscreen.new_with_texture(Cogl.Texture2D.new_with_size(context,texture.get_width(),texture.get_height()));
    framebuffer.allocate();framebuffer.orthographic(0,0,texture.get_width(),texture.get_height(),-1,1);
    const pipeline=Cogl.Pipeline.new(context);pipeline.set_layer_texture(0,texture);pipeline.set_layer_filters(0,Cogl.PipelineFilter.NEAREST,Cogl.PipelineFilter.NEAREST);
    framebuffer.draw_textured_rectangle(pipeline,0,0,texture.get_width(),texture.get_height(),0,0,1,1);
    framebuffer.flush();return framebuffer.get_texture();
}
async function save(texture,path){
    const out=Gio.File.new_for_path(path).replace(null,false,Gio.FileCreateFlags.NONE,null);
    try{await new Promise((resolve,reject)=>Shell.Screenshot.composite_to_stream(texture,0,0,-1,-1,1,null,0,0,1,out,(s,r)=>{try{Shell.Screenshot.composite_to_stream_finish(r);resolve();}catch(e){reject(e);}}));}finally{out.close(null);}
    return GdkPixbuf.Pixbuf.new_from_file(path);
}
export async function run({actor,directory,write}){
    const effect=actor.get_effect('rounded-window-corners-sharp');
    if(!effect)throw Error('sharp effect absent');
    const context=global.stage.get_context().get_backend().get_cogl_context();
    const linear=Clutter.ColorStateParams.new(global.stage.get_context(),Clutter.Colorspace.BT2020,Clutter.TransferFunction.LINEAR);
    const sdr=global.stage.get_color_state();
    const framebuffer=Cogl.Offscreen.new_with_texture(Cogl.Texture2D.new_with_size(context,global.stage.width,global.stage.height));framebuffer.allocate();
    const rect=new Mtk.Rectangle({x:0,y:0,width:global.stage.width,height:global.stage.height});
    global.stage.paint_to_framebuffer(framebuffer,rect,1,linear,Clutter.PaintFlag.NO_CURSORS);
    effect._buffers[0].framebuffer.flush();
    const retained=effect._buffers[0].framebuffer.get_texture();
    const before=copy(retained,context);
    global.stage.paint_to_framebuffer(framebuffer,rect,1,sdr,Clutter.PaintFlag.NO_CURSORS);
    effect._buffers[0].framebuffer.flush();
    const after=copy(retained,context);
    const a=await save(before,directory+'/cache-linear-before.png'),b=await save(after,directory+'/cache-linear-after.png');
    const aa=a.get_pixels(),bb=b.get_pixels();let changed=0,maximum=0;
    if(!Array.from(aa).some((v,i)=>i%a.n_channels<3&&v>50))throw Error('blank retained-cache snapshot');
    for(let i=0;i<aa.length;i++){const d=Math.abs(aa[i]-bb[i]);if(d>1)changed++;maximum=Math.max(maximum,d);}
    const result={changed,maximum,buffers:effect._buffers.length};write('hdr-capture-cache.json',result);
    if(changed)throw Error('SDR capture overwrote retained linear-HDR pixels: '+JSON.stringify(result));
}
