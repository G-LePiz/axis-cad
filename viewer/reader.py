"""Adapt pinned OpenSKP to retain tag boundaries through triangulation and glTF."""
from pathlib import Path

def prepare():
    src=Path('node_modules/openskp/dist/index.mjs').read_text()
    def replace(a,b):
        nonlocal src
        assert src.count(a)==1,a
        src=src.replace(a,b)
    replace('unzipped = unzipSync(zipBytes, { filter: wanted });','unzipped = options?.axisEntries ?? unzipSync(zipBytes, { filter: wanted });')
    replace('const colorKey = `${color.r},','''const axisTag = ctx.axisTags?.get(builder.faces.get(fId)?.layerId) || "";
    const colorKey = `${axisTag.length}:${axisTag}|${color.r},''')
    replace('group = {\n        color,\n        transparency,','group = {\n        axisTag, color,\n        transparency,')
    replace('const faceGroups = buildLocalFaceGroups(d.builder, {\n      resolveMaterial:', 'const faceGroups = buildLocalFaceGroups(d.builder, {\n      axisTags: layerIdToName, resolveMaterial:')
    replace('primitives.push({\n        positions,\n        normals,\n        uvs,\n        indices,\n        backTriangles:', 'primitives.push({\n        axisTag: group.axisTag, positions, normals, uvs, indices,\n        backTriangles:')
    replace('const gltfNode = {};\n    if (node.name)', 'const gltfNode = {extras:{axisGroup:node.ownLayer||""}};\n    if (node.name)')
    replace('material: prim.materialIndex\n      });\n    }\n    if (gltfPrimitives.length', 'material: prim.materialIndex, extras:{axisTag:prim.axisTag}\n      });\n    }\n    if (gltfPrimitives.length')
    # Index a deferred image by identity, without decoding or hashing its pixels.
    replace('let mimeType = sniffImageMime(data);',"""if (data.axisImage) {
      const i=textures.length;
      textures.push({axisImage:data.axisImage});
      indexByObject.set(data,i);
      return i;
    }
    let mimeType = sniffImageMime(data);""")
    replace('function resolveTextureBytes(materialFiles, xmlName, filename, imagePath, pbrPaths = []) {\n  const names = Object.keys(materialFiles);\n  const namesSet = new Set(names);','''const axisMaterialNames = new WeakMap();
function resolveTextureBytes(materialFiles, xmlName, filename, imagePath, pbrPaths = []) {
  let index = axisMaterialNames.get(materialFiles);
  if (!index) {
    const names = Object.keys(materialFiles);
    index = {names, namesSet: new Set(names)};
    axisMaterialNames.set(materialFiles, index);
  }
  const {names,namesSet} = index;''')
    # The small-file path stays synchronous. Share its material/layer handling
    # with a streamed VFF path, excluding annotation scans needing random access.
    replace('const builder = new GeometryBuilder();','const builder = el.axisBuilder ?? new GeometryBuilder();')
    body=src[src.index('function parseToRaw(buffer, options)'):src.index('var FACE_FRONT_TAG =')]
    body=body.replace('function parseToRaw','async function parseStreamedRaw')
    body=body.replace('for (const { index, total, node: el } of iterTopLevelLazy(modelData, 0, modelData.length))','for await (const { index, total, node: el } of axisRecords(options.axisStream,rootBuilder,options))')
    body=body.replace('scanVertexPositions(el, vertexPositions);','')
    body=body.replace('assignVffAnnotations(modelData, vertexPositions, rootBuilder, defsDict, vffDimensions);','')
    body=body.replace('const modelData = contents.modelData;', 'let modelData = contents.modelData;')
    body=body.replace('if (el.tag === "FA01") {','if (el.tag === "FB01") modelData=el.axisStyle; if (el.tag === "FA01") {')
    # The geometry loop uses material IDs and layer tables from model.dat.
    # Wait for archive XML only when resolving those IDs after the loop.
    metadata_start=body.index('  const units =')
    metadata_end=body.index('  const layerIdToName =',metadata_start)
    metadata=body[metadata_start:metadata_end]
    metadata=metadata.replace('readMetaUnits(contents.metaData)', 'readMetaUnits(metaData)')
    metadata=metadata.replace('contents.metaData ?', 'metaData ?')
    body=body[:metadata_start]+'''  const layerHidden = new Map();
  const layerColors = new Map();
'''+body[metadata_end:]
    metadata=metadata.replace('  const layerHidden = /* @__PURE__ */ new Map();\n','').replace('  const layerColors = /* @__PURE__ */ new Map();\n','')
    body=body.replace('  const materialFiles = contents.materialFiles;','')
    body=body.replace('  emitLog(options, "debug", `Parsed ${materialsMap.size} materials, ${styles.length} styles`);','')
    render_start=body.index('  for (const s of styles)')
    body=body[:render_start]+'''  await options.axisReady?.();
  const {materialFiles, metaData} = extractSkpContents(data, options);
'''+metadata+body[render_start:]
    assert 'axisRecords(' in body and 'assignVffAnnotations(' not in body
    src+='\n'+Path('viewer/stream.js').read_text()+'\n'+body+'''
export function axisPalette(scene){return resolveGltfTextures([],scene.gltfMaterials,false).materials}
export async function axisScene(buffer,options){
 const parsed=await parseStreamedRaw(buffer,options)
 options.axisStage('3D 면 조립 중')
 return buildInstancedSceneFromParsed(parsed,options)
}
'''
    Path('out/tagged.mjs').write_text(src)
