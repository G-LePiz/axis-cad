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
function measureFromSheet(){measureMenu()}
function modelToolFromView(tool,run){
 const views=paper.views.filter(visibleViewport)
 const labels=views.map(v=>'뷰 '+v.viewportId+' 모델 열기')
 menu(tool+' · 모델에서 사용',['모델 전체 열기',...labels,'측정 도구로 돌아가기'],t=>{
  if(t==='측정 도구로 돌아가기')return measureMenu()
  const v=views[labels.indexOf(t)]
  if(v){
   const {cx,cy,width,height}=viewportModel(v)
   const scale=.91*Math.min(W/width,H/height)
   modelView={autoFit:false,overview:false,k:scale,x:-cx*scale,y:cy*scale}
  }else modelView={autoFit:true,overview:false}
  changeSpace(null)
  run()
 },'원본 객체나 도면 단위가 필요한 기능입니다. 이동하면 모델에 기록됩니다.')
}
sheetMeasure.onclick=measureFromSheet
sheetPick.onclick=spaceMenu
sheetHatch.onclick=hatchChoice
sheetReport.onclick=showReport
