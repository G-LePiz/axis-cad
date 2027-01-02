import {packScene} from './direct.js'
import {compact} from './compact.js'
import {axisPalette,axisUnused,axisScene,buildInstancedScene,toInstancedGLB} from '../out/tagged.mjs'
self.onmessage=async({data:{file,textures,available,recovery,fine}})=>{
 try{
 const skp=/\.skp$/i.test(file.name)
 const axisStage=stage=>self.postMessage({stage})
 const defer=skp&&textures&&(file.size>24*1048576||available!=null&&available<1024)
 let part=skp&&(!textures||defer)?await compact(file,axisStage,32*1048576,defer):null
 const axisBudget=available==null?3000000:Math.max(750000,Math.min(6000000,available*1500))
 let axisOmit
 if(recovery&&part?.axisStream){
  axisStage('경량 복구 · 구성요소 참조 확인')
  try{axisOmit=await axisUnused(part.axisStream,axisStage,axisBudget)}
  catch(e){if(e.message!=='ambiguous')throw e}
  part=await compact(file,axisStage,32*1048576,false)
 }
 const data=part?.head||await file.arrayBuffer()
 let hidden=[],pages=[]
 let result=data,missing=0
 if(/\.skp$/i.test(file.name)){
 self.postMessage({stage:'SketchUp 모델 해석 중'})
 const options={axisOmit,includeHidden:false,includeCurveSets:false,axisEntries:part?.entries,axisStream:part?.axisStream,axisStage,axisBudget}
 if(part?.axisStream)axisStage('순차 판독 · 형상 예산 '+axisBudget.toLocaleString()+'개')
 const scene=part?.axisStream?await axisScene(data,options):buildInstancedScene(data,options)
 if(!scene.meshResources.length)throw Error('empty')
 pages=scene.pages||[]
 hidden=Object.keys(scene.layerHidden).filter(t=>scene.layerHidden[t])
 missing=scene.unreadRootEntities||0
 self.postMessage({stage:'면과 재질 준비 중'})
 if(!textures||defer&&part){
 const {direct,transfer,bytes,instances}=packScene(scene,axisPalette(scene),defer?Math.min(fine?96:64,Math.max(4,(available??2048)/(fine?32:48)))*1048576:0)
 if(direct.saved)axisStage("공유 버퍼 절감 "+(direct.saved/1048576).toFixed(2)+" MiB")
 direct.skipped=part?.skipped||0
 axisStage('경량 메시 직접 전송 · '+(bytes/1048576).toFixed(2)+' MiB · 정의 '+direct.resources.length+'개 · 노드 '+instances+'개')
 self.postMessage({direct,missing,hidden,pages,cost:bytes+instances*320+direct.resources.length*256},transfer)
 return
 }
 const bytes=toInstancedGLB(scene,{textures})
 result=bytes.byteLength===bytes.buffer.byteLength?bytes.buffer:bytes.slice().buffer
 }
 const v=new DataView(result)
 if(v.getUint32(0,true)!==0x46546c67||v.getUint32(4,true)!==2||v.getUint32(8,true)!==result.byteLength||v.getUint32(16,true)!==0x4e4f534a)throw Error()
 const json=JSON.parse(new TextDecoder().decode(new Uint8Array(result,20,v.getUint32(12,true))))
 if([...(json.buffers||[]),...(json.images||[])].some(o=>o.uri!=null))throw Error('outside')
 self.postMessage({result,missing,hidden,pages},[result])
 }catch(e){
 const errors=new Map([
 ['complex','형상 처리 예산을 초과했습니다. 다른 도면을 닫거나 모델을 층별로 나눠 주세요.'],
 ['meta','재질과 메타데이터의 압축 해제 합계가 64 MiB를 넘었습니다.'],
 ['record','단일 구조 레코드가 16 MiB를 넘었습니다.'],
 ['nesting','모델의 중첩 깊이 한도를 넘었습니다.'],
 ['zip64','ZIP64 형식은 아직 지원하지 않습니다.'],
 ['ratio','압축 항목의 팽창률이 안전 한도를 넘었습니다.'],
 ['crc','압축 항목의 CRC가 일치하지 않습니다. 파일을 다시 복사하세요.'],
 ['legacy','대형 구형 SKP는 경량 보기를 지원하지 않습니다.'],
 ['archive','압축 구조 또는 모델 레코드의 길이를 확인할 수 없습니다.'],
 ['empty','표시할 3D 면이 없습니다.'],
 ['outside','모든 리소스가 내장된 GLB를 선택하세요.']
 ])
 self.postMessage({recoverable:e.message==="complex"||e instanceof RangeError,error:errors.get(e.message)||(e instanceof RangeError?'모델 처리 중 메모리 또는 배열 크기 한도를 초과했습니다.':'모델을 읽지 못했습니다. 손상 여부와 SKP 버전을 확인하세요.')})
 }
}
