"""Prepare or publish the signed application and its matching source."""
from pathlib import Path
import hashlib, os, re, subprocess, sys, unicodedata, zipfile
from xml.etree import ElementTree as ET
repo='G-LePiz/axis-cad'
cert='05bccd9b4700b1f0081b8fd226af8dac5eaf7ff01516b9a602bc8ab5e94dde79'
def run(*args):
    return subprocess.check_output(args,text=True).strip()
def require(ok,reason):
    if not ok: raise SystemExit(reason)
def prepare():
    require(('PIN="'+cert+'"') in Path('UpdateFlow.java').read_text(),'앱의 배포 인증서 설정을 확인하세요')
    attrs=ET.parse('AndroidManifest.xml').getroot().attrib
    ns='{http://schemas.android.com/apk/res/android}'
    version=attrs[ns+'versionName']
    code=attrs[ns+'versionCode']
    require(re.fullmatch(r'\d{1,6}\.\d{1,6}\.\d{1,6}',version) and re.fullmatch(r'[1-9]\d{0,8}',code),'버전 형식 오류')
    folder=Path('../../shared')
    apk=folder/f'AXIS-CAD-{version}.apk'
    header,*lines=Path('public-summary.txt').read_text().splitlines()
    require(header==f'{version} {code}' and 1<=len(lines)<=3,'변경 요약 버전 오류')
    for line in lines:
        require(re.fullmatch(r'(새 기능|수정|개선)\t[^<>\t]{1,90}',line) and all(unicodedata.category(c) not in ('Cc','Cf','Zl','Zp') for c in line.split('\t')[1]),'공개 요약 형식 오류')
    tools=Path(os.environ.get('TOOLS','../sdk/android-15'))
    info=run(tools/'apksigner','verify','--print-certs',apk)
    require(re.findall(r'Signer #\d+ certificate SHA-256 digest: (\w+)', info)==[cert],'기존 서명과 일치하지 않습니다.')
    badging=run(tools/'aapt2','dump','badging',apk)
    require(badging.startswith(f"package: name='local.fieldcad.editor' versionCode='{code}' versionName='{version}'"),'앱 ID 또는 빌드 번호 오류')
    require(all(item in badging for item in ("minSdkVersion:'31'","targetSdkVersion:'37'","compileSdkVersion='37'")),"SDK 설정 오류")
    require(set(re.findall(r"uses-permission[^:]*: name='([^']+)'",badging))=={'android.permission.'+p for p in ['INTERNET','ACCESS_NETWORK_STATE','REQUEST_INSTALL_PACKAGES','MANAGE_EXTERNAL_STORAGE','FOREGROUND_SERVICE','FOREGROUND_SERVICE_DATA_SYNC','POST_NOTIFICATIONS']},'앱 권한 오류')
    with zipfile.ZipFile(apk) as z:
        require(z.read('assets/index.html')==Path('../../FieldCAD.html').read_bytes(),'앱 자산 불일치')
        require(not any(n.lower().endswith(('.dwg','.skp','.jks','.pem','.keystore','.fcad','.dxf','.p12')) for n in z.namelist()),'배포 파일 확인 필요')
    size=apk.stat().st_size
    require(0<size<=128*1024**2,'APK 크기 오류')
    sha=hashlib.sha256(apk.read_bytes()).hexdigest()
    feed=folder/'axis-update.txt'
    feed.write_text('\n'.join([f'{header} {size} {sha}',*lines])+'\n')
    require(feed.stat().st_size<=2048,'요약 크기 오류')
    notes=Path('out/github-notes.md')
    notes.write_text('\n'.join('- '+line.replace('\t',' · ') for line in lines)+f'\n\nAPK SHA-256 \x60{sha}\x60\n\n[GPL-3.0 소스와 빌드 안내](https://github.com/{repo}/tree/v{version})\n')
    print(feed.read_text())
    return version,apk,feed,notes
if __name__=='__main__':
    version,apk,feed,notes=prepare()
    if sys.argv[1:]==['--publish']:
        tag='v'+version
        require(not run('git','status','--porcelain','--untracked-files=no'),'커밋되지 않은 수정이 있습니다.')
        require(run('git','rev-parse','HEAD')==run('git','rev-list','-1',tag),'태그 확인 필요')
        require(run('gh','repo','view',repo,'--json','visibility','--jq','.visibility')=='PUBLIC','공개 저장소 확인 필요')
        source=apk.with_name(apk.stem+'-source.zip')
        run('git','archive','--format=zip','--output='+str(source),tag)
        print(run('gh','release','create',tag,apk,feed,source,'--repo',repo,'--verify-tag','--title','AXIS CAD '+version,'--notes-file',notes,'--latest'))
