let faithful=true,penFactor=1
const fontsLocal=new Map(),fontKey=s=>String(s||'').normalize('NFC').trim().split(/[\\/]/).pop().toLowerCase().replace(/\.(ttf|otf|shx)$/,'').trim()
function compileDisplay(entries,suppressed=new Set()){
 // The spatial index is complete. Reuse its entries in paint order.
 const main=entries
 if(currentScene){
 for(const kind of ['fills','points','masks','inserts','guides'])for(const o of currentScene[kind]){
 if(!hidden.has(o.l)&&!o.invisible&&!suppressed.has(o.block))main.push({o,kind,bb:o.box})
 }
 const rank=v=>v.kind==='fills'&&v.o.hatch&&hatchMode===3?-1:(v.o.z??Infinity)
 main.sort((a,b)=>rank(a)-rank(b))
 }
 // Batches may share strokes across block instances with identical frozen-layer ancestry.
 const ancestry=[]
 for(const n of currentScene?.instances||[]){
 const parent=ancestry[n.parent]||''
 ancestry.push(parent+'/'+(n.layerHandle||''))
 }
 const overrides=new Map()
 const commands=[],tempBox=bounds()
 let run=null
 let arcs=0,ellipses=0
 for(let index=0;index<main.length;index++){
 const entry=main[index]
 const {o,kind}=entry
 if(kind||o.text){run=null;commands.push(entry);continue}
 const bb=entryBounds(entry,tempBox)
 let pen=currentScene?.styles[o.s]??(o.l==='0'?4:o.l.charCodeAt(0)%4)
 if(studioColors.has(o.l)){
 const key=JSON.stringify([o.l,o.s])
 if(!overrides.has(key))overrides.set(key,{...pen,color:studioColors.get(o.l)})
 pen=overrides.get(key)
 }
 if(!run||ancestry[run.block]!==ancestry[o.block]||run.pen!==pen||run.width!==o.width||run.n>=256||Math.abs(o.p[0]-run.u)+Math.abs(o.p[1]-run.v)>1e6){
 run={pen,block:o.block,width:o.width,u:o.p[0],v:o.p[1],n:0,path:new Path2D(),bb:bounds()}
 commands.push(run)
 }
 grow(run.bb,bb[0],bb[1],bb[2],bb[3]);run.n++
 const a=o.p[0]-run.u,b=o.p[1]-run.v
 // Keep original row indices for editing, history and snapping. Collapse
 // only an intact, contiguous arc in display order to one native path.
 const ellipse=o[ellipsePart]
 if(ellipse&&run.path.addPath&&typeof DOMMatrix!=='undefined'&&ellipse.parts.every((v,j)=>main[index+j]?.o===v&&v.width===o.width&&v.s===o.s)){
 const {p,u,v,a:start,s,parts}=ellipse
 const path=new Path2D()
 path.arc(0,0,1,start,start+s,s<0)
 run.path.addPath(path,new DOMMatrix([...u,...v,p[0]-run.u,p[1]-run.v]))
 const rx=Math.hypot(u[0],v[0])+(o.width||0)/2,ry=Math.hypot(u[1],v[1])+(o.width||0)/2
 grow(run.bb,p[0]-rx,p[1]-ry,p[0]+rx,p[1]+ry)
 run.end=null;index+=parts.length-1;ellipses++
 continue
 }
 const curve=o[arcPart]
 if(curve&&curve.parts[0]===o&&curve.parts.every((v,j)=>main[index+j]?.o===v&&v.width===o.width&&v.s===o.s)){
 const u=curve.p[0],v=curve.p[1],r=curve.r
 if(!run.end||run.end[0]!==a||run.end[1]!==b)run.path.moveTo(a,b)
 run.path.arc(u-run.u,v-run.v,r,curve.start,curve.start+curve.sweep,curve.sweep<0)
 const last=curve.parts.at(-1).q
 run.end=[last[0]-run.u,last[1]-run.v]
 const margin=(o.width||0)/2
 grow(run.bb,last[0]-margin,last[1]-margin,last[0]+margin,last[1]+margin)
 for(const pt of [[u+r,v],[u-r,v],[u,v+r],[u,v-r]])if(withinArc(curve,pt))
 grow(run.bb,pt[0]-margin,pt[1]-margin,pt[0]+margin,pt[1]+margin)
 index+=curve.parts.length-1;arcs++
 continue
 }
 if(o.q){
 if(pen.dash?.length&&o.group==null)run.end=null
 if(!run.end||run.end[0]!==a||run.end[1]!==b)run.path.moveTo(a,b)
 run.end=[o.q[0]-run.u,o.q[1]-run.v];run.path.lineTo(...run.end)
 }else{run.path.moveTo(a+o.r,b);run.path.arc(a,b,o.r,0,tau);run.end=null}
 }
 commands.arcs=arcs;commands.ellipses=ellipses
 // Consecutive ranges preserve painter order, including masks and annotations.
 // Unbounded guides always pass the test.
 const stride=16
 for(let i=0;i<commands.length;i+=stride){
 const area=bounds(),end=Math.min(i+stride,commands.length)
 for(let j=i;j<end;j++){
 const {bb,o,kind}=commands[j]
 if(!bb||kind==='guides'){area[0]=-Infinity;area[1]=-Infinity;area[2]=Infinity;area[3]=Infinity;break}
 if(o?.text){
 const reach=labelReach(o)
 grow(area,o.p[0]-reach,o.p[1]-reach,o.p[0]+reach,o.p[1]+reach)
 }else grow(area,...bb)
 }
 commands[i].range={area,end}
 }
 // Coarse ranges skip whole runs of spatially distant drawing commands.
 // Do not reorder overlapping entities, labels, or wipeouts.
 if(commands.length>=1024){
 for(let i=0;i<commands.length;i+=stride*16){
 const area=bounds(),end=Math.min(i+stride*16,commands.length)
 for(let j=i;j<end;j+=stride)grow(area,...commands[j].range.area)
 commands[i].cluster={area,end}
 }
 }
 return commands
}
// Cache a padded visible command list while the view stays inside its bounds.
// Keep the original draw order. Layer edits and reindexing create a new list.
function visibleCommands(commands,l,d,r,t){
 if(commands.length<128)return commands
 const hit=commands.window
 if(hit&&hit.l<=l&&hit.d<=d&&hit.r>=r&&hit.t>=t)return hit.list
 const dx=(r-l)*.25,dy=(t-d)*.25
 l-=dx;d-=dy;r+=dx;t+=dy
 const list=[]
 for(let i=0;i<commands.length;i++){
 const c=commands[i]
 if(c.cluster&&!intersects(c.cluster.area,l,d,r,t)){i=c.cluster.end-1;continue}
 if(c.range&&!intersects(c.range.area,l,d,r,t)){i=c.range.end-1;continue}
 if(c.o?.text){
 const [x,y]=c.o.p,q=labelReach(c.o)
 if(x+q>=l&&x-q<=r&&y+q>=d&&y-q<=t)list.push(c)
 }else if(!c.bb||c.kind==='guides'||intersects(c.bb,l,d,r,t))list.push(c)
 }
 commands.window={l,d,r,t,list}
 return list
}
function drawDisplay(l,d,r,t){
 const weight=faithful&&stage.classList.contains("dwgModel")?.86:rows.length<200?1.45:Math.min(1.25,.59+.21*Math.log2(1+k*(mainExtent[2]-mainExtent[0])/1000))
 const pens=new Map()
 g.save();g.lineCap='round';g.lineJoin='round'
 for(const item of visibleCommands(display,l,d,r,t)){
 const {o,kind,bb,pen}=item
 if(maskedBlocks?.has(o?o.block:item.block))continue
 if(!o){
 if(!intersects(bb,l,d,r,t))continue
 let spec=pens.get(pen)
 if(spec===undefined){
 if(frozen?.has(pen.handle))spec=null
 else{
 const w=penWidths[pen.weight],dash=pen.dash||[]
 spec={color:pen.color?(useColors?pen.color:inks[(parseInt(pen.handle,16)||0)%5]):inks[pen],
 width:(!penFactor?weight:(w==null?weight:Math.max(.52,w*.0378))*penFactor)/k,
 dash:dash.reduce((a,b)=>a+b,0)*k<1?[]:dash.map(v=>faithful?v:Math.max(v,1.1/k))}
 }
 pens.set(pen,spec)
 }
 if(!spec)continue
 telemetry.submitted+=item.n
 g.save();g.translate(x+item.u*k,y-item.v*k);g.scale(k,-k)
 g.globalAlpha=(pen.alpha??1)*referenceOpacity;g.strokeStyle=spec.color
 g.lineWidth=Math.max(spec.width,item.width||0)
 if(spec.dash.length){g.lineCap=spec.dash.includes(0)?'round':'butt';g.setLineDash(spec.dash)}
 g.stroke(item.path);g.restore()
 continue
 }
 if(!layerVisible(o))continue
 if(!kind){drawLabel(o,item.i,l,d,r,t);continue}
 if(bb&&!intersects(bb,l,d,r,t))continue
 g.save();g.globalAlpha=(currentScene.styles[o.s]?.alpha??1)*referenceOpacity
 if(kind==='guides'){
 let low=o.ray?0:-Infinity,high=Infinity
 for(let [i,mn,mx] of [[0,l,r],[1,d,t]]){
 const u=o.v[i],v=o.p[i]
 if(Math.abs(u)<1e-14){if(v<mn||v>mx)high=-Infinity;continue}
 const a=(mn-v)/u,b=(mx-v)/u
 low=Math.max(low,Math.min(a,b));high=Math.min(high,Math.max(a,b))
 }
 if(high>low){
 g.strokeStyle=currentScene.styles[o.s].color;g.lineWidth=1;g.beginPath()
 g.moveTo(...screen(add(o.p,mul(o.v,low))));g.lineTo(...screen(add(o.p,mul(o.v,high))));g.stroke()
 }
 }
 if(kind==='masks')renderMedia(l,d,r,t,o)
 if(kind==='inserts')renderInserts(o)
 if(kind==='fills')extras(l,d,r,t,o)
 if(kind==='points'&&o.p[0]>=l&&o.p[0]<=r&&o.p[1]>=d&&o.p[1]<=t){
 g.fillStyle=currentScene.styles[o.s].color;const [u,v]=screen(o.p);g.fillRect(u-1,v-1,2,2)
 }
 g.restore()
 }
 g.restore()
}
function labelReach(o){
 return Math.max(o.fitWidth||0,o.h*(o.text.length+2)*Math.max(1,o.widthScale||1)*2)
}
function drawLabel(o,i,l,d,r,t){
 const h=o.h*k
 // Keep small title-block lettering in paper space, even at whole-sheet scale.
 const titleText=paper&&currentScene===paper
 if(h<(faithful?(titleText?.55:.85):3))return
 const reach=labelReach(o)
 if(o.p[0]+reach<l||o.p[0]-reach>r||o.p[1]+reach<d||o.p[1]-reach>t)return
 const face=fontsLocal.get(fontKey(o.face))||fontsLocal.get(fontKey(o.styleName)),big=fontsLocal.get(fontKey(o.big))
 const family=face?.family||big?.family
 const px=faithful?h:Math.max(h,11)
 g.save();g.translate(...screen(o.p));g.rotate(-o.a)
 g.globalAlpha=(currentScene?.styles[o.s]?.alpha??1)*referenceOpacity
 g.fillStyle=i===sel?'#50ffe1':(useColors&&(studioColors.get(o.l)||currentScene?.styles[o.s]?.color))||'#ffe0a6'
 g.strokeStyle=g.fillStyle
 g.scale(o.flipX?-1:1,o.flipY?-1:1)
 if(o.italic)g.transform(1,0,-Math.tan(o.italic),1,0,0)
 const offset=o.align===1||o.align===4 ? .5 : o.align===2?1:0
 if(o.spans?.length&&!face?.shx&&!big?.shx){richLabel(o,px,offset,i===sel);g.restore();return}
 const path=face?.shx||big?.shx?shxGlyphs(o.text,face,big):null
 if(path){
 const w=faithful&&o.fitWidth?o.fitWidth*k:path.width*px*(o.widthScale||1)/100
 g.translate(-w*offset,0);g.scale(w/path.width,-px/100)
 g.lineWidth=Math.max(titleText?.55:.7,Math.min(1.5,px*.06))*100/px;g.stroke(path.path)
 if(path.missing?.length){
 g.scale(1,-1);g.font='130px '+(family?family+',':'')+'AxisPretendard,'+cadFont
 for(const [ch,x] of path.missing)g.fillText(ch,x,0,100)
 }
 }else{
 g.font=(o.bold?'700':'400')+' 100px '+(family?family+',':/^(Pretendard( Variable)?|맑은 고딕|나눔고딕|굴림|돋움|Malgun Gothic)$/i.test(o.face)||/[가-힣]/.test(o.text)?'AxisPretendard,':'')+cadFont
 const m=g.measureText(o.text),sy=px/fontCap(g.font)
 const sx=faithful&&o.fitWidth&&m.width?o.fitWidth*k/m.width:sy*(o.widthScale||1)
 g.scale(sx,sy)
 if(!faithful){g.lineWidth=2/sy;g.strokeStyle='#0b1220';g.strokeText(o.text,-m.width*offset,0)}
 g.fillText(o.text,-m.width*offset,0)
 }
 g.restore()
}
function shxGlyphs(text,face,big){
 const path=new Path2D(),missing=[]
 let drawn=0
 let width=0
 try{
 for(const ch of text){
 if(ch===' '){width+=52;continue}
 const code=ch.codePointAt(0)
 const font=[face?.shx,big?.shx].find(f=>f&&f.hasChar(code))
 const glyph=font?.getLayoutCharShape(code,100)
 if(!glyph){missing.push([ch,width]);width+=code>255?100:64;continue}
 drawn++
 let max=0
 for(let line of glyph.polylines)line.forEach(({x,y},i)=>{
 if(i)path.lineTo(x+width,y);else path.moveTo(x+width,y)
 max=Math.max(max,x)
 })
 width+=glyph.lastPoint?.x>0?glyph.lastPoint.x:max+12
 }
 }catch{return null}
 return width&&drawn?{path,width,missing}:null
}
fontFile.onchange=async()=>{
 const file=fontFile.files[0];fontFile.value=''
 if(!file)return
 try{
 if(file.size>32*1024*1024||!(/\.(shx|ttf|otf)$/i.test(file.name)))throw Error('SHX, TTF, OTF 글꼴을 선택하세요')
 const key=fontKey(prompt('도면의 글꼴 파일명 또는 문자 스타일 이름',fontKey(file.name))||'')
 if(!key)return
 const data=await file.arrayBuffer(),font={name:file.name}
 if(/\.shx$/i.test(file.name))font.shx=new window['shx-parser'].ShxFont(data)
 else{
 font.family='axisLocal'+Date.now()
 font.face=await new FontFace(font.family,data).load();document.fonts.add(font.face)
 }
 const old=fontsLocal.get(key)
 if(old?.face)document.fonts.delete(old.face)
 old?.shx?.release()
 fontsLocal.set(key,font);capCache.clear();dropNavigationMap();freeFrame();dropSheet();draw();say('글꼴 연결 · '+key+' → '+file.name)
 }catch(e){say('글꼴 연결 실패 · '+e.message)}
}

const capCache=new Map()
function fontCap(font){
 if(!capCache.has(font)){
 const prev=g.font;g.font=font
 const h=g.measureText('H').actualBoundingBoxAscent
 g.font=prev
 capCache.set(font,h>=48&&h<=100?h:73)
 }
 return capCache.get(font)
}
