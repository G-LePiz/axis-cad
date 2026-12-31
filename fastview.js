// One exact, unscaled base raster for repeated overlays on a stationary view.
// Never bake a selection, a linked reference or a measurement into this layer.
let modelFrame=null,memoryHint=null
function freeFrame(){
 if(modelFrame)modelFrame.canvas.width=0
 modelFrame=null
}
// The fitted model is already rasterized. Keep one bounded, overlay-free
// copy so a gesture can reveal its margins without replaying dense paths.
let navigationMap=null,navigationDetail=null
function dropNavigationMap(){
 if(navigationMap)navigationMap.canvas.width=0
 navigationMap=null;navigationDetail=null;c.style.willChange=''
}
function navigationStyle(){
 return [maskOn,showFills,useColors,faithful,penFactor,hatchMode].join('/')
}
function rememberNavigationMap(){
 // The main canvas is still intact behind the moving layer. Only use it
 // directly when it won't duplicate measurements or other live overlays.
 navigationDetail=null
 if(mode==='이동'&&!active&&!records.some(r=>r.pin)&&!marks&&!reviewMark&&!locator&&
 !multiSet.size&&!siteNotes.length&&!pts.length&&!hover&&sel<0)
 navigationDetail={canvas:c,x,y,k,W,H,display}
 if(navigationMap&&(navigationMap.display!==display||navigationMap.style!==navigationStyle()))dropNavigationMap()
 if(!autoFit||paper||reference||sel>=0||rows.length<60000||telemetry.submitted<20000||
 document.hidden||!c.width||!c.height||memoryHint!=null&&memoryHint<1536)return
 if(navigationMap&&navigationMap.k===k&&navigationMap.x===x&&navigationMap.y===y&&navigationMap.W===W&&navigationMap.H===H)return
 dropNavigationMap()
 const scale=Math.min(1,Math.sqrt(1500000/(c.width*c.height)))
 const canvas=document.createElement('canvas')
 canvas.width=Math.floor(c.width*scale);canvas.height=Math.floor(c.height*scale)
 try{
 const ctx=canvas.getContext('2d')
 if(!ctx||ctx.isContextLost?.())return
 ctx.drawImage(c,0,0,canvas.width,canvas.height)
 c.style.willChange='transform'
 navigationMap={canvas,ctx,display,style:navigationStyle(),x,y,k,W,H}
 }catch{canvas.width=0}
}
function navigationReady(){
 const m=navigationMap
 return m&&m.display===display&&m.style===navigationStyle()&&!m.ctx.isContextLost?.()&&
 sel<0&&!currentScene?.guides?.length&&k/m.k<=12&&(memoryHint==null||memoryHint>=1536)
}
function paintNavigationMap(){
 if(!navigationReady())return false
 const m=navigationMap,f=k/m.k,left=x-m.x*f,top=y-m.y*f
 // The major-area fit may have excluded distant drawings. Do not reuse it
 // where we need unseen content, even inside the overscan region.
 if(Math.max(0,x+extent[0]*k)<left-.01||Math.max(0,y-extent[3]*k)<top-.01||
 Math.min(W,x+extent[2]*k)>left+f*m.W+.01||Math.min(H,y-extent[1]*k)>top+f*m.H+.01)return false
 g.clearRect(0,0,W,H)
 g.drawImage(m.canvas,left,top,f*m.W,f*m.H)
 // Replace the overlapping region with the most recent full-detail base.
 const h=modelFrame||navigationDetail
 if(h&&h.display===display&&h.k&&h.canvas.width){
 const s=k/h.k,a=x-h.x*s,b=y-h.y*s,w=h.W*s,z=h.H*s
 g.clearRect(a,b,w,z);g.drawImage(h.canvas,a,b,w,z)
 }
 telemetry.mapBlits=(telemetry.mapBlits||0)+1
 return true
}
function measureMemory(){
 try{memoryHint=window.Device?.drawingHeadroom?.()??null}catch{memoryHint=null}
}
function rasterBudget(){
 return memoryHint===null?3600000:memoryHint<512?0:memoryHint<1024?1400000:memoryHint<2048?2450000:4100000
}
function modelBase(){
 indexRows()
 if(paper||reference||sel>=0||rows.length<3000||!c.width||!c.height||c.width*c.height>rasterBudget()){
 freeFrame();paint();return
 }
 const key=[x,y,k,W,H,c.width,c.height,maskOn,showFills,useColors,faithful,penFactor].join('/')
 if(modelFrame?.display===display&&key===modelFrame.key){
 g.save();g.resetTransform();g.clearRect(0,0,c.width,c.height)
 g.drawImage(modelFrame.canvas,0,0);g.restore()
 telemetry.submitted=modelFrame.submitted
 telemetry.baseReuse=(telemetry.baseReuse||0)+1
 return
 }
 // Capture only when there may be repeated point or annotation input.
 if(touches.size&&!['dimension','ink','precision'].includes(gesture?.kind)||mode==='이동'&&!active){
 freeFrame();paint();return
 }
 paint()
 let buffer=modelFrame?.canvas
 if(!buffer||buffer.width!==c.width||buffer.height!==c.height){
 freeFrame();buffer=document.createElement('canvas')
 buffer.width=c.width;buffer.height=c.height
 }
 const ctx=buffer.getContext('2d')
 if(!ctx){freeFrame();return}
 ctx.globalCompositeOperation='copy';ctx.drawImage(c,0,0)
 modelFrame={canvas:buffer,display,key,x,y,k,W,H,submitted:telemetry.submitted}
}
function hiddenParents(scene){
 const parents=new Set()
 for(const [id,n] of (scene?.instances||[]).entries()){
 if(n.invisible||hidden.has(n.layer)||parents.has(n.parent))parents.add(id)
 }
 return parents
}
function viewportBlocks(scene){
 const ids=new Set()
 for(const [id,n] of scene.instances.entries()){
 if(ids.has(n.parent)||frozen.has(n.layerHandle))ids.add(id)
 }
 return ids
}
let maskedBlocks=null
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){dropNavigationMap();freeFrame();dropSheet();if(motionPad){dropMotionPad();requestDraw()}}
 else measureMemory()
})
