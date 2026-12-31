// Project a complete ACIS ellipse onto XY using its 3D major vector and normal.
// Partial SAT edges need explicit orientation. Never guess an ambiguous trim.
function ellipseEdges(curve,start,end,sense){
 const [c,n,u]=curve.vectors||[],ratio=curve.ratio
 if(![c,n,u].every(a=>a?.length===3&&a.every(Number.isFinite))||!(ratio>0&&ratio<=1))return null
 const r=Math.hypot(...u),len=Math.hypot(...n)
 const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
 if(!(r>0&&len>0)||Math.abs(dot(n,u))>1e-7*r*len)return null
 const v=n.map((_,i)=>(n[(i+1)%3]*u[(i+2)%3]-n[(i+2)%3]*u[(i+1)%3])*ratio/len)
 const at=t=>c.map((a,i)=>a+u[i]*Math.cos(t)+v[i]*Math.sin(t))
 const parameter=p=>{
 const d=p.map((x,i)=>x-c[i])
 const t=Math.atan2(dot(v,d)/dot(v,v),dot(u,d)/dot(u,u))
 return Math.hypot(...at(t).map((x,i)=>x-p[i]))<=Math.max(1e-8,r*1e-7)?t:NaN
 }
 const a=parameter(start),b=parameter(end),tau=2*Math.PI
 if(!Number.isFinite(a+b))return null
 const closed=start===end
 if(!closed&&(!sense||Math.abs(a-b)<1e-10))return null
 const sweep=closed?tau:((b-a+tau)%tau)-(sense==='reversed'?tau:0)
 const steps=Math.max(4,Math.ceil(Math.abs(sweep)*256/tau)),out=[]
 let p=start.slice(0,2)
 for(let i=1;i<=steps;i++){
 const q=(i===steps?end:at(a+sweep*i/steps)).slice(0,2)
 if(Math.hypot(q[0]-p[0],q[1]-p[1])>1e-9)out.push([p,q])
 p=q
 }
 return out
}
function brepEdges(e,stats={}){
 try{
 const records=[]
 if(typeof e.data==='string'&&e.data.length<=8388608){
 const lines=e.data.trim().split(/\r?\n/)
 const header=lines.shift()
 if(/^400\s/.test(header))lines.splice(0,2)
 else if(!/^106\s/.test(header))return []
 for(const line of lines){
 if(!line.trim())continue
 if(records.length>=100000||!line.trim().endsWith('#'))return []
 const [type,...tokens]=line.trim().split(/\s+/)
 const values=type==='ellipse-curve'?tokens.slice(1,11).map(Number):[]
 records.push({type,vectors:type==='ellipse-curve'?[values.slice(0,3),values.slice(3,6),values.slice(6,9)]:null,ratio:values[9],sense:tokens.find(t=>t==='forward'||t==='reversed'),refs:tokens.filter(t=>/^\$-?\d+$/.test(t)).map(t=>+t.slice(1)),point:type==='point'?tokens.slice(1,4).map(Number):null})
 }
 }else if(e.sabBytes?.length&&e.sabBytes.length<=8388608){
 const src=e.sabBytes instanceof Uint8Array?e.sabBytes:Uint8Array.from(e.sabBytes)
 const dv=new DataView(src.buffer,src.byteOffset,src.byteLength),decoder=new TextDecoder()
 const signature=decoder.decode(src.subarray(0,15)).match(/^(?:ASM BinaryFile4|ACIS BinaryFile)/)
 if(!signature)return []
 let i=signature[0].length+16
 const text=()=>{const n=src[i++];i+=n;return decoder.decode(src.subarray(i-n,i))}
 for(let j=0;j<3;j++){if(src[i++]!==7)return [];text()}
 for(let j=0;j<3;j++){if(src[i++]!==6)return [];i+=8}
 while(i<src.length){
 if(records.length>=100000)return []
 let type='',refs=[],point=null,vectors=[],ratio
 while(src[i]===14){i++;type+=text()+'-'}
 if(src[i++]!==13)return []
 type+=text()
 if(type==='End-of-ACIS-data'||type==='End-of-ASM-data')break
 while(src[i]!==17){
 const tag=src[i++]
 if(tag===12){refs.push(dv.getInt32(i,true));i+=4}
 else if(tag===19||tag===20){
 if(type==='ellipse-curve'&&vectors.length<3)vectors.push([0,8,16].map(k=>dv.getFloat64(i+k,true)))
 if(type==='point'&&tag===19)point=[0,8,16].map(k=>dv.getFloat64(i+k,true))
 i+=24
 }else if(tag===7||tag===13||tag===14)text()
 else if(tag===6){if(type==='ellipse-curve'&&vectors.length===3&&ratio===undefined)ratio=dv.getFloat64(i,true);i+=8}
 else if(tag===4||tag===5)i+=4
 else if(tag===3)i+=2
 else if(tag===2)i++
 else if(![10,11,15,16].includes(tag))return []
 if(refs.length>4096)return []
 }
 i++;records.push({type,refs,point,vectors,ratio})
 }
 }else return []
 if(records.some(r=>r.type==='transform'))return []
 const edges=[]
 for(const r of records)if(r.type==='edge'){
 const deps=r.refs.map(j=>records[j])
 const straight=deps.some(o=>o?.type==='straight-curve')
 const vs=deps.filter(o=>o?.type==='vertex')
 if(vs.length!==2)return []
 const points=vs.map(v=>records[v.refs.at(-1)]?.point)
 if(points.some(p=>p?.length!==3||!p.every(Number.isFinite)))return []
 if(!straight){
 stats.extended=true
 const ellipse=deps.find(o=>o?.type==='ellipse-curve')
 const pieces=ellipse&&ellipseEdges(ellipse,...points,r.sense)
 if(!pieces){stats.omitted=(stats.omitted||0)+1;continue}
 if(edges.length+pieces.length>100000)return []
 edges.push(...pieces)
 stats.curves=(stats.curves||0)+1
 continue
 }
 if(Math.hypot(points[0][0]-points[1][0],points[0][1]-points[1][1])>1e-9)edges.push(points.map(p=>p.slice(0,2)))
 }
 return edges
 }catch{return []}
}
function annotationGeometry(e,line,label,dim){
 if(e.type==='MLINE'){
 const vertices=e.vertices||[]
 if(vertices.length<2||!(e.numberOfLines>0&&e.numberOfLines<=128))return
 for(let j=0;j<e.numberOfLines;j++){
 const pts=vertices.map(v=>{
 const d=v.lines?.[j]?.segmentParams?.[0]
 return Number.isFinite(d)&&v.vertex&&v.miterDirection?add(pt(v.vertex),mul(pt(v.miterDirection),d)):null
 })
 if(pts.some(p=>!p))continue
 for(let i=1;i<pts.length;i++)line(pts[i-1],pts[i])
 if(e.flags&2)line(pts.at(-1),pts[0])
 }
 }else if(e.type==='MULTILEADER'){
 for(const section of e.leaderSections||[]){
 const tail=section.lastLeaderLinePointSet&&section.lastLeaderLinePoint?pt(section.lastLeaderLinePoint):null
 for(const leader of section.leaderLines||[]){
 const pts=(leader.vertices||[]).map(pt)
 if(tail)pts.push(tail)
 for(let j=1;j<pts.length;j++)line(pts[j-1],pts[j])
 if(pts.length>=2&&e.arrowheadSize>0){
 const a=angle(sub(pts[1],pts[0]))
 for(const t of [-.17,.17])line(pts[0],add(pts[0],polar(e.arrowheadSize,a+t)))
 }
 }
 if(tail&&section.doglegVectorSet&&section.doglegVector&&section.doglegLength)line(tail,add(tail,mul(pt(section.doglegVector),section.doglegLength)))
 }
 if(e.hasMText&&e.textContent&&e.textAnchor)label({type:'MTEXT',insertionPoint:e.textAnchor,text:e.textContent,textHeight:e.textHeight,direction:e.textDirection,rotation:e.textRotation,attachmentPoint:e.textAttachmentPoint||1,lineSpacing:e.textLineSpacingFactor})
 }else if(e.type==='TOLERANCE'&&e.insertionPoint&&e.text){
 const h=(dim?.DIMTXT||2.5)*(dim?.DIMSCALE||1),p=pt(e.insertionPoint),a=e.xAxisDirection?angle(pt(e.xAxisDirection)):0
 const pos=(x,y)=>add(p,rot([x,y],a))
 let y=0
 for(const row of e.text.split(/\r?\n/)){
 let x=0
 for(const cell of row.split(/%%v/i)){
 const str=cell.replace(/\{\\Fgdt;r\}/gi,'▱')
 const w=h*Math.max(2,cadText(str).length+.8)
 const q=[pos(x,y),pos(x+w,y),pos(x+w,y-2*h),pos(x,y-2*h)]
 for(let j=0;j<4;j++)line(q[j],q[(j+1)%4])
 const [u,v]=pos(x+.4*h,y-1.5*h)
 if(str)label({type:'MTEXT',insertionPoint:{x:u,y:v},text:str,textHeight:h,rotation:a})
 x+=w
 }
 y-=2*h
 }
 }
}

// Only synthesize a linear dimension when there is no display block.
function fallbackDimension(e,style={},line,label){
 if(!['AcDbAlignedDimension','AcDbRotatedDimension'].includes(e.subclassMarker))return false
 const pts=[e.subDefinitionPoint1,e.subDefinitionPoint2,e.definitionPoint]
 if(!pts.every(v=>v&&Number.isFinite(v.x)&&Number.isFinite(v.y)))return false
 const [a,b,d]=pts.map(pt)
 const theta=e.subclassMarker==='AcDbAlignedDimension'?angle(sub(b,a)):e.rotationAngle||0
 const axis=polar(1,theta)
 const project=q=>add(d,mul(axis,(q[0]-d[0])*axis[0]+(q[1]-d[1])*axis[1]))
 const p=project(a),q=project(b),length=dist(p,q)
 if(!(length>1e-10&&Number.isFinite(length)))return false
 const params={...style}
 const codes={40:'DIMSCALE',41:'DIMASZ',42:'DIMEXO',44:'DIMEXE',140:'DIMTXT',144:'DIMLFAC',271:'DIMDEC'}
 for(const group of e.xdata||[]){
 if(group.appName!=='ACAD'||!Array.isArray(group.value))continue
 const values=group.value
 for(let j=1;j<values.length;j++)if(values[j-1].code===1070&&codes[values[j-1].value]&&Number.isFinite(values[j].value))params[codes[values[j-1].value]]=values[j].value
 }
 const scale=params.DIMSCALE||1,h=(params.DIMTXT||2.5)*scale
 const size=Math.min((params.DIMASZ||2.5)*scale,length/4)
 const witness=(a,p)=>{
 const n=dist(a,p)
 if(!n)return
 const u=mul(sub(p,a),1/n)
 line(add(a,mul(u,Math.min(n,(params.DIMEXO||0)*scale))),add(p,mul(u,(params.DIMEXE||0)*scale)))
 }
 if(!params.DIMSE1)witness(a,p)
 if(!params.DIMSE2)witness(b,q)
 line(p,q)
 for(const [u,v] of [[p,q],[q,p]])for(const sign of [-1,1])line(u,add(u,polar(size,angle(sub(v,u))+.18*sign)))
 if(e.text!==' '){
 const digits=Math.max(0,Math.min(8,params.DIMDEC??2))
 const reading=(length*Math.abs(params.DIMLFAC||1)).toFixed(digits)
 const text=(e.text||params.DIMPOST||'<>').replace(/<>/g,reading)
 const xy=e.textPoint||{x:(p[0]+q[0])/2,y:(p[1]+q[1])/2}
 label({type:'MTEXT',text,position:xy,textHeight:h,attachmentPoint:5,rotation:e.textRotation||theta,styleName:e.styleName})
 }
 return true
}

// Compare only native, unscaled definition coordinates. A user-supplied
// dimension string may be an intentional override, never overwrite it.
function auditLinear(e,scene){
 if(!['AcDbAlignedDimension','AcDbRotatedDimension'].includes(e.subclassMarker))return
 const {subDefinitionPoint1:a,subDefinitionPoint2:b,measurement}=e
 if(!a||!b||!(measurement>0)||!Number.isFinite(measurement))return
 const u=b.x-a.x,v=b.y-a.y,t=e.rotationAngle||0
 const length=e.subclassMarker==='AcDbAlignedDimension'?Math.hypot(u,v):Math.abs(u*Math.cos(t)+v*Math.sin(t))
 if(!Number.isFinite(length))return
 const check=scene.linearAudit??={tested:0,errors:0,overrides:0,details:[]}
 check.tested++
 const mismatch=Math.abs(length-measurement)>Math.max(.001,measurement*1e-7)
 const raw=String(e.text||'').trim()
 const numeric=/^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(raw)
 const different=numeric&&Math.abs(Number(raw.replaceAll(',',''))-measurement)>.5*10**-(raw.split('.')[1]?.length||0)+1e-7
 if(mismatch)check.errors++
 if(different)check.overrides++
 if((mismatch||different)&&check.details.length<20)check.details.push('#'+e.handle+' · 계산 '+length.toFixed(3)+' · 원본 '+measurement.toFixed(3)+(different?' · 표기 '+raw:''))
}
