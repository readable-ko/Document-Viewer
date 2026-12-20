# 문서 보기

한글(HWP), 워드, 엑셀, PPT, PDF를 한 앱에서 보는 안드로이드 문서 뷰어입니다. 거래처에서 오는 문서를 휴대폰으로 확인하시는 아버지를 위해 만들었어요.

카카오톡, 내 파일, 메일, 브라우저 등 어느 앱에서 문서를 열든 이 앱이 연결 프로그램 후보로 뜨고, 문서는 휴대폰 안에서만 그립니다. 서버로 보내지 않아요.

## 지원 형식

| 형식 | 확장자 | 그리는 방식 |
| --- | --- | --- |
| 한글 | `.hwp`, `.hwpx` | [rhwp](https://github.com/edwardkim/rhwp) (Rust → WASM) |
| PDF | `.pdf` | [pdf.js](https://github.com/mozilla/pdf.js) |
| 워드 | `.docx` | [docx-preview](https://github.com/VolodymyrBaydalka/docxjs) |
| 엑셀 | `.xlsx` | [ExcelJS](https://github.com/exceljs/exceljs) (서식) + [SheetJS](https://sheetjs.com) (값, 표시 형식) |
| 엑셀 97-2003 | `.xls` | SheetJS + 직접 만든 BIFF8 서식 파서 (테두리, 색, 글꼴) |
| PPT | `.pptx` | [pptx-preview](https://www.npmjs.com/package/pptx-preview) + [emf-converter](https://www.npmjs.com/package/emf-converter) (EMF 그림) |

`.hwpx`는 rhwp에 연결해 두었지만 샘플이 없어서 아직 확인하지 못했습니다. 옛 형식 `.doc`, `.ppt`는 아직 열지 못합니다.

## 주요 기능

- **기기 전체의 문서 뷰어.** 다른 앱이 문서를 "열기"로 넘기면 앱 저장 공간에 복사해서 엽니다. 형식마다 "항상"을 한 번 눌러 두면 다음부터 바로 열려요.
- **큰 글씨와 큰 버튼.** 첫 화면은 "파일 열기" 버튼과 최근에 본 문서 목록뿐입니다.
- **확대.** 두 손가락 벌리기, 두 번 톡톡, [작게] [화면에 맞춤] [크게] 버튼. 확대해도 손가락 아래 글자가 제자리에 남고, PDF는 확대한 배율로 다시 그려서 선명합니다.
- **가로 보기.** 휴대폰을 돌리면 새 폭에 다시 맞춥니다.
- **견적서 양식 그대로.** 엑셀은 격자 대신 인쇄 영역을 종이처럼 보여 주고, 병합 칸, 테두리, 한글 금액 서식(`[DBNum4]`, "일금 : 일억…원정")을 살립니다.

## 기술 스택

- **앱 껍데기:** [Capacitor](https://capacitorjs.com) 9 (안드로이드 WebView)
- **화면:** React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui
- **상태:** Zustand, 최근 문서 저장은 IndexedDB(idb-keyval)
- **글꼴:** Noto Sans KR, Noto Serif KR. 안드로이드에 없는 맑은 고딕, 굴림 등은 Noto로 대체합니다.
- **네이티브 코드:** 파일 받기 플러그인 하나 (`IncomingFilePlugin.java`)

## 폴더 구조

```
src/
  app/        상태(Zustand), 최근 문서, 다른 앱에서 들어온 파일, 뒤로 버튼
  screens/    첫 화면, 뷰어 화면
  viewer/     배율, 확대 제스처, 쪽 표시
  engines/    형식별 렌더러 (hwp, pdf, docx, pptx, sheet/)
  formats/    파일 형식 판별, 형식 이름과 색
  dev/        개발 서버 전용 샘플 목록 (앱 빌드에 들어가지 않음)
android/      Capacitor 안드로이드 프로젝트
tools/        샘플 구조 분석, 기준 PDF 내보내기, WebView 상태 읽기 등 검증 도구
docs/         설계 문서
```

## 개발

### 준비물

- Node.js 24
- 안드로이드 빌드: JDK 21, Android SDK (platform 37, build-tools 37). Android Studio 없이 명령줄 도구만 있어도 됩니다.

### 브라우저에서 개발

렌더러가 모두 웹 코드라서 PC 브라우저에서 휴대폰 화면 크기로 띄워 대부분을 확인할 수 있습니다.

```powershell
npm install
```

```powershell
npm run dev
```

```powershell
npm test
```

```powershell
npm run typecheck
```

실제 문서로 확인하려면 프로젝트 폴더에 `samples.local.json`을 만들어 두세요. 개발 서버의 첫 화면에 "개발용 샘플" 목록이 뜹니다. 이 파일은 `.gitignore`에 들어 있어서 저장소에 올라가지 않아요.

```json
{ "dir": "C:/샘플/폴더", "files": ["견적서.xlsx", "신청서.hwp"] }
```

### 안드로이드 빌드

```powershell
npm run android
```

웹을 빌드해서 안드로이드 프로젝트로 복사합니다. 그다음 `android` 폴더에서 Gradle로 빌드합니다. 환경 변수는 PowerShell 창에서만 지정해도 됩니다.

```powershell
$env:JAVA_HOME = 'D:\Android\jdk-21'; $env:ANDROID_HOME = 'D:\Android\sdk'; Set-Location android; .\gradlew.bat assembleDebug
```

| 명령 | 결과 |
| --- | --- |
| `assembleDebug` | 디버그 APK. PC에서 앱 안 WebView를 들여다볼 수 있습니다 (`tools/webview-eval.mjs`) |
| `assembleRelease` | 서명된 정식 APK (`app/build/outputs/apk/release/`) |
| `bundleRelease` | Play 스토어용 AAB (`app/build/outputs/bundle/release/`) |

### 정식 빌드 서명

서명 키와 비밀번호는 저장소 밖에 둡니다. `android/local.properties`에 비밀번호 파일 위치만 적어 두면 릴리스 빌드가 그 파일을 읽어 서명해요. 파일이 없으면 서명 없이 빌드됩니다.

```properties
# android/local.properties
releaseKeystoreProperties=D:/Android/keys/keystore.properties
```

```properties
# keystore.properties (저장소에 올리지 않음)
storeFile=D:/Android/keys/docviewer-upload.jks
keyAlias=upload
storePassword=...
```

### 휴대폰에 설치

갤럭시에서 개발자 옵션 > 무선 디버깅을 켜고 PC와 페어링합니다. USB 드라이버가 필요 없어요.

```powershell
adb pair <IP:포트>
```

```powershell
adb install -r android\app\build\outputs\apk\release\app-release.apk
```

디버그 앱과 정식 앱은 서명이 달라서, 바꿔 설치할 때는 먼저 지워야 합니다.

## 앱 정보

- **앱 id:** `io.github.readable_ko.docviewer`
- **홈 화면 이름:** 문서 보기
- **Play 스토어 제목:** 영광의 모든 문서 보기
- **최소 안드로이드:** 8.0 (API 26)

## 현재 상태

- [x] **1단계 뷰어.** 샘플 8개(HWP, PDF 2, DOCX, XLSX 2, XLS, PPTX)를 브라우저, 에뮬레이터, 갤럭시 S25 Ultra에서 확인했습니다.
- [ ] **2단계 수정.** HWP와 엑셀 칸 수정부터 시작할 계획입니다.
- [ ] **3단계 AI 수정.** 개인 API 키로 "이 칸 금액을 바꿔 줘" 같은 요청을 처리하는 기능입니다.

자세한 설계, 측정 결과, 남은 문제는 [docs/DESIGN.md](docs/DESIGN.md)에 있습니다.

## 알려진 제한

- `.doc`, `.ppt` 같은 옛 형식은 열지 못합니다.
- PPT의 원래 글꼴(맑은 고딕, HY헤드라인M 등)은 Noto로 대체되어 표 안 줄바꿈이 원본과 조금 다를 수 있어요.
- PPT 그림을 그리는 pptx-preview는 소스가 공개되어 있지 않습니다.
- rhwp WASM 파일이 29MB(압축 11MB)라 앱 크기가 큰 편입니다.

## 개인정보

- 문서는 휴대폰 안에서만 그리고, 어디로도 보내지 않습니다.
- 최근 문서는 앱 저장 공간에 사본으로 보관합니다(최대 30개, 300MB). 목록에서 지우면 사본만 지워지고 원래 파일은 그대로예요.
- 거래처 샘플 문서는 저장소에 올리지 않습니다. 설계 문서의 파일 이름은 가명입니다.
