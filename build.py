from pathlib import Path
import re
import json
import base64,subprocess
from decoder import compile_decoder
from theme import light_style
p=Path('node_modules/@mlightcad/libredwg-web')
subprocess.run(['node_modules/.bin/esbuild','node_modules/@node-projects/acad-ts/dist/index.js','--bundle','--global-name=CAD','--outfile=cad.js'],check=True)
s=(p/'wasm/libredwg-web.js').read_text().replace('export default createModule;', 'window.createModule=createModule;').replace('import.meta.url',"'https://localhost/'")
assert s.count('wasmExports=instance.exports;')==1
s=s.replace('wasmExports=instance.exports;', 'wasmExports=instance.exports;Module.axisHandler=wasmExports.axisHandler;Module.axisPending=wasmExports.axisPending;')
deps=Path('node_modules/@mlightcad/shx-parser/dist/index.umd.js').read_text()+';'+s+'\n'+(p/'dist/libredwg-web.umd.cjs').read_text()
# Avoid millions of temporary strings when decoding OLE frames.
begin=deps.index('  const uint8ArrayToHexString = (bytes) => {')
end=deps.index('  const decodeOle2FrameCornersFromData',begin)
assert deps[begin:end].strip().endswith('};') and end-begin<400
deps=deps[:begin]+"""
  const axisHex = Array.from({length:256},(_,i)=>i.toString(16).toUpperCase().padStart(2,'0'));
  const uint8ArrayToHexString = bytes => {
    if(bytes instanceof Uint8Array && bytes.toHex)return bytes.toHex().toUpperCase();
    const chunks=[];
    for(let i=0;i<bytes.length;i+=8192){
      const parts=new Array(Math.min(8192,bytes.length-i));
      for(let j=0;j<parts.length;j++)parts[j]=axisHex[bytes[i+j]];
      chunks.push(parts.join(''));
    }
    return chunks.join('');
  };
"""+deps[end:]
# Copy the OLE preview before releasing WASM memory. No hex round-trip.
marker='const dataBytes = libredwg.dwg_entity_ole2frame_get_data(entity);'
assert deps.count(marker)==1
deps=deps.replace(marker+'\n      const binaryData = dataBytes ? uint8ArrayToHexString(dataBytes) : "";',marker+'\n      const binaryData = dataBytes ? new Uint8Array(dataBytes) : "";')
assert 'const binaryData = dataBytes ? new Uint8Array(dataBytes)' in deps
for kind in ['dwg','dxf']:
 token='const result = this.wasmInstance.'+kind+'_read_file(fileName);'
 assert token in deps
 deps=deps.replace(token,token+' this.lastReadCode=result.error;')
# Only materialize fields used by the 2D view. The original file is retained
# verbatim and the independent DWG writer still reads the complete document.
for old,new in [
 ('const xdata = libredwg.dwg_object_entity_get_xdata(entity);','const xdata = undefined;'),
 ('const ownerDictionaryHardId = libredwg.dwg_object_entity_get_xdicobjhandle_object(entity);',''),
 ('ownerDictionaryHardId: idToString(ownerDictionaryHardId.absolute_ref),',''),
 ('const bmpPreviewBinaryData = libredwg.dwg_entity_block_header_get_preview(item);','const bmpPreviewBinaryData = null;')]:
 assert deps.count(old)==1,old
 deps=deps.replace(old,new)
for kind in ['Arc','Circle','Line','LWPolyline']:
 start=deps.index('    convert'+kind+'(entity, commonAttrs) {')
 end=deps.index('\n    }',start)
 part=deps[start:end].replace('const thickness = libredwg.dwg_dynapi_entity_data(entity, "thickness");','').replace('\n        thickness,','')
 if kind=='LWPolyline':
  part=part.replace('const num_points = libredwg.dwg_dynapi_entity_data(entity, "num_points");','const num_points = numberOfVertices;')
 if kind=='Line':
  part=part.replace('const extrusionDirection = libredwg.dwg_dynapi_entity_data(entity, "extrusion");','').replace('\n        extrusionDirection','')
 deps=deps[:start]+part+deps[end:]
app='\n'.join(Path(i+'.js').read_text() for i in ['axis','native','fidelity','recovery','writer','integrity','archive','geometry','special','lettering','preview','metrics','opening','spaces','import','render','measure','precision','reference','review','fastview','dimtools','editplus','site','transfer','studio','workspace','editor','updateNotice'])
app=Path('node_modules/fflate/umd/index.js').read_text()+';\n'+app
summary=Path('public-summary.txt').read_text().strip()
app=app.replace('/*installedSummary*/null',json.dumps(summary,ensure_ascii=True))
shell=Path('shell.html').read_text().replace('/*axis*/',Path('axis.css').read_text())
shell=shell.replace('<script id="cadEngine">',light_style(shell)+'<script id="cadEngine">',1)
Path('../../FieldCAD.html').write_text(shell.replace('/*module*/',deps.replace('</script','<\\/script')).replace('/*cadengine*/',Path('cad.js').read_text().replace('</script','<\\/script')).replace('/*app*/',app).replace('WASMDATA',base64.b64encode(compile_decoder(p/'wasm/libredwg-web.wasm')).decode()))
# Observe just the common object context fields in the locked ACad-ts version.
html=Path('../../FieldCAD.html')
content=html.read_text()
start=content.index('_readUnknownNonGraphicalObject(dxfClass) {')
end=content.index('return template;',start)
content=content[:end]+"globalThis.axisContextReader?.(this,dxfClass,obj);"+content[end:]
font=Path('node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2').read_bytes()
# The page map includes its own entry. Count it in the header before CRC generation.
header='this.fileHeader.sectionAmount = this._localSectionsMaps.length - 1;'
assert content.count(header)==1
content=content.replace(header,header.replace(' - 1',''))
def patch(a,b):
 global content
 assert content.count(a)==1,a
 content=content.replace(a,b)
# Keep the supported version 4 binary payload, excluding the common object
# header, stream flag, owner handle and byte padding. The writer regenerates those.
patch('globalThis.axisContextReader?.(this,dxfClass,obj);',"""
if(this.r2010Plus && /^ACDB_HATCH(VIEW|SCALE)CONTEXTDATA_CLASS$/.test(dxfClass?.dxfName)){
 const r=this._objectReader,h=this._handlesReader,p=r.positionInBits(),q=h.positionInBits();
 try{
 const end=this._objectDataEndInBits-1;
 if(end>p&&end-p<65536&&r.readBitShort()===4){
 r.setPositionInBits(end);
 if(!r.readBit()){
 h.handleReference();if(dxfClass.dxfName.includes("VIEW"))h.handleReference();
 const stop=h.positionInBits(),pad=this._objectInitialPos+8*this._size-stop;
 if(pad>=0&&pad<8){
 const bits=(s,i,n)=>{s.setPositionInBits(i);let str="";while(i++<n)str+=s.readBit()?"1":"0";return str};
 obj.axisPayload=[bits(r,p,end),bits(h,q,stop)];
 Object.defineProperty(obj,"objectType",{value:ObjectType.UNLISTED});
 globalThis.axisPayloadRead?.(obj);
 }
 }
 }
 }catch{}finally{r.setPositionInBits(p);h.setPositionInBits(q)}
}
globalThis.axisContextReader?.(this,dxfClass,obj);
""")
patch('obj instanceof UnknownNonGraphicalObject && !this.keepUnknownNonGraphicalObjects','obj instanceof UnknownNonGraphicalObject && !obj.axisPayload && !this.keepUnknownNonGraphicalObjects')
patch('if (co instanceof UnknownNonGraphicalObject) {','if (co instanceof UnknownNonGraphicalObject && !co.axisPayload) {')
patch('entry instanceof ProxyObject || entry instanceof UnknownNonGraphicalObject','entry instanceof ProxyObject || (entry instanceof UnknownNonGraphicalObject && !entry.axisPayload)')
patch('this._writeCommonNonEntityData(obj);\n      if (obj instanceof AcdbPlaceHolder)', '''this._writeCommonNonEntityData(obj);
      if(obj.axisPayload){
        for(const bit of obj.axisPayload[0])this._writer.writeBit(bit==="1");
        for(const bit of obj.axisPayload[1])this._writer.handleWriter.writeBit(bit==="1");
      } else if (obj instanceof AcdbPlaceHolder)''')
patch('const storage = new CadFileDataStorage();\n      try {','const storage = new CadFileDataStorage(); globalThis.axisStorageStart?.();\n      try {')
patch('this._builder.dataStorage = storage;', '''this._builder.dataStorage = storage;
globalThis.axisStorageRead?.(this._segments,this._reader.stream,storage);''')
patch('if (geometry.length > 0)\n          this._fileHeaderWriter.addSection(DwgSectionDefinition.acDsPrototype,', '''if(this._document.axisStorage)
          this._fileHeaderWriter.addSection(DwgSectionDefinition.acDsPrototype,this._document.axisStorage,true);
        else if (geometry.length > 0)
          this._fileHeaderWriter.addSection(DwgSectionDefinition.acDsPrototype,''')
# The metadata-only pass never builds the second full geometry graph.
# The complete document reader stays in use for editing and verifying saves.
patch('this._readObjects();\n      this._readAuxHeader();', '''this._readObjects();
      if(globalThis.axisStyleIndex?.complete)return globalThis.axisStyleIndex;
      this._readAuxHeader();''')
patch('const sectionReader = new DwgObjectReader(this._fileHeader.acadVersion, this._builder, sreader, objectHandles, handles, this._document.classes);', '''const sectionReader = new DwgObjectReader(this._fileHeader.acadVersion, this._builder, sreader, objectHandles, handles, this._document.classes);
      const index=globalThis.axisStyleIndex;
      if(index && sectionReader.r2010Plus){
        const apps=new Map(),styles=[];
        for(const [handle,offset] of handles){
          const type=sectionReader._getEntityType(offset);
          const name=sectionReader._classes.get(type)?.dxfName;
          if(type!==ObjectType.STYLE&&type!==ObjectType.APPID&&!/^ACDB_HATCH(VIEW|SCALE)CONTEXTDATA_CLASS$/.test(name))continue;
          const t=sectionReader._readObject(type);
          if(!t||t.cadObject.handle!==handle)throw Error('Invalid metadata handle');
          if(type===ObjectType.APPID)apps.set(handle,t.cadObject);
          if(type===ObjectType.STYLE)styles.push(t);
        }
        index.textStyles=styles.map(t=>{
          const extendedData=[];
          for(const [key,records] of t.eDataTemplate){
            if(!apps.has(key))throw Error('Unresolved application');
            extendedData.push([apps.get(key),{records}]);
          }
          return {name:t.cadObject.name,extendedData};
        });
        if(!styles.length)throw Error('Missing text styles');
        index.complete=true;
        return;
      }''')
html.write_text(content.replace('AXISWOFF',base64.b64encode(font).decode()))
# Lazy offline 3D viewer and its dedicated SKP parser worker.
from viewer.reader import prepare
prepare()
def viewer_bundle(name):
    out=Path('out')/(name+'.js')
    subprocess.run(['node_modules/.bin/esbuild','viewer/'+name+'.js','--bundle','--minify','--target=es2022','--outfile='+str(out)],check=True)
    return out.read_text().replace('</script','<\\/script')
three=Path('viewer/view.html').read_text()
three+=light_style(three)
for name,tag in [('worker','reader3'),('view','viewer3')]:
    three+='<script type="text/plain" id="'+tag+'">'+viewer_bundle(name)+'</script>\n'
html.write_text(html.read_text().replace('<script id="cadEngine">',three+'<script id="cadEngine">',1))
Path('viewer-LICENSES.txt').write_text('\n\n'.join(name+'\n'+(Path('node_modules')/name/'LICENSE').read_text() for name in ['openskp','three','fflate','earcut','flatbuffers']))
