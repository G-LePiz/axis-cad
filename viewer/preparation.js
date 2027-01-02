// Keep native preparation tied to the SAF file chosen for this view.
export function prepareSkp(file){
 const device=window.Device
 const token=window.axisFileToken?.(file)
 if(!token||!device?.beginSkpJob)return null
 const id=device.beginSkpJob(token,file.size)
 if(!id)return null
 const requested=new Set()
 const edge=768
 const key=ref=>ref.local+'/'+edge
 const active=()=>device.skpJobActive(id)
 const forget=ref=>{const k=key(ref);device.forgetSkpTexture(id,k);requested.delete(k)}
 function enqueue(ref){
  const k=key(ref)
  if(requested.has(k)&&device.skpTextureSize(id,k)>=0)return true
  if(!device.skpTexture(id,k,ref.local,ref.method,ref.packed,ref.size,ref.crc,ref.at,edge))return false
  requested.add(k)
  return true
 }
 return {
  active,
  notifications:()=>device.skpNotificationsAllowed(),
  askNotifications:()=>device.askSkpNotifications(),
  phase(text,percent=-1,geometry=true){device.skpStage(id,percent,text.slice(0,52),geometry)},
  prefetch(refs){
   if(!active())return
   for(const ref of refs)enqueue(ref)
  },
  async take(ref,limit,live,wait=900){
   if(!live()||!active()||!enqueue(ref))return null
   const k=key(ref),deadline=performance.now()+wait
   let length=device.skpTextureSize(id,k)
   while(length===0&&live()&&active()&&performance.now()<deadline){
    await new Promise(resolve=>setTimeout(resolve,45))
    length=device.skpTextureSize(id,k)
   }
   if(length<=0||length>8*1048576||!live())return null
   try{
    const bytes=new Uint8Array(length)
    for(let at=0;at<length;){
     if(!live())return null
     const chunk=atob(device.skpTexturePart(id,k,at))
     if(!chunk.length||at+chunk.length>length)return null
     for(let i=0;i<chunk.length;i++)bytes[at++]=chunk.charCodeAt(i)
    }
    const blob=new Blob([bytes],{type:'image/webp'})
    const bitmap=await createImageBitmap(blob)
    if(!live()){bitmap.close();return null}
    const scale=limit/Math.max(bitmap.width,bitmap.height)
    if(scale>=1)return bitmap
    try{
     return await createImageBitmap(bitmap,{resizeWidth:Math.max(1,Math.round(bitmap.width*scale)),
      resizeHeight:Math.max(1,Math.round(bitmap.height*scale)),resizeQuality:'high'})
    }finally{bitmap.close()}
   }catch{return null}
   finally{forget(ref)}
  },
  dispose(){device.stopSkpJob(id);requested.clear()}
 }
}
