// Parse only the bounded, static WMFC/EMF preview. Never activate OLE.
function emfPreview(hex){
 let src
 if(hex instanceof Uint8Array){if(hex.length>8388608)return null;src=hex}
 else{
 if(typeof hex!=='string'||hex.length>16*1024*1024)return null
 src=new Uint8Array(hex.length>>1)
 for(let i=0;i<src.length;i++)src[i]=parseInt(hex.slice(i*2,i*2+2),16)
 }
 const view=new DataView(src.buffer,src.byteOffset,src.byteLength),u=i=>view.getUint32(i,true)
 let bytes,pos=0
 for(let i=0;i+34<=src.length;i++){
 if(src[i]!==87||u(i)!==0x43464d57)continue
 let n=u(i+22),left=u(i+26),total=u(i+30)
 if(!n||total<88||total>src.length||pos+n+left!==total||i+34+n>src.length)continue
 if(!bytes)bytes=new Uint8Array(total)
 if(total!==bytes.length)return null
 bytes.set(src.subarray(i+34,i+34+n),pos);pos+=n
 if(!left)break
 i+=33+n
 }
 if(!bytes||pos!==bytes.length)return null
 const d=new DataView(bytes.buffer),read=i=>d.getInt32(i,true)
 if(read(0)!==1||read(40)!==0x464d4520||read(48)!==bytes.length)return null
 const w=read(16)-read(8)+1,h=read(20)-read(12)+1
 if(w<1||h<1)return null
 let texts=[],lines=[],last=null,font=11,fonts=new Map(),end=false
 for(let i=0,rec=0;i+8<=pos&&rec++<20000;){
 const type=read(i),n=read(i+4),v=j=>read(i+j)
 if(n<8||n>pos-i)return null
 if(type===14){end=true;break}
 if(type===82&&n>=20)fonts.set(v(8),Math.abs(v(12)))
 if(type===37&&n>=12&&fonts.has(v(8)))font=fonts.get(v(8))
 if(type===27&&n>=16)last=[v(8),v(12)]
 if(type===54&&n>=16&&last){lines.push([...last,v(8),v(12)]);last=[v(8),v(12)]}
 if(type===84&&n>=76){
 let off=v(48),count=v(44)
 if(count>0&&count<4096&&off>=76&&off+2*count<=n&&!(v(52)&16)){
 let text=new TextDecoder('utf-16le').decode(bytes.subarray(i+off,i+off+count*2))
 texts.push({text,a:v(36),b:v(40),width:Math.max(1,v(16)-v(8)+1),height:Math.max(1,Math.min(font||11,h))})
 }}
 i+=n
 }
 return end&&texts.length?{texts,lines,w,h}:null
}
function addMedia(e,T,l,s,scene){
 if(e.type==='WIPEOUT'){
 let w=e.imageSize?.x||1,h=e.imageSize?.y||1
 let edge=e.clipping?e.clippingBoundaryPath:null
 if(!edge?.length)edge=[{x:-.5,y:-.5},{x:w-.5,y:h-.5}]
 if(edge.length===2){let [a,b]=edge;edge=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}]}
 if(edge.length<3)return false
 let ring=edge.map(v=>T(add(pt(e.position),add(mul(pt(e.uPixel),v.x+.5),mul(pt(e.vPixel),h-v.y-.5)))))
 let box=bounds()
 for(let [u,v] of ring)grow(box,u,v,u,v)
 if(!box.every(Number.isFinite))return false
 scene.masks.push({ring,box,l,s});return true
 }
 let image=emfPreview(e.binaryData)
 if(!e.leftUpPoint||!e.rightDownPoint)return false
 let p=T(pt(e.leftUpPoint)),q=T(pt(e.rightDownPoint))
 scene.inserts.push({p,q,l,s,image})
 return !!image
}
function renderMedia(l,d,r,t,object){
 let scene=currentScene
 if(!scene)return
 if(maskOn&&scene.masks.length){
 g.save();g.fillStyle=stage.classList.contains('dwgModel')&&!paper&&!document.body.classList.contains('day')?'#212830':'#0b1220'
 for(let o of [object]){
 if(!layerVisible(o)||!intersects(o.box,l,d,r,t))continue
 g.beginPath()
 o.ring.forEach((v,i)=>{if(!i)g.moveTo(...screen(v));else g.lineTo(...screen(v))})
 g.closePath();g.fill()
 }
 g.restore()
 }
}
function renderInserts(object){
 if(!currentScene)return
 for(let o of [object]){
 if(!layerVisible(o))continue
 let [a,b]=screen(o.p),[u,v]=screen(o.q),w=u-a,h=v-b
 if(w<1||h<1||u<0||a>W||v<0||b>H)continue
 g.save();g.beginPath();g.rect(a,b,w,h);g.clip();g.fillStyle='#edf4fc';g.fillRect(a,b,w,h)
 let m=o.image
 if(m){
 g.translate(a,b);g.scale(w/m.w,h/m.h)
 g.strokeStyle='#48607a';g.lineWidth=.7;g.beginPath()
 for(let [x,y,z,t] of m.lines){g.moveTo(x,y);g.lineTo(z,t)}
 g.stroke();g.fillStyle='#10243a';g.textBaseline='top'
 for(let txt of m.texts){
 g.font='500 '+txt.height+'px '+cadFont
 g.fillText(txt.text,txt.a,txt.b,txt.width+1)
 }
 }else{g.fillStyle='#162434';g.font='12px sans-serif';g.fillText('OLE · 미지원',a+3,b+14)}
 g.restore()
 }
}
let maskOn=true
const cadFont='"Noto Sans KR","Noto Sans CJK KR","Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif'
