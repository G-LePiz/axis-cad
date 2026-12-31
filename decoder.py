"""Build the pinned LibreDWG WebAssembly module with packed AcDs bounds
and dispatch for the AXIS CAD hatch context reader. GPL-3.0."""
from pathlib import Path
import hashlib,subprocess,tempfile

def once(src,key,val):
    if src.count(key)!=1: raise ValueError('Unexpected LibreDWG build: '+key[:50])
    return src.replace(key,val)

def transform(src):
    # Both modern and 2007 streams: compare remaining bytes against
    # 48 + count * 12 using 64-bit arithmetic, including on malformed inputs.
    for pad,parent in [(12,1),(24,8)]:
        sep='\n'+' '*pad
        before=['i32.sub','local.get '+str(parent),'i32.load offset=4544','local.tee 5',
                'i32.const 4','i32.shl','i32.lt_u']
        after=['i32.sub','i64.extend_i32_u',*before[1:4],'i64.extend_i32_u',
               'i64.const 12','i64.mul','i64.const 48','i64.add','i64.lt_u']
        src=once(src,sep.join(before),sep.join(after))

    # Add new functions after the last indexed function. Match only the two
    # exact, NUL-terminated non-entity class names. Stop at the first mismatch.
    functions=''
    for kind in ['VIEW','SCALE']:
        functions+='  (func $axis'+kind+' (param i32) (result i32)\n'
        for i,c in enumerate(('ACDB_HATCH'+kind+'CONTEXTDATA_CLASS\0').encode()):
            functions+=f'    local.get 0 i32.load8_u offset={i} i32.const {c} i32.ne if i32.const 0 return end\n'
        functions+='    i32.const 1)\n'
    functions+='''  (global $pending (export "axisPending") (mut i32) (i32.const 0))
  (global $handler (export "axisHandler") (mut i32) (i32.const 0))
'''
    marker='  (export "memory" (memory 0))'
    src=once(src,marker,functions+marker)
    # At DWG variable class dispatch: retain common non-entity decoding.
    # Only a pure UNHANDLEDCLASS and an installed extension may defer work.
    # Additional decoder errors continue through the original OR accumulator.
    marker='''                        local.get 12
                        i32.const 250635
                        call 1343
                        br_if 0 (;@10;)'''
    return once(src,marker,'''                        global.get $handler
                        local.get 3 i32.const 4 i32.eq i32.and
                        local.get 5 i32.eqz i32.and
                        if
                          local.get 12 call $axisVIEW
                          local.get 12 call $axisSCALE i32.or
                          if
                            global.get $pending i32.const 1 i32.add global.set $pending
                            i32.const 0 local.set 3
                          end
                        end
'''+marker)

def compile_decoder(source):
    blob=source.read_bytes()
    if hashlib.sha256(blob).hexdigest()!='832809c95264a6258ff2896c4967b6eed330cf9c1af2b41b8f93aeb9fccb222b':
        raise ValueError('LibreDWG version mismatch')
    target=Path('out/axis.wasm')
    target.parent.mkdir(exist_ok=True)
    key=hashlib.sha256(Path(__file__).read_bytes()+blob).hexdigest()
    stamp=target.with_suffix('.stamp')
    if not (stamp.exists() and target.exists() and stamp.read_text()==key):
        with tempfile.TemporaryDirectory() as tmp:
            wat=Path(tmp)/'axis.wat'
            subprocess.run(['node_modules/.bin/wasm2wat',source,'-o',wat],check=True)
            wat.write_text(transform(wat.read_text()))
            from wasmtime import wat2wasm
            target.write_bytes(wat2wasm(wat.read_bytes()))
            stamp.write_text(key)
    return target.read_bytes()
if __name__=='__main__':
    compile_decoder(Path('node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm'))
