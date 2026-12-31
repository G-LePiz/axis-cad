# AXIS CAD

Android 8 이상에서 도면을 오프라인으로 열고 편집할 수 있습니다. DWG와 DXF는 원본을 보존하고 편집한 도면은 사본으로 저장하세요. SKP 및 GLB는 3D 보기용입니다. 편집·측정 결과는 중요한 현장 작업 전에 원본과 대조하세요.

## 설치와 업데이트

[공개 릴리스](https://github.com/G-LePiz/axis-cad/releases/latest)에서 AXIS-CAD로 시작하고 .apk로 끝나는 파일을 받습니다. GitHub 로그인은 필요하지 않습니다. 버전 0.26.2 이하에서는 새 설치 파일을 한 번 직접 받아 기존 앱 위에 설치합니다. 서명이 다르면 기존 앱을 지우지 말고 배포자에게 확인하세요.

0.27.0부터 **보기 → 앱 업데이트**를 누르면 GitHub에서 최신 정식 버전을 확인합니다. 다운로드 전 도면을 저장하세요. 처음에는 Android에서 AXIS CAD의 설치 요청 허용이 필요할 수 있습니다. 다운로드를 마치면 파일 크기, SHA-256, 패키지 이름, 빌드 번호, 버전명, 설치된 앱과 동일한 서명을 확인합니다. 설치는 사용자가 Android에서 승인합니다. 조직 정책이나 기기의 보안 설정에 따라 제한될 수 있습니다.

새 버전 알림은 앱 시작 시와 마지막 확인 시도에서 6시간 이상 지난 뒤 앱에 돌아올 때 확인합니다. **보기 → 업데이트 알림**에서 자동 확인을 끄거나 설치된 버전의 변경 사항을 읽을 수 있습니다. 인터넷 연결이 없어도 도면 작업은 가능합니다. 업데이트 시 GitHub는 통상적인 HTTPS 요청과 접속 IP를 받습니다. 도면, 파일명, 기기 ID, 진단 기록은 전송하지 않습니다.

## SKP 표시 설정

0.28.0에서 SKP를 열면 저장된 선택 장면이 있는 경우 해당 장면의 시점과 태그를 적용합니다. **표시**에서 흰 배경과 윤곽선을 따로 전환할 수 있습니다. 윤곽선은 화면의 깊이와 색 차이로 추정합니다. SketchUp의 개별 선 스타일이나 모든 장면 효과를 그대로 재현하지는 않습니다. 회전·확대 중 해상도를 낮추고 동작이 멈추면 복원합니다.

64 MiB를 넘거나 기기의 메모리 여유가 적은 경우 지원되는 SKP에서 형상을 먼저 표시한 뒤 보이는 재질부터 읽습니다. 이때 JPEG·PNG 이미지는 개별 16 MiB, 최대 24메가픽셀까지 처리하며 메모리에 따라 더 낮은 한도를 적용합니다. 재질 숫자는 현재 보관 중인 이미지 수와 대상 이미지 수입니다. 읽지 못하거나 한도를 넘은 부분은 기본색으로 보일 수 있습니다. 여유 메모리가 192 MiB 미만일 때는 이미지 없이 엽니다.

## 빌드

저장소를 작업 디렉터리 아래 scratch/cad에 체크아웃합니다. JDK 21, Node.js 22, Python 3.12, zip, Android SDK Platform 35, Build Tools 35.0.0이 필요합니다. Eclipse ECJ 3.38.0은 scratch/sdk/ecj.jar에 둡니다. 다운로드 주소와 체크섬은 .github/workflows/android.yml에 있습니다. scratch/cad에서 다음을 실행합니다.

    export TOOLS="$ANDROID_HOME/build-tools/35.0.0"
    export ANDROID_JAR="$ANDROID_HOME/platforms/android-35/android.jar"
    npm ci --ignore-scripts
    python3 -m pip install wasmtime==36.0.0
    python3 build.py
    bash apk.sh --unsigned
    javac --release 8 -d out/tests ReleaseNotice.java ReleaseNoticeTest.java
    java -cp out/tests local.fieldcad.editor.ReleaseNoticeTest

서명 전 결과물은 out/unsigned.apk에 생성됩니다. 개인 빌드는 별도의 키 파일 경로와 비밀번호를 AXIS_KEYSTORE와 AXIS_STORE_PASS 환경 변수로 제공하고 bash apk.sh를 실행합니다. 비밀번호와 키는 저장소에 넣지 마세요. 다른 키로 서명한 빌드에는 공식 업데이트를 설치할 수 없습니다.

## 배포자 안내

1. AndroidManifest.xml의 버전명과 빌드 번호를 올리고 shell.html, metrics.js, spaces.js, viewer/view.js의 표시를 맞춥니다. public-summary.txt의 첫 줄에 버전명과 빌드 번호를 공백으로 구분해 적습니다. 다음 1~3줄에는 새 기능, 개선, 수정 중 하나와 탭, 90자 이하의 공개 문구를 적습니다.
2. 변경 내용을 검토해 커밋하고 기존 키로 빌드합니다. python3 github_release.py로 APK와 서명을 점검하고 ../../shared/axis-update.txt를 생성합니다. node notice143.cjs와 node button141.cjs는 Playwright와 /usr/bin/chromium을 이용한 화면 시험입니다.
3. 로컬 배포는 같은 커밋에 버전명 앞에 v를 붙인 태그를 지정해 GitHub로 푸시한 다음 python3 github_release.py --publish를 실행합니다. GitHub CLI와 릴리스 쓰기 권한이 필요합니다. 공개 APK와 axis-update.txt, 해당 커밋의 소스 ZIP을 같은 정식 릴리스에 게시합니다. 수동 배포도 세 파일을 모두 첨부한 뒤 최신 정식 릴리스로 게시하세요. 이미 게시한 버전은 덮어쓰지 않습니다.
4. GitHub Actions는 기본적으로 서명 전 빌드와 검사만 실행합니다. 선택적 태그 자동 게시에는 별도 보호된 release 환경과 승인자, 서명용 환경 시크릿 AXIS_KEY_BASE64와 AXIS_STORE_PASS, 저장소 변수 AXIS_CI_RELEASE=true가 필요합니다. 키를 외부 서비스에 맡기지 않으려면 기본값을 유지하고 로컬에서 서명하세요.

## 라이선스와 원본 소스

AXIS CAD는 GPL-3.0으로 배포합니다. COPYING을 참조하세요. 배포 태그에서 앱 소스, 빌드 스크립트, 수정 코드와 고정 의존성 목록을 받을 수 있습니다. WebAssembly 변환은 decoder.py, 라이브러리 조정은 build.py와 viewer/reader.py에서 수행합니다.

- [LibreDWG 및 libredwg-web 0.10.4 전체 소스와 빌드 절차](https://github.com/mlightcad/libredwg-web/tree/v0.10.4) · GPL-3.0. 해당 태그의 jsmn 하위 모듈은 [85695f3](https://github.com/zserge/jsmn/tree/85695f3d5903b1cd5b4030efe50db3b4f5f3c928)입니다. git clone --recursive --branch v0.10.4 https://github.com/mlightcad/libredwg-web.git 명령으로 함께 받습니다.
- acad-ts와 shx-parser의 고지는 acad-LICENSE와 shx-LICENSE에 있습니다. OpenSKP, Three.js, fflate, earcut, flatbuffers는 viewer-LICENSES.txt, Pretendard는 pretendard-LICENSE를 참조하세요.
