// Geometry stays in world coordinates. Each bucket owns its paths, even for
// long segments spanning several cells. Bounds include both ends.
let display=[],arcCenters=[],cacheRows,cacheLayers,tiles=[],texts=[],extent,mainExtent,overview=true
let units=0,meters=false,frameId=0,hover=null
const inks=['#65d8d1','#8ab9ff','#c5a0f6','#ffbc8c','#d1eaff']
function bounds(){return [Infinity,Infinity,-Infinity,-Infinity]}
function grow(b,l,d,r,t){
 b[0]=Math.min(b[0],l);b[1]=Math.min(b[1],d);b[2]=Math.max(b[2],r);b[3]=Math.max(b[3],t)
}
function intersects(b,l,d,r,t){return b[0]<=r&&b[1]<=t&&b[2]>=l&&b[3]>=d}
// For dense drawings derive simple bounds on demand. The supplied buffer
// is temporary and never stored in a display command or a tile.
function entryBounds(e,out){
 if(e.bb)return e.bb
 const {p,q=p,r,width}=e.o,m=r||width/2||0
 out[0]=Math.min(p[0],q[0])-m;out[1]=Math.min(p[1],q[1])-m
 out[2]=Math.max(p[0],q[0])+m;out[3]=Math.max(p[1],q[1])+m
 return out
}
function indexRows(parallel=false){
 let work,originalRows,stats
 const key=JSON.stringify([...hidden])+":"+hatchMode
 if(rows===cacheRows&&key===cacheLayers)return
 tiles=[];texts=[];arcCenters=[];extent=bounds()
 const suppressed=hiddenParents(currentScene)
 const entries=[],compactIndex=rows.length>=180000,scratch=bounds()
 rows.forEach((o,i)=>{
 if(hidden.has(o.l)||o.invisible||suppressed.has(o.block))return
 if(Array.isArray(o.arcCenter)&&o.arcCenter.length===2&&o.arcCenter.every(Number.isFinite))arcCenters.push({p:o.arcCenter,l:o.l})
 const q=o.q||o.p,a=o.p[0],b=o.p[1],u=q[0],v=q[1],r=o.r||o.width/2||0
 let box=[Math.min(a,u)-r,Math.min(b,v)-r,Math.max(a,u)+r,Math.max(b,v)+r]
 if(o.text){
 const w=Math.max(o.fitWidth||0,o.h*o.text.length*(o.widthScale||1))
 const left=o.align===2?-w:o.align===1||o.align===4?-w/2:0
 const bottom=o.flipY?-o.h:0
 for(let corner of [[left,bottom],[left+w,bottom],[left,bottom+o.h],[left+w,bottom+o.h]]){
 if(o.flipX)corner[0]*=-1
 let [s,t]=add(o.p,rot(corner,o.a));grow(box,s,t,s,t)}
 texts.push(box)
 }
 grow(extent,box[0],box[1],box[2],box[3])
 entries.push({o,i,bb:compactIndex&&!o.text?null:box,mx:(a+u)/2,my:(b+v)/2})
 })
 if(currentScene){
 for(let o of currentScene.inserts)for(let [a,b] of [o.p,o.q])grow(extent,a,b,a,b)
 for(let f of currentScene.fills){
 if(!f.box){f.box=bounds();for(let ring of f.loops)for(let [u,v] of ring)grow(f.box,u,v,u,v)}
 if(!hidden.has(f.l))grow(extent,...f.box)
 }
 for(let {p:[u,v],l} of currentScene.points)if(!hidden.has(l))grow(extent,u,v,u,v)
 for(let vp of currentScene.views){
 let {x:a,y:b}=vp.viewportCenter
 grow(extent,a-vp.width/2,b-vp.height/2,a+vp.width/2,b+vp.height/2)
 }
 }
 const restored=restoredGrids.get(rows)
 restoredGrids.delete(rows)
 if(restored?.layerKey===key&&Array.isArray(restored.tiles)){
  tiles=restored.tiles;mainExtent=restored.mainExtent;telemetry.gridHit=true
 }else{
 // Ignore isolated clusters only for framing, never for export or editing.
 mainExtent=extent
 if(entries.length>1000){
 let focus=entries
 for(let key of ['mx','my']){
 let lo=Infinity,hi=-Infinity
 for(let e of focus){lo=Math.min(lo,e[key]);hi=Math.max(hi,e[key])}
 let bins=new Uint32Array(64),bin=e=>Math.min(63,Math.floor((e[key]-lo)*64/(hi-lo||1)))
 for(let e of focus)bins[bin(e)]++
 let empty=0,n=0
 for(let i=0;i<64;i++){
 n+=bins[i];empty=bins[i]?0:empty+1
 if(empty>=10&&n&&n<focus.length&&Math.min(n,focus.length-n)<focus.length*.015){
 let keepLow=n>focus.length/2
 focus=focus.filter(e=>(bin(e)<=i)===keepLow);break}
 }}
 if(focus.length!==entries.length){mainExtent=bounds();for(let e of focus)grow(mainExtent,...entryBounds(e,scratch))}
 }
 originalRows=rows;stats=telemetry
 if(parallel&&entries.length>=40000&&(memoryHint??1024)>=1024&&navigator.hardwareConcurrency>=2){
  work=parallelTiles(entries,mainExtent,compactIndex)
 }
 if(!work)tiles=partitionTiles(entries,mainExtent,compactIndex)
 }
 display=compileDisplay(entries,suppressed)
 if(currentScene===project?.model)telemetry.arcs=display.arcs
 if(work)return work.then(result=>{
  if(originalRows!==rows||telemetry!==stats||key!==JSON.stringify([...hidden])+":"+hatchMode)return
  if(result){tiles=result;stats.gridWorker=true}
  else{
   // compileDisplay extends and sorts entries. Rebuild from the original order.
   cacheRows=null;indexRows();return
  }
  cacheRows=rows;cacheLayers=key
 })
 cacheRows=rows;cacheLayers=key
}
function partitionTiles(entries,mainExtent,compactIndex,packed=false){
 const tiles=[],scratch=bounds()
 const pitch=Math.max(mainExtent[2]-mainExtent[0],mainExtent[3]-mainExtent[1],1e-10)/48
 const map=new Map()
 for(let pos=0;pos<entries.length;pos+=packed?7:1){
 let i,mx,my,box
 if(packed){
  i=entries[pos];mx=entries[pos+1];my=entries[pos+2]
  for(let j=0;j<4;j++)scratch[j]=entries[pos+3+j]
  box=scratch
 }else{
  const entry=entries[pos]
  i=entry.i;mx=entry.mx;my=entry.my;box=entryBounds(entry,scratch)
 }
 const tx=Math.floor((mx-mainExtent[0])/pitch),ty=Math.floor((my-mainExtent[1])/pitch)
 const large=box[2]-box[0]>pitch||box[3]-box[1]>pitch
 const key=tx>=0&&ty>=0&&tx<64&&ty<64?tx+64*ty+(large?4096:0):tx+','+ty+(large?'L':'')
 let tile=map.get(key)
 if(!tile){
 tile={a:mx,b:my,bb:bounds(),indices:[]}
 tiles.push(tile);map.set(key,tile)}
 grow(tile.bb,box[0],box[1],box[2],box[3]);tile.indices.push(i)
 }
 if(compactIndex)for(const tile of tiles)if(tile.indices.length>=256)tile.indices=Uint32Array.from(tile.indices)
 return tiles
}
// Partition in parallel with Path2D compilation. Only transfer bounds,
// not the source model, to keep the worker's memory cost predictable.
function parallelTiles(entries,main,compact){
 let url,worker,timer,done
 const result=new Promise(resolve=>{done=resolve})
 function finish(tiles){
  clearTimeout(timer);worker?.terminate()
  if(url)URL.revokeObjectURL(url)
  done(tiles)
 }
 try{
  const code=[bounds,grow,partitionTiles].map(fn=>fn.toString()).join('\n')+
   '\nonmessage=({data:d})=>{const tiles=partitionTiles(d.coords,d.main,d.compact,true);postMessage(tiles,tiles.filter(t=>t.indices.buffer).map(t=>t.indices.buffer))}'
  url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}))
  worker=new Worker(url)
  worker.onmessage=e=>finish(e.data)
  worker.onerror=e=>{e.preventDefault();finish(null)}
  const coords=new Float64Array(entries.length*7),scratch=bounds()
  let pos=0
  for(const e of entries){
   const box=entryBounds(e,scratch)
   coords[pos++]=e.i;coords[pos++]=e.mx;coords[pos++]=e.my
   for(let j=0;j<4;j++)coords[pos++]=box[j]
  }
  timer=setTimeout(()=>finish(null),15000)
  worker.postMessage({coords,main,compact},[coords.buffer])
  return result
 }catch{finish(null);return null}
}
function nearby([a,b],r,visit){
 indexRows()
 for(let tile of tiles)if(intersects(tile.bb,a-r,b-r,a+r,b+r))
 for(let i of tile.indices)visit(rows[i],i)
}
function paint(nested=false,left=0,top=0,right=W,bottom=H){
 indexRows()
 if(!nested){g.clearRect(0,0,W,H);paintReference()}
 let l=(left-x-4)/k,r=(right-x+4)/k,d=(y-bottom-4)/k,t=(y-top+4)/k
 drawDisplay(l,d,r,t)
 let o=rows[sel]
 if(o&&!o.text){
 g.beginPath();g.strokeStyle='#ffb654';g.lineWidth=2.6
 if(o.q){g.moveTo(...screen(o.p));g.lineTo(...screen(o.q))}
 else g.arc(...screen(o.p),o.r*k,0,2*Math.PI)
 g.stroke()}
}
// Dimension geometry is set in drawing units. Screen mode is an optional
// annotation layout that repositions the label to keep it within the view.
function dimensionText(n){
 const value=number(!units?n:meters?n*units/1000:n*units)
 return value.toLocaleString('ko-KR',{maximumFractionDigits:showDecimals?digits:0})+(!units?' 도면 단위':meters?' m':'')
}
function dimensionObstacles(){
 const occupied=[]
 for(const [l,b,r,t] of texts){
 const box=[x+l*k,y-t*k,x+r*k,y-b*k]
 if(box[3]-box[1]>=3&&intersects(box,0,0,W,H))occupied.push(box)
 }
 return occupied
}
function dimensionFrame(p,q){
 const n=dist(p,q)
 if(!(n>0&&Number.isFinite(n)))return
 // Choose the reading direction once in model space, even for near-vertical edges.
 const reverse=Math.abs(q[0]-p[0])<1e-10*n?p[1]>q[1]:p[0]>q[0]
 const a=screen(reverse?q:p),b=screen(reverse?p:q)
 const span=n*k
 const step=mul(sub(reverse?p:q,reverse?q:p),1/n)
 const u=[step[0],-step[1]],v=[-u[1],u[0]]
 return {a,b,n,u,v,span,sign:reverse?1:-1}
}
// Evaluate a narrow strip on either side of the measured edge, once when
// it is picked. Store occupied cells, not entity counts, so a tessellated
// curve or overlapping block copies cannot dominate the choice of side.
function dimensionClearance(mid,u,v,span,labelWidth,ignore){
 const half=span/2+9,depth=204,step=6,cols=48,rowsPerSide=depth/step
 const grid=new Uint8Array(cols*rowsPerSide*2)
 const center=world(mid),sx=cols/(2*half)
 const rx=(Math.abs(u[0])*half+Math.abs(v[0])*depth)/k
 const ry=(Math.abs(u[1])*half+Math.abs(v[1])*depth)/k
 const l=center[0]-rx,b=center[1]-ry,r=center[0]+rx,t=center[1]+ry
 function mark(a,z){
 const ax=(a[0]-center[0])*k,ay=(center[1]-a[1])*k
 const dx=(z[0]-a[0])*k,dy=(a[1]-z[1])*k
 const p=ax*u[0]+ay*u[1],q=ax*v[0]+ay*v[1],du=dx*u[0]+dy*u[1],dv=dx*v[0]+dy*v[1]
 let lo=0,hi=1
 if(Math.abs(du)<1e-8){if(Math.abs(p)>half)return}
 else{
 const s=-p/du,w=half/Math.abs(du)
 lo=Math.max(lo,s-w);hi=Math.min(hi,s+w)
 }
 if(Math.abs(dv)<1e-8){if(Math.abs(q)>depth)return}
 else{
 const s=-q/dv,w=depth/Math.abs(dv)
 lo=Math.max(lo,s-w);hi=Math.min(hi,s+w)
 }
 if(lo>hi)return
 const n=Math.max(1,Math.ceil((hi-lo)*Math.max(Math.abs(du)*sx,Math.abs(dv)/step)))
 for(let i=0;i<=n;i++){
 const f=lo+(hi-lo)*i/n
 const col=Math.floor((p+f*du+half)*sx),row=Math.floor((q+f*dv+depth)/step)
 if(col>=0&&col<cols&&row>=0&&row<rowsPerSide*2)grid[row*cols+col]=1
 }
 }
 if(ignore?.sheetView){
  const view=ignore.sheetView,origin=sheetToModel(view,center)
  const range=Math.hypot(rx,ry)*view.viewHeight/view.height
  nearby(origin,range,o=>{
   if(o.q)mark(modelToSheet(view,o.p),modelToSheet(view,o.q))
  })
  for(const tile of paperIndex().tiles)if(intersects(tile.bb,l,b,r,t))
   for(const i of tile.indices){const o=paper.rows[i];if(o.q)mark(o.p,o.q)}
 }else for(const tile of tiles){
 if(!intersects(tile.bb,l,b,r,t))continue
 for(const index of tile.indices){
 const o=rows[index]
 if(o.q)mark(o.p,o.q)
 else if(o.r){
 const [a,z]=o.p,h=o.r
 if(a+h<l||a-h>r||z+h<b||z-h>t)continue
 mark([a-h,z],[a+h,z]);mark([a,z-h],[a,z+h])
 }
 }
 }
 // Include previously pinned dimension lines without feeding this record
 // back into its own automatic placement.
 for(const rec of ignore?.sheetView?[]:records){
 if(rec===ignore||!rec.pin||!linearModes.includes(rec.type))continue
 for(let j=1;j<rec.points.length;j++){
 const a=rec.points[j-1],z=rec.points[j],n=dist(a,z)
 const d=rec.offsets?.[j-1]??rec.dimLayout?.segments?.[j-1]?.offset
 if(n&&Number.isFinite(d)){
 const shift=mul([a[1]-z[1],z[0]-a[0]],d/n)
 mark(add(a,shift),add(z,shift))
 }
 }
 }
 const counts=new Uint8Array(2*rowsPerSide),middle=new Uint8Array(counts.length)
 let plus=0,minus=0
 for(let i=0;i<counts.length;i++){
 const distance=(i+.5)*step-depth
 for(let j=0;j<cols;j++)if(grid[i*cols+j]){
 counts[i]++
 if(Math.abs(j+.5-cols/2)<(labelWidth/2+6)*sx+.5)middle[i]++
 }
 // Ignore the thickness and paired outlines of the wall itself.
 if(distance>18)plus+=counts[i]
 if(distance< -18)minus+=counts[i]
 }
 let preferred=0
 if(plus!==minus)preferred=plus>minus?-1:1
 else if(!ignore?.sheetView&&Number.isFinite(mainExtent?.[0])){
 // A simple empty rectangle can have no other geometry in the strip.
 const dx=(mainExtent[0]+mainExtent[2])/2-center[0]
 const dy=center[1]-(mainExtent[1]+mainExtent[3])/2
 const toward=(dx*v[0]+dy*v[1])*k
 if(Math.abs(toward)>1)preferred=toward>0?-1:1
 }
 return (d,size)=>{
 let hits=0,underText=0
 for(let i=0;i<counts.length;i++){
 const y=(i+.5)*step-depth
 if(Math.abs(y-d)<=6)hits+=counts[i]
 if(Math.abs(y-(d-size/2-5))<=size/2+6)underText+=middle[i]
 }
 const side=preferred&&preferred!==Math.sign(d)?Math.min(100,22+Math.abs(plus-minus)*2):0
 return side+Math.min(65,hits*4)+Math.min(140,underText*24)
 }
}
function screenDimensionLayout({a,b,u,v,span,sign},label,occupied,manual,record,saved){
 // Find the visible portion before laying out the number. A long segment
 // may cross the window even when both endpoints are off the screen.
 let lo=0,hi=span
 for(const i of [0,1]){
 const size=i?H:W
 if(Math.abs(u[i])<1e-12){if(a[i]<0||a[i]>size)return;continue}
 const l=-a[i]/u[i],h=(size-a[i])/u[i]
 lo=Math.max(lo,Math.min(l,h));hi=Math.min(hi,Math.max(l,h))
 }
 if(hi<lo)return
 const {size}=dimensionStyle
 g.font='500 '+size+'px AxisPretendard, system-ui, sans-serif'
 const width=Math.min(g.measureText(label).width,Math.max(40,Math.min(W,H)-32))
 const padX=Math.abs(u[0])*width/2+Math.abs(v[0])*(size*.55)+6
 const padY=Math.abs(u[1])*width/2+Math.abs(v[1])*(size*.55)+6
 const center=(lo+hi)/2,mid=add(a,mul(u,center))
 const offset=Math.min(76,Math.min(W,H)*.23)
 // Do the spatial query only when creating/repositioning a record.
 // Screen-size mode reuses its side preference at every zoom.
 const clearance=record?dimensionClearance(mid,u,v,hi-lo,width,record):null
 const side=Math.sign((saved?.offset||0)*sign)
 let best
 const custom=Number.isFinite(manual)?manual*k*sign:null
 const candidates=[offset,offset*.56,offset+size+12,offset+2*(size+12),Math.min(28,offset)].flatMap(d=>[d,-d])
 if(Number.isFinite(custom)&&Math.abs(custom)<Math.hypot(W,H))candidates.unshift(custom)
 for(const d of candidates){
 const base=add(a,mul(v,d)),end=add(b,mul(v,d))
 const loc=add(mid,mul(v,d-size*.5-5))
 const tx=Math.max(padX,Math.min(W-padX,loc[0]))
 const ty=Math.max(padY,Math.min(H-padY,loc[1]))
 const overflow=q=>Math.max(0,8-q[0],q[0]+8-W,8-q[1],q[1]+8-H)
 // Reuse the indexed text bounds, without reading any canvas pixels.
 const clash=d!==custom&&occupied.some(box=>intersects(box,tx-padX,ty-padY,tx+padX,ty+padY))
 const geometry=clearance?clearance(d,size):side&&Math.sign(d)!==side?80:0
 const out=Math.hypot(tx-loc[0],ty-loc[1])+(lo===0?overflow(base):0)+(hi===span?overflow(end):0)
 const cost=out*12+(d===custom?0:geometry+(clash?160:0)+Math.abs(Math.abs(d)-offset)*.16)
 if(!best||cost<best.cost)best={d,tx,ty,cost}
 if(!cost)break
 }
 const {d,tx,ty}=best
 occupied.push([tx-padX,ty-padY,tx+padX,ty+padY])
 const dx=tx-a[0],dy=ty-a[1]
 return {d,localX:dx*u[0]+dy*u[1],localY:dx*v[0]+dy*v[1],width,mid}
}
// Capture the initial layout once, including automatic collision avoidance.
// Offsets are signed in the original point order, as with manually dragged grips.
function captureDimensionLayout(r,previous){
 indexRows()
 const occupied=dimensionObstacles()
 const layout={unit:1/k,segments:[]}
 g.save()
 try{
 for(let i=1;i<r.points.length;i++){
 if(previous && i<r.points.length-1 && previous.segments[i-1]){
 layout.segments.push(previous.segments[i-1]);continue
 }
 const f=dimensionFrame(r.points[i-1],r.points[i])
 const auto=f&&screenDimensionLayout(f,dimensionText(f.n),occupied,null,r)
 if(!auto){layout.segments.push({unit:1/k});continue}
 layout.segments.push({
 unit:1/k,offset:auto.d*f.sign/k,
 along:(auto.localX-f.span/2)/k,
 lift:(auto.localY-auto.d+dimensionStyle.size*.5+5)/k
 })
 }
 }finally{g.restore()}
 r.dimLayout=layout
}
function distanceDimension(p,q,occupied,manual,layout,index,actual){
 const f=dimensionFrame(p,q)
 if(!f)return
 const {a,b,u,v,sign,n}=f
 const {size,width:stroke,color}=dimensionStyle
 const label=dimensionText(actual??n)
 let d,localX,localY,width,mid,scale=1,span=f.span
 g.save()
 if(occupied){
 const box=screenDimensionLayout(f,label,occupied,manual,null,layout?.segments?.[index])
 if(!box){g.restore();return}
 ;({d,localX,localY,width,mid}=box)
 }else{
 // Old projects have no creation zoom. A deterministic fallback based on
 // the segment itself prevents the first opening zoom from changing their layout.
 const saved=layout?.segments?.[index]
 const base=saved?.unit??layout?.unit
 const unit=Number.isFinite(base)&&base>0?base:n/180
 const moved=Number.isFinite(manual)
 const offset=moved?manual:Number.isFinite(saved?.offset)?saved.offset:sign*76*unit
 scale=k*unit
 if(!Number.isFinite(scale)||scale<=0){g.restore();return}
 span=n/unit
 d=offset*sign/unit
 localX=span*.5+(!moved&&Number.isFinite(saved?.along)?saved.along/unit:0)
 localY=d-size*.5-5+(!moved&&Number.isFinite(saved?.lift)?saved.lift/unit:0)
 mid=mul(add(a,b),.5)
 g.font='500 '+size+'px AxisPretendard, system-ui, sans-serif'
 width=g.measureText(label).width
 }
 const handle=add(mid,mul(v,d*scale))
 g.translate(...a);g.rotate(angle(u));g.scale(scale,scale)
 g.textAlign='center';g.textBaseline='middle'
 g.strokeStyle=color;g.lineWidth=stroke;g.lineCap='round';g.setLineDash([])
 g.beginPath();g.moveTo(-11,d);g.lineTo(span+11,d)
 for(const t of [0,span]){
 if(d){g.moveTo(t,Math.sign(d)*3);g.lineTo(t,d+Math.sign(d)*6)}
 g.moveTo(t-6,d+6);g.lineTo(t+6,d-6)
 }
 g.stroke()
 g.fillStyle=color
 for(const t of [0,span]){g.beginPath();g.arc(t,0,1.8,0,2*Math.PI);g.fill()}
 // A fine halo keeps glyphs readable over hatches without a filled badge.
 g.translate(localX,localY)
 g.lineJoin='round';g.lineWidth=3.6;g.strokeStyle='#091426f5'
 g.strokeText(label,0,0,width);g.fillStyle='#fff';g.fillText(label,0,0,width)
 g.restore()
 return handle
}
function overlays(){
 if(hover){
 const [a,b]=screen(hover);g.strokeStyle='#62ffdd';g.lineWidth=2;g.strokeRect(a-6,b-6,12,12)
 }
}
function requestDraw(){
 if(!frameId)frameId=requestAnimationFrame(()=>{frameId=0;draw()})
}
// Reuse one wider, temporary model view during continuous motion. The actual
// canvas remains the pointer target and always receives the exact final frame.
let motionPad=null
function dropMotionPad(){
 if(!motionPad)return
 const el=motionPad.el
 motionPad=null;c.style.opacity=''
 el.remove();el.width=0
}
function canPad(){
 // An enlarged raster can be slower than the original preview in a sparse
 // room, even in a very large file. Use the last exact frame's workload.
 return !paper&&!reference&&!placing&&rows.length>=60000&&telemetry.submitted>=20000&&
 (memoryHint==null||memoryHint>=768)&&W>0&&H>0&&!telemetry.padFailed
}
function buildMotionPad(){
 const start=performance.now()
 const w=W*2,h=H*2
 const budget=Math.min(rasterBudget(),memoryHint!=null&&memoryHint<1536?900000:1800000)
 const density=Math.min(1.25,c.width/W,c.height/H,Math.sqrt(budget/(w*h)))
 if(density<.45)return false
 // Keep the detail image only when it can be used for this gesture.
 if(!navigationReady())freeFrame()
 const el=motionPad?.el||document.createElement('canvas')
 const save=[g,x,y,W,H,telemetry.submitted]
 try{
 if(!motionPad){
 el.width=Math.floor(w*density);el.height=Math.floor(h*density)
 el.style.cssText='position:absolute;pointer-events:none;left:0;top:0;background:none;will-change:transform;transform-origin:0 0;width:'+w+'px;height:'+h+'px'
 }
 const ctx=el.getContext('2d')
 if(!ctx||ctx.isContextLost?.())throw Error('미리보기 캔버스 부족')
 g=ctx;g.setTransform(el.width/w,0,0,el.height/h,0,0)
 x+=W/2;y+=H/2;W=w;H=h;telemetry.submitted=0
 if(!paintNavigationMap())paint()
 // Compute handles and active measurement state in normal screen coordinates.
 ;[,x,y,W,H]=save
 g.save();g.translate(W/2,H/2);modelOverlays();g.restore()
 el.style.transform='translate3d('+(-W/2)+'px,'+(-H/2)+'px,0)'
 if(!motionPad)c.after(el)
 c.style.transform='';c.style.opacity='0'
 motionPad={el,ctx,x,y,k}
 telemetry.padBuilds=(telemetry.padBuilds||0)+1
 telemetry.padPixels=el.width*el.height
 telemetry.padMax=Math.max(telemetry.padMax||0,performance.now()-start)
 return true
 }catch(e){
 telemetry.padFailed=true;dropMotionPad();logIssue('이동 미리보기',e)
 return false
 }finally{[g,x,y,W,H,telemetry.submitted]=save}
}
function padMotion(){
 if(!motionPad){
 const [ox,oy,ok]=lastView,f=k/ok,dx=x-ox*f,dy=y-oy*f
 // Small motions already fit the compositor preview. Avoid even one
 // extra vector pass for a short drag or a small pinch.
 if(Math.max(dx/W,dy/H,1-f-dx/W,1-f-dy/H)<=.075&&f<=1.75){
 c.style.transform='translate3d('+dx+'px,'+dy+'px,0) scale('+f+')'
 return true
 }
 return buildMotionPad()
 }
 const pad=motionPad,f=k/pad.k,dx=x-(pad.x+W/2)*f,dy=y-(pad.y+H/2)*f
 if(pad.ctx.isContextLost?.()){telemetry.padFailed=true;return false}
 if(f>2.2||dx>0||dy>0||dx+2*W*f<W||dy+2*H*f<H)return buildMotionPad()
 pad.el.style.transform='translate3d('+dx+'px,'+dy+'px,0) scale('+f+')'
 telemetry.padReuse=(telemetry.padReuse||0)+1
 return true
}
let lastView=null, settle
function movingView(){
 clearTimeout(settle)
 if(rows.length<3000||!lastView)return requestDraw()
 if(frameId)return
 frameId=requestAnimationFrame(()=>{
 frameId=0
 if(!touches.size||!lastView)return draw()
 if(canPad()&&padMotion()){
 telemetry.previewFrames=(telemetry.previewFrames||0)+1
 clearTimeout(settle);settle=setTimeout(requestDraw,145)
 return
 }
 if(motionPad)return draw()
 const [ox,oy,ok]=lastView,f=k/ok,dx=x-ox*f,dy=y-oy*f
 const gap=Math.max(dx/W,dy/H,1-f-dx/W,1-f-dy/H)
 // While pinching in, the current frame still covers the viewport.
 // Defer expensive vector work until release or a short pause.
 const pinch=touches.size===2&&rows.length>=10000
 // Avoid an indefinitely blurry preview during a slow, continuous pinch.
 const age=performance.now()-(telemetry.vectorAt||0)
 // Refresh at a tighter interval on fast scenes. Bound preview time on slow ones.
 const cost=telemetry.drawMs||0
 const delay=Math.min(220,Math.max(80,cost*3))
 if(gap>.16||f>(pinch?2.4:1.85)||f<.72||(age>delay&&(gap>.045||Math.abs(f-1)>.20)))return draw()
 telemetry.previewFrames=(telemetry.previewFrames||0)+1
 c.style.transform='translate('+dx+'px,'+dy+'px) scale('+f+')'
 clearTimeout(settle);settle=setTimeout(requestDraw,75)
 })
}
function local(e){
 const box=stage.getBoundingClientRect()
 return [e.clientX-box.left,e.clientY-box.top]
}
// Keep the lens near the finger, while the magnified image follows the snapped point.
function lensPosition([u,v],[a,b]){
 const gap=10,pad=5
 const diameter=Math.min(lensSize,W-pad*2,H-pad*2,Math.max(u,W-u,v,H-v)-gap-pad)
 if(diameter<=0)return
 const r=diameter/2,edge=r+pad
 const cx=Math.min(W-edge,Math.max(edge,u)),cy=Math.min(H-edge,Math.max(edge,v))
 const side=u<W/2?1:-1
 const choices=[[cx,v-r-gap],[u+side*(r+gap),cy],[u-side*(r+gap),cy],[cx,v+r+gap]]
 const valid=choices.filter(([x,y])=>x>=edge&&x<=W-edge&&y>=edge&&y<=H-edge)
 const [x,y]=valid.find(([x,y])=>Math.hypot(x-a,y-b)>=r+8)||valid[0]||[cx,cy]
 return {x,y,r,diameter}
}
function lens(p){
 const [a,b]=screen(hover),pos=lensPosition(p,[a,b])
 if(!pos){loupe.hidden=lensLink.hidden=true;return}
 const {x,y,r,diameter}=pos
 const color=({끝점:'#55f5d0',교차점:'#ffda57',중점:'#6caaff','직교 보정':'#ffb66b'})[snapName]||(snapName?'#7cdfff':'#bcc7d5')
 const line=Math.hypot(x-a,y-b)-r
 lensLink.hidden=line<=0
 Object.assign(lensLink.style,{left:a+'px',top:b+'px',width:Math.max(0,line)+'px',borderColor:color,transform:'rotate('+Math.atan2(y-b,x-a)+'rad)'})
 Object.assign(loupe.style,{boxSizing:'border-box',borderColor:color,width:diameter+'px',height:diameter+'px',left:x-r+'px',top:y-r+'px'})
 loupe.hidden=false
 const pixels=Math.ceil(diameter*Math.min(3,devicePixelRatio))
 if(loupe.width!==pixels)loupe.width=loupe.height=pixels
 const l=loupe.getContext('2d'),span=Math.max(1,diameter-4)/lensZoom
 l.setTransform(pixels/216,0,0,pixels/216,0,0)
 l.clearRect(0,0,216,216)
 l.drawImage(c,(a-span/2)*c.width/W,(b-span/2)*c.height/H,span*c.width/W,span*c.height/H,0,0,216,216)
 l.fillStyle='#092635';l.fillRect(35,154,146,34);l.font='bold 19px system-ui';l.fillStyle=color;l.textAlign='center'
 l.fillText((snapName==='끝점'?'꼭짓점 고정':snapName||'자유')+' · '+lensZoom+'×',108,178,140)
 l.strokeStyle=color;l.lineWidth=3;l.strokeRect(98,98,20,20)
}
