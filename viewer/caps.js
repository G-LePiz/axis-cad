import * as T from 'three'
// Intersect visible triangles, then triangulate only simple closed contours.
// Work in model-centred metres. Open cuts and ambiguous branches remain empty.
export function sectionCap(meshes,plane){
 const n=plane.normal,u=new T.Vector3(...(n.x?[0,1,0]:[1,0,0])),v=n.clone().cross(u)
 const base=plane.coplanarPoint(new T.Vector3()),vertices=[],border=[],edges=new Map(),adj=new Map()
 const p=[new T.Vector3(),new T.Vector3(),new T.Vector3()],d=[0,0,0]
 let budget=900000
 const key=q=>q.toArray().map(x=>Math.round(x*1e5)).join('/')
 function connect(a,b){
 const x=key(a),y=key(b)
 if(x===y)return
 if(!adj.has(x))adj.set(x,new Set())
 adj.get(x).add(y)
 if(!edges.has(x))edges.set(x,new T.Vector2(a.dot(u),a.dot(v)))
 }
 for(const {o} of meshes){
 if(!o.visible)continue
 const geo=o.geometry,pos=geo.attributes.position,idx=geo.index,count=idx?.count??pos.count
 const world=new T.Matrix4()
 for(let inst=0;inst<(o.isInstancedMesh?o.count:1);inst++){
 if(o.isInstancedMesh){o.getMatrixAt(inst,world);world.premultiply(o.matrixWorld)}
 else world.copy(o.matrixWorld)
 if(!geo.boundingBox)geo.computeBoundingBox()
 if(!plane.intersectsBox(geo.boundingBox.clone().applyMatrix4(world)))continue
 if((budget-=count/3)<0)throw Error('단면 채움 한도 초과 · 일부 태그를 끄세요')
 for(let j=0;j<count;j+=3){
 for(let i=0;i<3;i++){
 p[i].fromBufferAttribute(pos,idx?idx.getX(j+i):j+i).applyMatrix4(world)
 d[i]=plane.distanceToPoint(p[i])
 }
 if((d[0]>=0)===(d[1]>=0)&&(d[0]>=0)===(d[2]>=0))continue
 const hits=[]
 for(let a=0;a<3;a++){
 const b=(a+1)%3
 if((d[a]>=0)!==(d[b]>=0))hits.push(p[a].clone().lerp(p[b],d[a]/(d[a]-d[b])))
 }
 connect(hits[0],hits[1]);connect(hits[1],hits[0])
 if(adj.size>40000)throw Error('단면 경계가 너무 복잡합니다')
 }
 }
 }
 const seen=new Set(),rings=[]
 for(const start of adj.keys()){
 if(seen.has(start))continue
 const ring=[]
 let prev=null,k=start
 while(!seen.has(k)){
 seen.add(k);ring.push(edges.get(k))
 const set=adj.get(k)
 if(set.size!==2){k=null;break}
 const [a,b]=set;prev===a?([prev,k]=[k,b]):([prev,k]=[k,a])
 }
 if(k===start&&ring.length>=3)rings.push({ring,area:Math.abs(T.ShapeUtils.area(ring)),depth:0,holes:[]})
 }
 if(rings.length>1200)throw Error('단면 경계가 너무 많습니다')
 const inside=({x,y},ring)=>{
 let hit=false,a=ring.at(-1)
 for(const b of ring){
 if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)hit=!hit
 a=b
 }
 return hit
 }
 rings.sort((a,b)=>b.area-a.area)
 for(let i=0;i<rings.length;i++){
 const r=rings[i]
 for(let j=i-1;j>=0;j--)if(inside(r.ring[0],rings[j].ring)){
 r.depth=rings[j].depth+1
 if(r.depth%2)rings[j].holes.push(r.ring)
 break
 }
 }
 for(const {ring,holes,depth} of rings){
 if(depth%2)continue
 for(const loop of [ring,...holes])for(let i=0;i<loop.length;i++){
  for(const q of [loop[i],loop[(i+1)%loop.length]]){
   const t=base.clone().addScaledVector(u,q.x).addScaledVector(v,q.y).addScaledVector(n,2e-5)
   border.push(t.x,t.y,t.z)
  }
 }
 const pts=ring.concat(...holes)
 for(const triangle of T.ShapeUtils.triangulateShape(ring,holes))for(const i of triangle){
 const q=pts[i],t=base.clone().addScaledVector(u,q.x).addScaledVector(v,q.y).addScaledVector(n,1e-5)
 vertices.push(t.x,t.y,t.z)
 }
 }
 if(!vertices.length)return null
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
 const cap=new T.Mesh(geometry,new T.MeshBasicMaterial({color:0x686868,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1}))
 const contour=new T.BufferGeometry()
 contour.setAttribute('position',new T.Float32BufferAttribute(border,3))
 const line=new T.LineSegments(contour,new T.LineBasicMaterial({color:0x101010}))
 line.renderOrder=2;cap.add(line)
 return cap
}
