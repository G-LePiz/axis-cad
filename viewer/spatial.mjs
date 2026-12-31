import * as T from 'three'
// The model remains stationary. Only the camera, clipping planes and visibility change.
// The leaves retain the original draw order for coincident faces.
export function meshIndex(meshes){
 const point=new T.Vector3(),inverse=new T.Matrix4(),local=new T.Ray()
 const cache=new WeakMap(),fallback=[],items=[]
 let remaining=32000
 const stats={meshes:meshes.length,blocks:0,queries:0,tested:0,triangles:0}
 function tree(nodes,depth=0){
 if(!nodes.length)return null
 const box=new T.Box3()
 for(const n of nodes)box.union(n.box)
 if(nodes.length<=8||depth>=24)return {box,nodes}
 const span=box.getSize(new T.Vector3())
 const axis=span.x>span.y&&span.x>span.z?'x':span.y>span.z?'y':'z'
 const mid=box.min[axis]+box.max[axis],left=[],right=[]
 for(const n of nodes)(n.box.min[axis]+n.box.max[axis]<mid?left:right).push(n)
 if(!left.length||!right.length){
 const i=nodes.length>>1
 return {box,l:tree(nodes.slice(0,i),depth+1),r:tree(nodes.slice(i),depth+1)}
 }
 return {box,l:tree(left,depth+1),r:tree(right,depth+1)}
 }
 function partitions(g){
 if(cache.has(g))return cache.get(g)
 const pos=g.attributes.position,index=g.index,n=index?.count??pos.count
 const chunk=768,blocks=[]
 if(n>=chunk*8&&Math.ceil(n/chunk)<=remaining){
 for(let start=0;start<n;start+=chunk){
 const end=Math.min(start+chunk,n),box=new T.Box3()
 for(let i=start;i<end;i++)box.expandByPoint(point.fromBufferAttribute(pos,index?index.getX(i):i))
 blocks.push({start,end,box:box.expandByScalar(1e-7)})
 }
 remaining-=blocks.length;stats.blocks+=blocks.length
 }
 const root=tree(blocks);cache.set(g,root);return root
 }
 for(const [order,{o}] of meshes.entries()){
 const g=o.geometry
 if(o.isInstancedMesh||o.isSkinnedMesh||g.morphAttributes.position||!g.attributes.position||items.length>=100000){
 fallback.push({o,order});continue
 }
 if(!g.boundingBox)g.computeBoundingBox()
 const box=g.boundingBox.clone().applyMatrix4(o.matrixWorld).expandByScalar(1e-7)
 if(box.isEmpty())continue
 items.push({o,box,order,blocks:Array.isArray(o.material)?null:partitions(g)})
 }
 const root=tree(items)
 function visit(node,ray,fn,far=Infinity){
 if(!node||!ray.intersectsBox(node.box)||node.box.distanceToPoint(ray.origin)>far)return
 if(node.nodes){
 for(const item of node.nodes)if(ray.intersectsBox(item.box)&&item.box.distanceToPoint(ray.origin)<=far)fn(item)
 }else{visit(node.l,ray,fn,far);visit(node.r,ray,fn,far)}
 }
 function nearest(caster,allowed){
 stats.queries++
 let best=null,rank=Infinity
 function test({o,order,blocks}){
 if(!o.visible)return
 stats.tested++
 const g=o.geometry,{start,count}=g.drawRange
 const scan=()=>{
 stats.triangles+=Math.min(g.drawRange.count,g.index?.count??g.attributes.position.count)/3
 for(const hit of caster.intersectObject(o,false)){
 if(!allowed(hit.point))continue
 if(!best||hit.distance<best.distance||hit.distance===best.distance&&order<rank){best=hit;rank=order}
 break
 }
 }
 if(!blocks||start!==0||count!==Infinity)return scan()
 local.copy(caster.ray).applyMatrix4(inverse.copy(o.matrixWorld).invert())
 try{
 visit(blocks,local,part=>{g.setDrawRange(part.start,part.end-part.start);scan()})
 }finally{g.setDrawRange(start,count)}
 }
 visit(root,caster.ray,test,caster.far)
 for(const item of fallback)test(item)
 return best
 }
 return {nearest,stats,report:()=> '3D 공간 색인 · 메시 '+items.length+'개 · 구간 '+stats.blocks+'개 · 조회 '+stats.queries+'회 · 후보 '+stats.tested+'개'}
}
