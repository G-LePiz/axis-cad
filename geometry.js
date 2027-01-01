const tau=2*Math.PI,pt=v=>[v.x,v.y]
// DWG ellipse axes are defined in world coordinates. Project N × major
// into XY before applying the block transform, including reflected normals.
function ellipseBasis(e){
 const axis=e.majorAxisEndPoint||e.end||{x:e.radius,y:0}
 const [u,v]=pt(axis),w=axis.z||0,ratio=e.axisRatio??e.lengthOfMinorAxis??1
 const {x=0,y=0,z=1}=e.extrusionDirection||{}
 const f=ratio/(Math.hypot(x,y,z)||1)
 let a=e.startAngle||0,b=e.endAngle??tau,s=((b-a)%tau+tau)%tau||tau
 if(e.isCCW===0||e.isCCW===false)s=s===tau?-tau:s-tau
 return {u:[u,v],v:[(y*w-z*v)*f,(z*u-x*w)*f],a,s}
}
function ellipsePts(e,basis=ellipseBasis(e)){
 const {u,v,a,s}=basis
 let count=Math.max(6,Math.ceil(Math.abs(s)*16))
 return Array.from({length:count+1},(_,i)=>{
 const t=a+s*i/count,c=Math.cos(t),d=Math.sin(t)
 return [e.center.x+u[0]*c+v[0]*d,e.center.y+u[1]*c+v[1]*d]
 })
}
const ellipsePart=Symbol('ellipse')
function vectorThrough(T,[x,y]){
 const [a,b,c,d]=T.matrix
 return [a*x+c*y,b*x+d*y]
}
function markEllipse(rows,first,T,center,{u,v,a,s}){
 if(rows.length<=first)return
 const curve={p:T(center),u:vectorThrough(T,u),v:vectorThrough(T,v),a,s,parts:rows.slice(first)}
 if(Math.abs(cross(curve.u,curve.v))>1e-12)
 Object.defineProperty(rows[first],ellipsePart,{value:curve})
}
// Pattern offsets are vectors in the drawing's coordinate system. Resolve
// along and across the transformed row; using delta.y alone distorts hatches.
function patternRow(f,T){
 const v=vectorThrough(T,polar(1,f.angle)),offset=vectorThrough(T,pt(f.offset))
 const scale=Math.hypot(...v)||1
 return {origin:T(pt(f.base)),shift:(v[0]*offset[0]+v[1]*offset[1])/scale,
 a:angle(v),spacing:cross(v,offset)/scale,dash:f.dashLengths?.map(n=>n*scale)}
}
// Evaluate each nonzero knot span with homogeneous de Boor interpolation.
function splinePts(e,tolerance=.05){
 const p=e.degree,U=e.knots||[],V=e.controlPoints||[],n=V.length
 if(!Number.isInteger(p)||p<1||p>12||n<=p||U.length<n+p+1)return (e.fitPoints||[]).map(pt)
 const ctrl=V.map((v,i)=>{let w=e.weights?.[i]||v.w||1;return [v.x*w,v.y*w,w]})
 let out=[]
 // One scratch span per spline. Only the returned XY pair escapes.
 const d=new Float64Array((p+1)*3)
 function point(i,u){
 for(let j=0;j<=p;j++){
 const v=ctrl[i-p+j],k=j*3
 d[k]=v[0];d[k+1]=v[1];d[k+2]=v[2]
 }
 for(let r=1;r<=p;r++)for(let j=p;j>=r;j--){
 let start=i-p+j,end=i+j+1-r,f=(u-U[start])/(U[end]-U[start]||1)
 for(let k=3*j;k<3*j+3;k++)d[k]=d[k]*f+(1-f)*d[k-3]
 }
 const k=3*p;return [d[k]/d[k+2],d[k+1]/d[k+2]]
 }
 // Use quarter points as well as the midpoint to detect inflections.
 function refine(i,a,b,q,z,level){
 const mid=(a+b)/2,m=point(i,mid)
 // Parameter speed is not curvature. Retain reversals and inflections.
 const dx=z[0]-q[0],dy=z[1]-q[1],den=dx*dx+dy*dy
 let last=0
 function err(v){
  const t=den?((v[0]-q[0])*dx+(v[1]-q[1])*dy)/den:0
  if(t<last-1e-9||t>1+1e-9)return Infinity
  last=t
  return Math.hypot(q[0]+dx*t-v[0],q[1]+dy*t-v[1])
 }
 if(level<8&&out.length<40000&&(err(point(i,(a+mid)/2))>tolerance||err(m)>tolerance||err(point(i,(mid+b)/2))>tolerance)){
 refine(i,a,mid,q,m,level+1);refine(i,mid,b,m,z,level+1)
 }else out.push(z)
 }
 for(let i=p;i<n;i++)if(U[i+1]>U[i]){
 let a=U[i],b=U[i+1],q=point(i,a),z=point(i,b)
 if(!out.length)out.push(q)
 if(p===1)out.push(z);else refine(i,a,b,q,z,0)
 }
 return out
}
function boundary(b){
 let vs=[]
 if(b.vertices?.length){
 for(let i=0;i<b.vertices.length;i++){
 let v=b.vertices[i],a=pt(v),q=pt(b.vertices[(i+1)%b.vertices.length]),f=v.bulge
 vs.push(a)
 if(f){
 let d=sub(q,a),c=add(mul(add(q,a),.5),mul([-d[1],d[0]],(1-f*f)/(4*f)))
 const count=Math.min(180,Math.max(8,Math.ceil(Math.abs(4*Math.atan(f))*24)))
 for(let j=1;j<count;j++)vs.push(add(c,rot(sub(a,c),4*Math.atan(f)*j/count)))
 }}
 }else for(let e of b.edges||[]){
 let seg=e.type===1?[pt(e.start),pt(e.end)]:e.type===4?splinePts(e):[2,3].includes(e.type)?ellipsePts(e):[]
 if(seg.length&&vs.length&&dist(vs.at(-1),seg[0])>dist(vs.at(-1),seg.at(-1)))seg.reverse()
 for(let v of seg)vs.push(v)
 }
 return vs
}
function rgb(n){return '#'+(n&0xffffff).toString(16).padStart(6,'0')}
function aci(i){
 if(i<10)return ['#ffffff','#ff0000','#ffff00','#00ff00','#00ffff','#0000ff','#ff00ff','#ffffff','#808080','#c0c0c0'][i]
 if(i>=250)return ['#333333','#505050','#696969','#828282','#bebebe','#ffffff'][i-250]||'#ffffff'
 let hue=Math.floor((i-10)/10)/4,level=[255,165,127,76,38][Math.floor(i%10/2)]
 let vals=[5,3,1].map(n=>{let k=(n+hue)%6;return Math.floor(level*(1-(i%2?.5:1)*Math.max(0,Math.min(k,4-k,1))))})
 return rgb(vals[0]*65536+vals[1]*256+vals[2])
}
const penWidths=[0,5,9,13,15,18,20,25,30,35,40,50,53,60,70,80,90,100,106,120,140,158,200,211]
function styleFactory(db,scene){
 let layers=new Map((db.tables.LAYER?.entries||[]).map(l=>[l.name,l]))
 let patterns=new Map((db.tables.LTYPE?.entries||[]).map(t=>[t.name.toUpperCase(),(t.pattern||[]).map(s=>s.elementLength)]))
 let ids=new Map(),resolved=new WeakMap()
 for(let l of layers.values())if(l.off||l.frozen)scene.off.push(l.name)
 return (e,l,parent)=>{
 const prior=resolved.get(e)
 if(prior&&prior.layer===l&&prior.parent===parent)return prior.id
 let layer=layers.get(l)||{},base=scene.styles[parent],ci=e.colorIndex??256
 let color=Number.isFinite(e.color)?rgb(e.color):ci===0?base?.color:ci===256?layer.colorIndex===256?rgb(layer.color):aci(Math.abs(layer.colorIndex||7)):aci(Math.abs(ci))
 if(!color||color==='#000000')color='#ffffff'
 let type=(e.lineType||'BYLAYER').toUpperCase()
 if(type==='BYLAYER')type=(layer.lineType||'Continuous').toUpperCase()
 if(type==='BYBLOCK')type=base?.type||'CONTINUOUS'
 let factor=Math.abs((db.header?.LTSCALE||1)*(e.lineTypeScale||1))
 let weight=e.lineweight===30?(base?.weight??layer.lineweight):e.lineweight===29||e.lineweight==null?layer.lineweight:e.lineweight
 if(weight===31||weight===-3)weight=penWidths.indexOf(db.header?.LWDEFAULT??25)
 if(weight<0)weight=undefined
 const alpha=e.transparencyType===2?Math.max(0,Math.min(1,(e.transparency??255)/255)):e.transparencyType===1?(base?.alpha??1):layer.transparency?layer.transparency/255:1
 let key=[color,type,factor,weight,layer.handle,alpha].join('/')
 if(!ids.has(key)){
 ids.set(key,scene.styles.length)
 scene.styles.push({color,type,weight,alpha,handle:layer.handle,dash:cadLinePattern(patterns.get(type)||[],factor)})
 }
 const id=ids.get(key)
 resolved.set(e,{layer:l,parent,id})
 return id
 }
}
function cadText(text){
 return String(text??'').normalize('NFC').replace(/\\U\+([0-9A-Fa-f]{4})/g,(_,n)=>String.fromCharCode(parseInt(n,16)))
 .replace(/%%d/gi,'°').replace(/%%p/gi,'±').replace(/%%c/gi,'Ø')
 .replace(/\\P/g,'\n').replace(/\\~/g,' ').replace(/\\S([^;]+);/g,(_,s)=>s.replace(/[#^]/g,'/'))
 .replace(/\\[LlOoKk]/g,'').replace(/\\[AaCcFfHhQqTtWwp][^;]*;/g,'').replace(/[{}]/g,'')
}
function addText(e,T,style,out,l,styles){
 if(e.text&&typeof e.text==='object')e={...e,...e.text}
 if(!(e.startPoint||e.insertionPoint||e.position))return
 const pos=pt(e.startPoint||e.insertionPoint||e.position),mt=e.type==='MTEXT'
 const fitted=!mt&&(e.halign===3||e.halign===5)&&e.endPoint&&dist(pos,pt(e.endPoint))>1e-10
 const dir=fitted?angle(sub(pt(e.endPoint),pos)):mt&&e.direction&&Math.hypot(e.direction.x,e.direction.y)>0?Math.atan2(e.direction.y,e.direction.x):e.rotation||0
 const horizontal=sub(T(add(pos,polar(1,dir))),T(pos)),vertical=sub(T(add(pos,polar(1,dir+Math.PI/2))),T(pos))
 const sx=Math.hypot(...horizontal),sy=Math.hypot(...vertical),a=angle(horizontal)
 const raw=String(e.text??e.value??''),fontStyle=styles.get(e.styleName)||{}
 const at=e.attachmentPoint||0,align=at?(at-1)%3:e.halign||0
 let p=T(pos)
 if(!at&&(align||e.valign)&&e.endPoint&&(e.endPoint.x||e.endPoint.y)&&![3,5].includes(align))p=T(pt(e.endPoint))
 const reflected=cross(horizontal,vertical)<0
 const height=e.textHeight||fontStyle.fixedTextHeight||1
 const rich=mt&&/[\\{}]/.test(raw)?mtextLines(raw,height):null
 const lines=rich?rich.map(line=>line.map(s=>s.text).join('')):cadText(raw).split(/\r?\n/)
 const high=rich?rich.reduce((best,line)=>line.reduce((m,s)=>Math.max(m,s.height),best),0)||height:height
 const h=high*sy,leading=mt&&lines.length>1&&e.extentsHeight>high?(e.extentsHeight-high)*sy/(lines.length-1):h*(mt?5/3:1.24)*(e.lineSpacing||1)
 const top=!at&&align===4?-h/2:at?Math.floor((at-1)/3)*.5*(h+leading*(lines.length-1))-h:([0,0,-.5,-1][e.valign||0]||0)*h
 const width=rich?sx/(sy||1):( +raw.match(/\\W([\d.]+);/i)?.[1]||e.xScale||fontStyle.widthFactor||1)*sx/(sy||1)
 const explicit=rich?null:raw.match(/\\[fF]([^|;]+)/)?.[1]
 const face=explicit||fontStyle.font||e.styleName
 const start=out.length
 const single=lines.length===1
 const target=single&&mt&&e.extentsWidth>0?e.extentsWidth*sx:!mt&&[3,5].includes(align)&&e.endPoint?dist(p,T(pt(e.endPoint))):0
 lines.forEach((text,j)=>{
 if(text&&h>0)out.push({spans:rich?.[j].map(s=>({...s,height:s.height/high})),p:add(p,rot([0,(reflected?-1:1)*(top-j*leading)],a)),l,text,h,a,align,styleName:e.styleName,s:style,face,big:fontStyle.bigFont,widthScale:width,fitWidth:target,
 italic:e.obliqueAngle||fontStyle.obliqueAngle||0,bold:/\|b1/i.test(raw),flipX:!!(e.generationFlag&2),flipY:reflected!==!!(e.generationFlag&4)})
 })
 if(styles.pending&&!explicit&&!fontStyle.font&&e.styleName)
 for(let j=start;j<out.length;j++)styles.pending.push(out[j])
}

// Normal uses parity. Outer retains only the first void, Ignore only the shells.
function hatchLoops(loops,style){
 if(![1,2].includes(style)||loops.length<2)return loops
 const boxes=loops.map(v=>{
 const b=bounds()
 for(const [x,y] of v)grow(b,x,y,x,y)
 return b
 })
 return loops.filter((ring,id)=>{
 const [x,y]=ring[0]
 let depth=0
 for(let i=0;i<loops.length;i++){
 if(id===i||!intersects(boxes[i],x,y,x,y))continue
 const v=loops[i]
 let inRing=false
 for(let j=0,n=v.length-1;j<v.length;n=j++){
 const a=v[j],b=v[n]
 if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inRing=!inRing
 }
 if(inRing&&++depth>(style===2?0:1))return false
 }
 return true
 })
}

function cadLinePattern(pattern,scale){
 const out=[]
 for(const n of pattern){
 if(!Number.isFinite(n))return []
 if((n>=0)!==(out.length%2===0))out.push(0)
 out.push(Math.abs(n)*scale)
 }
 if(out.length%2)out.push(0)
 return out
}
