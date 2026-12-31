// MTEXT groups have lexical scope. Coordinates stay in model units until draw.
function mtextLines(raw,height){
 const lines=[[]],stack=[]
 let state={height,width:1,track:1},buffer=''
 const flush=()=>{if(buffer)lines.at(-1).push({...state,text:buffer});buffer=''}
 const line=()=>{flush();lines.push([])}
 const src=raw.normalize('NFC').replace(/%%d/gi,'°').replace(/%%p/gi,'±').replace(/%%c/gi,'Ø')
 for(let i=0;i<src.length;i++){
 const ch=src[i]
 if(ch==='{'){flush();stack.push({...state});continue}
 if(ch==='}'){flush();state=stack.pop()||state;continue}
 if(ch==='\n'){line();continue}
 if(ch==='\r')continue
 if(ch!=='\\'){buffer+=ch;continue}
 const op=src[++i]||''
 if(op==='P'){line();continue}
 if(op==='~'){buffer+='\u00a0';continue}
 if('\\{}'.includes(op)){buffer+=op;continue}
 if(op==='U'&&/^\+[0-9a-f]{4}/i.test(src.slice(i+1,i+6))){buffer+=String.fromCharCode(parseInt(src.slice(i+2,i+6),16));i+=5;continue}
 if('LlOoKk'.includes(op)){flush();state[op.toUpperCase()]=op===op.toUpperCase();continue}
 if(!'AaCcFfHhQqTtWwpS'.includes(op)){buffer+='\\'+op;continue}
 const end=src.indexOf(';',i+1)
 if(end<0){buffer+='\\'+op;continue}
 flush()
 const val=src.slice(i+1,end),n=parseFloat(val)
 i=end
 if(op==='S'){
 const m=val.match(/^([^#^/]+)([#^/])\s*(.*)$/)
 if(m)lines.at(-1).push({...state,text:m[1]+'/'+m[3],fraction:m.slice(1)})
 else buffer+=val
 }else if(op==='f'||op==='F'){
 state.face=val.split('|')[0];state.bold=/\|b1/i.test(val);state.slant=/\|i1/i.test(val)
 }else if(Number.isFinite(n)){
 if(op==='C')state.color=n>0&&n<256?aci(n):null
 if(op==='c')state.color=rgb((n&255)<<16|n&65280|n>>>16&255)
 if(op==='Q')state.angle=Math.max(-85,Math.min(n,85))*Math.PI/180
 if(op==='H'&&n>0)state.height=Math.min(height*100,n*(/x$/i.test(val)?state.height:1))
 if(op==='W'&&n>0)state.width=Math.min(n,100)
 if(op==='T'&&n>0)state.track=Math.min(n,10)
 }
 }
 flush();return lines
}
function richLabel(o,px,offset,selected){
 const base=g.fillStyle
 let width=0
 const spans=o.spans.map(s=>{
 const face=s.face||o.face,local=fontsLocal.get(fontKey(face))||fontsLocal.get(fontKey(o.styleName))
 const font=(s.slant?'italic ':'')+(s.bold?'700':'400')+' 100px '+(local?.family?local.family+',':/^Pretendard( Variable)?$/i.test(face)||/[가-힣]/.test(s.text)?'AxisPretendard,':'')+cadFont
 g.font=font
 const sx=s.width*(o.widthScale||1),sy=s.height
 const w=s.fraction?Math.max(g.measureText(s.fraction[0]).width,g.measureText(s.fraction[2]).width)*.62+12:g.measureText(s.text).width*s.track
 width+=w*sx*sy
 return {s,font,sx,sy,w}
 })
 if(!width)return
 const scale=px/fontCap(spans[0].font)
 g.scale(faithful&&o.fitWidth?o.fitWidth*k/width:scale,scale)
 g.translate(-width*offset,0)
 for(const {s,font,sx,sy,w} of spans){
 g.save();g.font=font;g.scale(sx*sy,sy)
 if(s.angle)g.transform(1,0,-Math.tan(s.angle),1,0,0)
 g.fillStyle=g.strokeStyle=!selected&&useColors&&s.color||base
 const rule=(y,y2=y)=>{g.beginPath();g.moveTo(0,y);g.lineTo(w,y2);g.lineWidth=4;g.stroke()}
 if(s.fraction){
 const [top,sep,bottom]=s.fraction
 g.save();g.textAlign='center';g.font=font.replace('100px','62px')
 g.fillText(top,w/2,-47);g.fillText(bottom,w/2,12);g.restore()
 if(sep==='/')rule(-37)
 if(sep==='#')rule(-6,-69)
 }else{
 if(s.track!==1&&s.text){
 const chars=Array.from(s.text),delta=w*(1-1/s.track)/chars.length
 if('letterSpacing' in g){g.letterSpacing=delta+'px';g.fillText(s.text,0,0)}
 else{let x=0;for(const ch of chars){g.fillText(ch,x,0);x+=g.measureText(ch).width+delta}}
 }else g.fillText(s.text,0,0)
 }
 if(s.L)rule(10)
 if(s.O)rule(-81)
 if(s.K)rule(-33)
 g.restore();g.translate(w*sx*sy,0)
 }
}
