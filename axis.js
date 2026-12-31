// One bounded raster per sheet for integer device-pixel translations only.
let sheetCache=null
function dropSheet(){
 if(sheetCache)sheetCache.bitmap.width=0
 sheetCache=null
}
function paintSheet(){
 const sx=c.width/W,sy=c.height/H
 const key=[W,H,c.width,c.height,k,maskOn,useColors,showFills,hatchMode,faithful,penFactor,cacheLayers].join('/')
 const hit=sheetCache
 if(hit&&hit.paper===paper&&hit.rows===rows&&hit.key===key){
 const dx=(x-hit.x)*sx,dy=(y-hit.y)*sy
 if(Math.abs(dx)<=hit.padX&&Math.abs(dy)<=hit.padY&&Math.abs(dx-Math.round(dx))<1e-6&&Math.abs(dy-Math.round(dy))<1e-6){
 blitSheet(hit,Math.round(dx),Math.round(dy));telemetry.reused=(telemetry.reused||0)+1;return
 }
 }
 dropSheet()
 // Keep a small offscreen border. Never rescale the bitmap or round a model
 // coordinate. Limit this extra buffer to 12 MiB even on an unfolded device.
 if(c.width*c.height>2450000||rows.length<10000||!c.width||!c.height)return paintLayout()
 const padX=Math.ceil(c.width*.055),padY=Math.ceil(c.height*.055)
 const bitmap=document.createElement('canvas')
 bitmap.width=c.width+padX*2;bitmap.height=c.height+padY*2
 const ctx=bitmap.getContext('2d')
 if(!ctx)return paintLayout()
 ctx.setTransform(sx,0,0,sy,0,0)
 const old=[g,x,y,W,H]
 try{
 g=ctx;x+=padX/sx;y+=padY/sy;W=bitmap.width/sx;H=bitmap.height/sy
 paintLayout()
 }finally{[g,x,y,W,H]=old}
 sheetCache={bitmap,padX,padY,x,y,rows,paper,key}
 blitSheet(sheetCache,0,0)
}
function blitSheet(hit,dx,dy){
 g.save();g.resetTransform();g.clearRect(0,0,c.width,c.height)
 g.drawImage(hit.bitmap,dx-hit.padX,dy-hit.padY);g.restore()
}
// Segment identities prevent a deleted or transformed piece from restoring a whole arc.
const arcPart=Symbol('arc')
function wholeArc(list,i){
 const curve=list[i][arcPart]
 if(!curve)return null
 const offset=curve.parts.indexOf(list[i])
 if(offset<0)return null
 return curve.parts.every((o,j)=>list[i-offset+j]===o)?curve:null
}
function withinArc(curve,q){
 if(!curve)return true
 const theta=angle(sub(q,curve.p)),tau=2*Math.PI
 const turn=((theta-curve.start)*Math.sign(curve.sweep)%tau+tau)%tau
 return turn<=Math.abs(curve.sweep)+1e-9||tau-turn<1e-9
}
let hatchMode=0
function hatchChoice(){
 menu('해치 표시',['기본','옅게','윤곽만','해치를 뒤로'],t=>{
 hatchMode=['기본','옅게','윤곽만','해치를 뒤로'].indexOf(t);showFills=true;cacheRows=null;if(paper)paper.index=null;dropSheet();draw();say('해치 · '+t)
 },'현재 '+['기본','옅게','윤곽만','해치를 뒤로'][hatchMode]+' · 해치의 뷰나 축척 정보를 읽지 못하면 해치를 뒤로 보냅니다. 기본을 누르면 객체 정렬 순서로 돌아갑니다.')
}
function measureFromSheet(){
 if(!paper)return measureMenu()
 const views=paper.views.filter(v=>v.width>0&&v.height>0&&v.viewHeight>0)
 const labels=views.map(v=>'뷰 '+v.viewportId+' 측정')
 menu('측정 위치',['배치에서 거리 측정','배치에서 면적 측정',autoAreaLabel(),'치수 표시','스냅','모델에서 면적 측정','모델 전체',...labels],t=>{
 if(t===autoAreaLabel())return toggleAutoArea()
 if(t==='치수 표시')return dimSettings()
 if(t==='스냅')return snapMenu()
 if(t==='배치에서 면적 측정'){select('배치 면적');return say('같은 뷰 안의 대각선 두 모서리 · 배치 기록 전용')}
 if(t==='배치에서 거리 측정'){
 select('배치 거리');return say('같은 뷰 안에서 두 점을 선택하세요 · 모델 길이 기준')
 }
 if(t==='모델에서 면적 측정'){changeSpace(null);return select('직사각형 면적')}
 const v=views[labels.indexOf(t)]
 if(v){
 const {cx,cy,width,height}=viewportModel(v)
 modelView={autoFit:false,overview:false,k:.91*Math.min(W/width,H/height),x:0,y:0}
 modelView.x=-cx*modelView.k;modelView.y=cy*modelView.k
 }else modelView={autoFit:true,overview:false}
 changeSpace(null)
 measureMenu()
 },'배치 거리는 같은 뷰의 두 점을 모델 좌표로 환산합니다. 다른 측정 도구는 모델에서 이용하세요.')
}
sheetMeasure.onclick=measureFromSheet
sheetPick.onclick=spaceMenu
sheetHatch.onclick=hatchChoice
sheetReport.onclick=showReport
