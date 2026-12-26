# 문서 보기

한글(HWP), 워드, 엑셀, PPT, PDF, HTML을 한 앱에서 보는 안드로이드 문서 뷰어입니다. 거래처에서 받은 문서를 휴대폰으로 보시는 아버지를 위해 만들었습니다.

카카오톡, 내 파일, 메일, 브라우저 등 어느 앱에서 문서를 열어도 이 앱이 연결 프로그램 후보로 뜹니다. 문서는 휴대폰 안에서 열고 고칩니다. AI에게 고쳐 달라고 부탁할 때만, 넣어 둔 키의 회사(OpenAI, Claude, Upstage 가운데 하나)로 문서의 글을 보냅니다.

## 지원 형식

| 형식 | 확장자 | 렌더러 |
| --- | --- | --- |
| 한글 | `.hwp`, `.hwpx` | [rhwp](https://github.com/edwardkim/rhwp). Rust 코드를 WASM으로 빌드한 것 |
| PDF | `.pdf` | [pdf.js](https://github.com/mozilla/pdf.js) |
| 워드 | `.docx` | [docx-preview](https://github.com/VolodymyrBaydalka/docxjs) |
| 엑셀 | `.xlsx` | 서식은 [ExcelJS](https://github.com/exceljs/exceljs), 값과 표시 형식은 [SheetJS](https://sheetjs.com) |
| 엑셀 97-2003 | `.xls` | 직접 만든 변환기로 xlsx 사본을 만들어 엑셀과 같은 방법으로 그림 |
| PPT | `.pptx` | [pptx-preview](https://www.npmjs.com/package/pptx-preview), EMF 그림은 [emf-converter](https://www.npmjs.com/package/emf-converter) |
| HTML | `.html`, `.htm` | 안드로이드 WebView. 인터넷 권한을 뺀 별도 프로세스에서 엶 |

`.hwpx`는 rhwp에 연결해 두었지만 실제 샘플이 없어서, 한컴으로 만든 시험 문서 하나로만 열어 봤습니다. 워드 97-2003 형식(`.doc`)과 PowerPoint 97-2003 형식(`.ppt`)은 열지 못합니다. 암호가 걸린 문서도 열지 못하고, 암호 때문이라고 알려 줍니다. HTML은 인터넷이 막히는지 확인된 휴대폰에서만 열립니다. 안드로이드 11부터 될 것으로 보지만, 확인한 것은 안드로이드 17 에뮬레이터 하나입니다.

## 기능

- **연결 프로그램.** 위 표의 파일을 다른 앱에서 열 때 이 앱이 후보로 뜹니다. 다른 앱이 "열기"로 넘긴 문서는 앱 저장 공간에 복사해서 엽니다. 형식마다 "항상"을 한 번 눌러 두면 다음부터 이 앱으로 바로 열립니다.
- **첫 화면.** 첫 화면에는 "파일 열기" 버튼과 최근에 본 문서 목록만 있습니다. 글자는 기본 18px입니다.
- **확대.** 두 손가락으로 벌리거나, 두 번 톡톡 치거나, "작게", "화면에 맞춤", "크게" 버튼을 누릅니다. 확대해도 손가락 아래 글자는 제자리에 있습니다. PDF는 확대한 배율로 다시 그려서 글자가 흐려지지 않습니다.
- **바로 가기.** 왼쪽 아래 "1 / 12시트" 같은 쪽 표시를 누르면 목록이 뜹니다. 시트 이름이나 쪽 번호를 누르면 그곳으로 갑니다.
- **이름 바꾸기.** 목록에서 점 세 개를 누르거나 문서 위의 이름을 누르면 바꿀 수 있습니다. 앱에 보이는 이름과 고쳐서 보내는 파일의 이름이 바뀌고, 받은 원래 파일의 이름은 그대로입니다.
- **가로 보기.** 휴대폰을 돌리면 문서를 새 폭에 다시 맞춥니다.
- **견적서 양식 유지.** 엑셀은 격자 대신 인쇄 영역을 종이 모양으로 보여 줍니다. 병합 칸, 테두리, 한국어 금액 서식(`[DBNum4]`)도 원본대로 나옵니다. 예를 들어 금액 칸은 "일금 : 일억…원정"으로 보입니다.
- **엑셀 칸 고치기.** `.xlsx`나 `.xls`를 열고 "고치기"를 누른 뒤 칸을 누르면 값을 바꿀 수 있습니다. 날짜 칸은 달력에서 고를 수 있습니다. 합계 같은 수식 칸은 앱이 다시 계산해서 보여 줍니다. 바꾼 칸은 파란 테두리, 다시 계산된 칸은 주황 테두리로 표시합니다. "저장해서 보내기"를 누르면 `원래이름_수정.xlsx` 사본을 만들어 카카오톡 같은 앱으로 보냅니다. 앱에서 이름을 바꾼 문서는 그 이름 그대로 보냅니다. 원래 파일은 덮어쓰지 않습니다. 수식 칸을 누르면 `=SUM(B2:B4)` 같은 수식을 볼 수 있지만 고칠 수는 없습니다. `.xls`를 고치면 새 형식인 `.xlsx`로 저장합니다. 그림이나 메모처럼 새 파일에 빠지는 것이 있으면 보내기 전에 알려 줍니다.
- **한글 문단 고치기.** `.hwp`를 열고 "고치기"를 누른 뒤 고칠 곳을 누르면, 그 문단의 글자가 아래 입력 창에 들어옵니다. 고치고 "바꾸기"를 누르면 다시 그려서 고친 문단을 파란 테두리로 보여 줍니다. 칸 안 글자의 굵기와 크기는 그대로 둡니다. 글자가 늘어 쪽 수가 바뀌면 알려 드립니다. "저장해서 보내기"는 `원래이름_수정.hwp` 사본을 보냅니다. 표나 그림, 수식이 함께 든 문단과 보낸 곳에서 잠근 배포용 문서는 고칠 수 없고, `.hwpx`는 아직 고치지 못합니다.
- **워드 문단 고치기.** `.docx`도 한글과 같은 방법으로 고칩니다. 문단을 누르고, 글자를 고치고, "바꾸기"를 누릅니다. 바꾼 글자 말고는 원본 파일의 내용을 건드리지 않습니다. "저장해서 보내기"는 `원래이름_수정.docx` 사본을 보냅니다. 링크, 그림, 글상자, 변경 추적이 든 문단과 머리말, 꼬리말, 각주, 잠긴 문서는 고칠 수 없습니다. 글자가 늘어 쪽이 넘쳐도 워드에서는 알려 드리지 못합니다.
- **HTML과 보안 HTML.** 메일로 받은 HTML을 보기 전용으로 엽니다. 비밀번호를 넣어야 풀리는 첨부 파일은 문서 안의 입력칸에 비밀번호를 넣습니다. 나쁜 파일이 비밀번호를 빼내지 못하게 인터넷을 막고 엽니다. 예외는 국세청 전자세금계산서가 쓰는 홈택스 주소 하나입니다. 다른 주소에서 무언가를 받아야 하거나 전용 프로그램이 필요한 보안 메일은 열리지 않습니다.
- **문서 속 링크.** 누르면 바로 열지 않고 가는 곳을 보여 준 뒤 묻습니다. 인터넷 주소가 아닌 링크는 열지 않습니다.
- **PDF로 만들기.** 한글, 워드, HTML 문서 위의 "PDF"를 누르면 휴대폰 안에서 PDF를 만듭니다. 휴대폰에 저장하거나 다른 앱으로 보냅니다. 비밀번호로 연 HTML도 PDF는 비밀번호 없이 열립니다.
- **고치던 내용 보관.** 고치던 중에 다른 문서를 열거나 앱이 꺼져도, 최근 문서에서 다시 열면 이어서 고칠 수 있습니다. 이런 문서에는 목록에 "고치던 내용이 있어요"가 나옵니다.

## 기술 스택

| 부분 | 사용한 것 |
| --- | --- |
| 앱 | [Capacitor](https://capacitorjs.com) 9. 안드로이드 WebView 안에서 웹 화면을 띄웁니다 |
| 화면 | React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui |
| 상태 | Zustand. 최근 문서는 IndexedDB(idb-keyval)에 저장합니다 |
| 글꼴 | Noto Sans KR, Noto Serif KR. 안드로이드에 없는 맑은 고딕, 굴림 등은 Noto로, 한글 수식은 STIX Two Math로 바꿔 그립니다 |
| 네이티브 코드 | 다른 앱이 넘긴 파일을 받고 고친 사본을 공유 창으로 보내기(`IncomingFilePlugin.java`), AI 키 보관과 AI 부르기(`AiPlugin.java`), HTML을 여는 창(`HtmlActivity.java`) |
| 엑셀 수식 계산 | [IronCalc](https://github.com/ironcalc/IronCalc) 0.9.1. 칸을 고칠 때만 불러옵니다 |

## 폴더 구조

```
src/
  app/        상태(Zustand), 최근 문서, 다른 앱에서 들어온 파일, 뒤로 버튼
  screens/    첫 화면, 뷰어 화면
  viewer/     배율, 확대 제스처, 쪽 표시
  engines/    형식별 렌더러(hwp, pdf, docx, pptx, sheet/)
  formats/    파일 형식 판별, 형식 이름과 색
  dev/        개발 서버 전용 샘플 목록. 앱 빌드에는 들어가지 않음
android/      Capacitor 안드로이드 프로젝트
tools/        검증 도구. 샘플 구조 분석, 기준 PDF 내보내기, WebView 상태 읽기, 고친 사본을 PC Word와 한컴에서 열어 보기
tests/        화면 테스트
docs/         설계 문서와 테스트 문서
```
- **AI에게 말로 고치기.** "고치기"를 누르고 "AI에게 말로 고치기"에서 "볼트 수량을 200개로 바꿔 줘"처럼 말하거나 적습니다. 바뀔 곳과 앞뒤 값을 먼저 보여 주고, 확인을 눌러야 바뀝니다. 되돌리기 한 번이면 모두 돌아갑니다. 엑셀, 한글(`.hwp`), 워드에서 됩니다. OpenAI, Claude, Upstage 가운데 한 곳의 API 키를 넣어야 쓸 수 있고, 쓴 만큼 키 주인이 냅니다. 어느 회사 키인지는 앱이 알아봅니다.

## 개발

### 준비물

- Node.js 24
- 안드로이드 빌드에는 JDK 21과 Android SDK(platform 37, build-tools 37)가 필요합니다. Android Studio는 없어도 되고, SDK 명령줄 도구만 있으면 됩니다.

### 브라우저에서 개발

렌더러가 모두 웹 코드라서, PC 브라우저를 휴대폰 화면 크기로 줄여 문서 화면과 확대를 확인할 수 있습니다. 다른 앱에서 열기, 뒤로 버튼, 실제 두 손가락 확대는 에뮬레이터나 휴대폰에서 확인합니다.

```powershell
npm install
npm run dev          # 개발 서버
npm test             # 단위 테스트
npm run test:screen  # 화면 테스트. PC에 깔린 Chrome을 쓴다
npm run typecheck    # 타입 검사
```

무엇을 어떤 테스트가 보는지와 휴대폰에서 직접 볼 항목은 [docs/TESTING.md](docs/TESTING.md)에 있습니다.

실제 문서로 확인하려면 프로젝트 폴더에 `samples.local.json`을 만듭니다. 그러면 개발 서버 첫 화면에 "개발용 샘플" 목록이 뜹니다. 이 파일은 `.gitignore`에 들어 있어서 저장소에 올라가지 않습니다.

```json
{ "dir": "C:/샘플/폴더", "files": ["견적서.xlsx", "신청서.hwp"] }
```

### 안드로이드 빌드

`npm run android`는 웹을 빌드해서 안드로이드 프로젝트로 복사합니다. 그다음 `android` 폴더에서 Gradle로 빌드합니다. 환경 변수는 시스템에 영구로 등록하지 않고, 빌드하는 PowerShell 창에서만 지정해도 됩니다.

```powershell
npm run android
$env:JAVA_HOME = 'D:\Android\jdk-21'
$env:ANDROID_HOME = 'D:\Android\sdk'
Set-Location android
.\gradlew.bat assembleDebug
```

| Gradle 작업 | 결과 |
| --- | --- |
| `assembleDebug` | 디버그 APK. `tools/webview-eval.mjs`로 PC에서 앱 안 WebView 상태를 읽을 수 있습니다 |
| `assembleRelease` | 서명한 정식 APK. `app/build/outputs/apk/release/`에 생깁니다 |
| `bundleRelease` | Play 스토어에 올리는 AAB. `app/build/outputs/bundle/release/`에 생깁니다 |

### 정식 빌드 서명

서명 키 파일(`.jks`)과 `keystore.properties`는 저장소 밖에 둡니다. `keystore.properties`에는 서명 키 파일 위치, 키 이름, 비밀번호가 들어 있습니다. `android/local.properties`에 `keystore.properties`의 위치를 적으면, 정식 빌드가 `keystore.properties`를 읽어 서명합니다. `keystore.properties`가 없으면 서명하지 않고 빌드합니다.

```properties
# android/local.properties
releaseKeystoreProperties=D:/Android/keys/keystore.properties
```

```properties
# keystore.properties. 저장소에 올리지 않습니다
storeFile=D:/Android/keys/docviewer-upload.jks
keyAlias=upload
storePassword=...
```

### 휴대폰에 설치

갤럭시에서 개발자 옵션 > 무선 디버깅을 켜고 PC와 페어링합니다. 무선으로 연결하므로 USB 드라이버는 필요 없습니다.

```powershell
adb pair <IP:포트>
adb install -r android\app\build\outputs\apk\release\app-release.apk  # 정식 APK. assembleRelease로 만듭니다
```

디버그 앱과 정식 앱은 서명이 다릅니다. 그래서 한쪽에서 다른 쪽으로 바꿔 설치하려면 먼저 설치된 앱을 지워야 합니다.

## 앱 정보

| 항목 | 값 |
| --- | --- |
| 앱 id | `io.github.readable_ko.docviewer` |
| 홈 화면 이름 | 문서 보기 |
| Play 스토어 제목 | 영광의 AI 문서 뷰어 - HWP, PDF, DOCX |
| 스토어에 올리는 방법 | [docs/PLAY_STORE.md](docs/PLAY_STORE.md) |
| 최소 안드로이드 버전 | 8.0(API 26) |

## 현재 상태

- [x] **1단계 뷰어.** 샘플 8개(한글 1개, PDF 2개, 워드 1개, 엑셀 2개, 엑셀 97-2003 1개, PPT 1개)를 브라우저, 에뮬레이터, 갤럭시 S25 Ultra에서 열어 봤습니다.
- [ ] **2단계 수정.** 엑셀(`.xlsx`, `.xls`) 칸 고치기와 한글(`.hwp`), 워드(`.docx`) 문단 고치기를 만들었습니다. 고친 엑셀 샘플 3개(`.xls` 1개 포함)는 PC Excel에서, 고친 한글 양식은 PC 한컴에서, 고친 워드 양식은 PC Word에서 복구 경고 없이 열었습니다. `.xls` 고치기는 에뮬레이터에서만 봤고, 나머지는 갤럭시에서 삼성 키보드로 고쳐 봤습니다.
- [ ] **3단계 AI 수정.** 개인 API 키로 쓰는 AI 고치기를 1.7에 넣었습니다. AI는 GPT-6 Luna이고, 가짜 문서로 낸 문제 47개를 세 번씩 물어 141번 가운데 139번 맞았습니다. 실제 거래처 문서로는 재지 않았고, 갤럭시에서는 아직 확인하지 않았습니다.

설계, 측정 결과, 남은 문제는 [docs/DESIGN.md](docs/DESIGN.md)에 있습니다.

## 알려진 제한

- PPT(`.pptx`)에 쓰인 맑은 고딕, HY헤드라인M 같은 원래 글꼴을 Noto로 바꿔 그리므로, 표 안 줄바꿈 위치가 원본과 다를 수 있습니다. 한글과 엑셀 샘플에서는 배치 차이가 없었습니다.
- PPT를 그리는 pptx-preview는 소스가 공개되어 있지 않아서, 고장 나도 직접 고칠 수 없습니다.
- rhwp WASM 파일이 29MB(압축하면 11MB)라서 앱 크기가 큽니다.

## 개인정보

[개인정보 처리방침](PRIVACY.md)을 앱 첫 화면에서도 볼 수 있습니다.

- 최근 문서는 앱 저장 공간에 사본으로 보관합니다. 최대 30개, 합계 300MB까지입니다.
- 목록에서 문서를 지우면 앱의 사본만 지워지고, 원래 파일은 그대로 남습니다.
- 거래처 샘플 문서는 저장소에 올리지 않습니다. 설계 문서에 나오는 파일 이름은 가명입니다.
