# 문서 뷰어 앱 설계 (초안)

작성일 2026-12-20. 렌더링 검증 앱(Phase 0a)까지 만들었다. 이 문서의 결정은 Phase 0b 기기 검증 뒤에 다시 본다.

## 목표

아버지가 갤럭시 폰에서 거래처가 보낸 HWP, Word, Excel, PowerPoint, PDF 파일을 앱 하나로 연다. 1단계는 보기, 2단계는 수정, 3단계는 음성이나 글로 AI에게 "이 칸을 이렇게 바꿔 줘"라고 요청하는 기능이다.

이 앱은 기기의 문서 기본 뷰어가 된다. 내 파일, 카카오톡, 메일, 브라우저 다운로드 등 어느 앱에서든 hwp, docx, pptx, xlsx, pdf 같은 파일을 열면 이 앱이 뜬다.

가장 작은 첫 결과물은 이것이다. 기기에서 위 형식의 파일을 열면 이 앱으로 열리고, 광고 없이 큰 글씨로 문서가 보인다.

## 결론 요약

| 목표 | 판단 | 근거 |
| --- | --- | --- |
| 1. 뷰어 | 가능. 단 포맷마다 품질 차이가 크다 | HWP는 rhwp, PDF는 pdf.js가 강하다. PPTX와 옛 .doc/.ppt가 약점이다 |
| 2. 수정 | 일부 가능 | HWP 편집은 rhwp 에디터가 있다. XLSX 셀 값 수정은 쉽다. DOCX/PPTX 서식 편집기를 혼자 만드는 것은 범위 밖이다 |
| 3. AI 수정 | 가능. 2단계보다 오히려 쉬운 부분이 있다 | AI가 "편집 명령 목록"을 내고 앱이 적용하는 구조면 WYSIWYG 편집기가 없어도 된다 |
| 구독 + DeepSeek | 지금은 하지 않기를 권한다 | 결제 검증 서버, 사업자 절차, 거래처 문서의 중국 서버 전송 문제가 한꺼번에 생긴다 |

## 먼저 짚을 전제

이미 무료 앱이 있다. 폴라리스 뷰어, 깔끔 한글뷰어, 한컴 계열 앱이 HWP와 Office와 PDF를 한 앱에서 연다(검색 확인, 안드로이드 상세 페이지는 일부만 확인). 삼성 커뮤니티 사용자 글에 따르면 폴라리스 뷰어는 광고가 크다.

그래서 이 앱이 이길 수 있는 지점은 기능 수가 아니라 다음 세 가지다.

- 광고가 없다.
- 아버지 한 사람에 맞춘 화면이다. 큰 글씨, 버튼 몇 개, 최근 파일 목록.
- AI에게 말로 수정을 시킬 수 있다. 기존 무료 뷰어에는 없다.

만약 1단계만 원한다면 기존 앱을 깔아 드리는 쪽이 빠르다. 직접 만드는 이유는 3단계와 광고 없는 화면에 있다.

## 포맷별 가능 범위

표기: 측정 = 직접 돌려 봄, 추론 = 문서와 README로 판단, 추측 = 근거 약함. 보기 칸의 "측정"은 데스크톱 Chrome, 375px 모바일 화면, 안드로이드용 대체 글꼴 조건이다. 안드로이드 기기 측정은 아직 없다. 자세한 결과는 아래 "Phase 0a 결과".

| 포맷 | 보기 | 수정 | 엔진 | 표기 |
| --- | --- | --- | --- | --- |
| HWP, HWPX | 좋음. 같은 양식의 PDF와 배치가 같음 | 가능. HWP 저장 가능, HWPX 저장은 HOP도 막아 둠 | `@rhwp/core`(WASM 렌더), `@rhwp/editor`(편집 UI) | 보기 측정, 수정 추론 |
| PDF | 좋음 | 주석, 서식 채우기 정도 | pdf.js(`pdfjs-dist`) | 보기 측정 |
| XLSX | 좋음. Excel이 만든 PDF와 색, 병합, 테두리, 숫자 형식이 거의 같음 | 셀 값 수정 가능. 수식 재계산 엔진이 따로 필요. 저장 시 서식 손실 위험 | ExcelJS(서식) + SheetJS(표시 문자열), 수식 엔진 별도 | 보기 측정, 수정 추론 |
| XLS(옛 형식) | 좋음. 테두리, 칠, 글꼴, 정렬, 행 높이를 직접 읽어 Excel PDF와 양식이 같음 | 읽기만. 저장은 XLSX로 변환 | SheetJS(값) + 자체 BIFF8 서식 파서(`biff8.ts`) | 측정 |
| DOCX | 좋음. A4 폭으로 그려서 화면 폭에 맞게 줄임 | 글자 바꾸기 정도만. 서식 편집기는 만들지 않음 | `docx-preview` | 보기 측정 |
| DOC(옛 형식) | 불확실 | 없음 | `office-binary-to-ooxml`로 DOCX 변환 후 렌더. 라이선스 미확인 | 추측 |
| PPTX | 좋음. 표, 사진, 글, EMF 그림이 나옴. EMF의 그러데이션 음영은 단색으로 빠짐 | 없음 | pptx-preview + emf-converter(EMF/WMF를 SVG로) | 측정 |
| PPT(옛 형식) | 불확실 | 없음 | DOC와 같은 변환 경로 | 추측 |

가장 큰 위험은 거래처가 옛 형식(.doc, .xls, .ppt)을 보내는 경우다. 오픈소스 JS 렌더러는 대부분 OOXML만 읽는다. 대안은 세 가지다.

1. 기기 안에서 옛 형식을 OOXML로 변환한다. 품질과 라이선스가 미확인이다.
2. LibreOffice급 엔진을 앱에 넣는다. APK가 수백 MB가 되고 빌드가 매우 어렵다. 권하지 않는다.
3. 서버에서 PDF로 변환한다. 품질은 가장 좋지만 거래처 문서가 기기 밖으로 나간다.

실제 파일이 어떤 형식인지가 이 결정을 정한다. 아래 "샘플 문서 분석"에서 받은 파일 7개를 분석했다. 옛 형식은 .xls 1개였고 .doc, .ppt는 없었다.

## 샘플 문서 분석 (측정)

위치는 저장소 밖 로컬 폴더이고, 경로와 파일 목록은 `samples.local.json`(저장소 제외)에 둔다. 거래처 정보가 들어 있으므로 파일, 파일 이름, 내용을 저장소에 올리지 않는다. 아래 이름은 문서 종류만 남긴 가명이다.

분석은 본문을 읽지 않고 형식과 구조만 스크립트로 셌다. 측정일 2026-12-20.

| 파일 | 실제 형식 | 구조 | 설계에 주는 영향 |
| --- | --- | --- | --- |
| `작업허가서.pdf` | PDF 1.7, 4쪽 | 글꼴 24개 중 4개 미포함, 이미지 1개, 모든 쪽에 텍스트 | pdf.js에 한글 CMap과 대체 글꼴 경로를 꼭 설정한다 |
| `신청서_서명본.pdf` | PDF 1.3, 1쪽 A4 | 서식 필드와 전자서명 필드 없음. 서명은 그림 내용 | 서명 검증 기능은 필요 없다 |
| `신청서.hwp` | HWP 5.1.0.1, OLE2 | 압축, 암호 없음, 배포용 아님 | rhwp 지원 범위 안. 1순위 검증 파일 |
| `견적서 A.xlsx` | XLSX | 시트 2, 병합 셀 11, 수식 81, 셀 서식 78종, 외부 통합문서 링크 6, 인쇄 영역 2 | 금액 한 칸을 바꾸면 합계가 수식으로 따라 바뀌어야 한다. 외부 링크 값은 다시 계산할 수 없다 |
| `견적서 B.xlsx` | XLSX | 시트 2, 병합 셀 12, 수식 76, 셀 서식 83종, 그림 2, 인쇄 영역 2 | 시트 위에 놓인 그림까지 그려야 한다 |
| `견적서 C.xls` | XLS BIFF8 (Excel 97-2003) | OLE2 | 옛 형식이 실제로 온다. 보기는 SheetJS, 저장은 XLSX 사본 |
| `시공계획서.pptx` | PPTX, 4:3, 33장 | 표 21, 그룹 도형 10, 그림 45, EMF 그림 5, 차트와 SmartArt 없음 | EMF는 브라우저가 못 그린다. 글꼴은 맑은 고딕, HY헤드라인M, 굴림, 굴림체, 함초롬바탕 |

여기서 나온 설계 변경:

1. **엑셀은 "견적서 양식"으로 봐야 한다.** 두 xlsx 모두 병합 셀, 인쇄 영역, 수식이 많은 인쇄용 양식이다. 그래서 격자 화면보다 인쇄 영역을 종이처럼 보여 주는 화면이 아버지께 맞다(추론).
2. **셀 수정에는 수식 재계산이 필요하다.** SheetJS는 수식을 다시 계산하지 않는다. 오픈소스 수식 엔진을 붙여야 하는데, 대표 후보인 HyperFormula는 GPLv3 또는 상용 라이선스라 스토어 배포 전에 확인해야 한다(추론). 외부 링크 6개를 참조하는 셀은 재계산하지 않고 기존 값을 쓴다고 화면에 표시한다.
3. **PPTX의 EMF 그림.** rhwp 안에 EMF를 SVG로 바꾸는 모듈(`src/emf/`)이 있다. npm 패키지로 공개됐는지는 미확인이다. 안 되면 EMF 자리에 "그림을 표시할 수 없음" 표시를 둔다.
4. **글꼴.** 맑은 고딕, 굴림, HY헤드라인M은 앱에 넣어 배포할 권리가 없을 가능성이 높다(추론). Noto Sans KR 같은 공개 글꼴로 대체하면 글자 폭이 달라져 표 안 줄바꿈이 어긋날 수 있다. Phase 0에서 시공계획서로 확인한다.
5. **DOCX 샘플.** 같은 폴더의 `신청서.docx`를 쓴다(사용자 허락). 실제 거래처 Word 파일이 오면 추가한다.

## Phase 0a 결과 (측정, 2026-12-20)

조건: 데스크톱 Chrome(Claude 브라우저 창), 375x812 모바일 화면, `src/styles/font-aliases.css`로 맑은 고딕·굴림·HY헤드라인M·함초롬체를 Noto Sans/Serif KR로 바꿔 그림. 이 PC에는 원래 글꼴이 깔려 있어서, 바꾸지 않으면 안드로이드보다 좋게 나온다.

정답지: 설치된 Office로 xlsx, xls, pptx를 PDF로 내보냈다(`tools/export-reference.ps1`). HWP와 DOCX는 같은 양식의 `서명본.pdf`와 비교했다. Word 자동화는 이 PC에서 숨은 대화상자로 멈춰서 쓰지 않았다.

| 파일 | 렌더러 | 시간 | 결과 |
| --- | --- | --- | --- |
| 신청서 .hwp | rhwp | 16~255ms | 서명본 PDF와 표, 문단 배치가 같다 |
| 신청서 .docx | docx-preview | 26ms | 내용과 표가 나온다. A4 폭(약 794px)이라 화면 폭에 맞게 0.44배로 줄였다 |
| 서명본 .pdf | pdf.js | 688~1142ms | 정상. 서명 그림 포함 |
| 작업허가서 .pdf | pdf.js | 919ms | 4쪽 정상 |
| 견적서 A .xlsx | ExcelJS + SheetJS | 125ms | Excel PDF와 거의 같다. 처음엔 테마 색 명암(tint), 0 값, 날짜 형식이 틀렸고 고쳤다 |
| 견적서 B .xlsx | ExcelJS + SheetJS | 125ms | 2시트, 그림 2개 포함해서 나온다. 정답지와 세부 대조는 아직 안 함 |
| 견적서 C .xls | SheetJS | 21ms | 값과 병합은 맞다. SheetJS 무료판이 셀 서식 정보를 하나도 주지 않아(서식 있는 셀 0개) 테두리 양식이 사라진다 |
| 같은 파일, 서식 파서 추가 후 | SheetJS + `biff8.ts` | 88~119ms | 테두리, 굵은 선, 병합 칸 테두리, 정렬이 Excel PDF와 같다. `[DBNum4]` 한글 숫자 형식도 "일금 : (한글 금액)원정"으로 정답지와 같게 나온다 |
| 시공계획서 .pptx | pptx-preview | 469~543ms | 33장. 표 21개가 글자까지 나온다. 4번 슬라이드 예정공정표 같은 EMF 그림은 빈 칸 |
| 같은 파일 | PptxViewJS | 811ms | 표 안 글자가 빠진다. 탈락, 의존성에서 뺐다 |
| 같은 파일, EMF 변환 추가 후 | pptx-preview + emf-converter | 1087~1524ms | EMF 5개 모두 변환, 실패 0. 6번 예정공정표, 21번 안전관리 표, 27번 품질 사이클이 정답지와 같은 자리에 같은 내용으로 나온다. 27번의 입체 그러데이션은 단색이 된다 |

결론과 다음 결정:

1. **HWP, PDF, XLSX, XLS, DOCX는 1단계 뷰어로 충분하다.** 남은 확인은 안드로이드 실제 글꼴과 속도다.
2. **XLS 테두리는 해결했다.** `src/engines/sheet/biff8.ts`가 .xls의 Workbook 스트림에서 FONT, XF, PALETTE, 셀 레코드, ROW, COLINFO만 읽어 셀마다 CSS를 만든다. 서버 변환은 필요 없다. 아직 읽지 않는 것은 확장 색(XFEXT, 테마 색과 RGB)과 조건부 서식이다. 이 샘플에는 XFEXT 66개가 있었지만 팔레트 색만으로 정답지와 같았다.
   - 한국 견적서에 흔한 `[DBNum4]`(한글 숫자) 형식을 `korean-number.ts`로 처리한다. xlsx에도 같이 쓴다. 테스트는 `npm test`.
3. **PPTX는 pptx-preview로 가고, EMF는 해결했다.** rhwp의 메타파일 함수(`isPrintMetafile`)는 이 EMF를 받지 않았다. 대신 `emf-converter`(Apache-2.0, EMF+ 지원)로 렌더 뒤에 `data:image/x-emf` 그림을 찾아 SVG로 바꾼다(`src/engines/metafile.ts`). PowerPoint처럼 그림 틀에 맞춰 늘린다(`preserveAspectRatio="none"`). 변환에 실패하면 점선 상자와 "그림을 표시할 수 없음"을 남긴다. 변환기는 EMF가 있을 때만 불러온다(약 470KB, 압축 170KB).
   - 라이선스: pptx-preview README에는 npm 패키지를 개인·상업 용도로 무료로 써도 된다고 적혀 있다. 다만 소스는 공개되어 있지 않아서, 고장이 나도 우리가 직접 고칠 수 없다. Play 스토어에 공개하기 전에 다시 확인한다.
   - 주의: emf-converter는 2026-12-20에도 갱신되는 매우 새로운 패키지다. 버전을 고정하고 올릴 때 이 PPTX로 다시 비교한다.
4. **화면 폭 맞춤이 필수다.** 견적서와 A4 문서를 375px에 맞추면 글자가 작아진다. 손가락 확대와 가로 화면 보기를 1단계 화면에 넣었다(아래 "Phase 1 화면").
5. **앱 용량.** 프로덕션 빌드에서 rhwp WASM이 29MB(gzip 11MB)로 가장 크다. PDF를 HWP로 가져오는 코덱까지 들어 있어서다. HOP는 이 기능을 빼고 WASM을 직접 빌드한다. 뷰어에는 필요 없으므로 패키징 때 같은 방식(Rust 빌드, PDF 가져오기 제외)을 검토한다. 나머지 JS 본체는 3.5MB(gzip 1MB)이고, 렌더러를 포맷별로 늦게 불러오게 나누면 첫 화면이 가벼워진다.
6. **npm 보안 경고.** `pptx-preview`가 쓰는 echarts, `exceljs`가 쓰는 archiver/glob에 중간 등급 경고가 있다. 둘 다 앱 출시 전에 다시 본다.

## Phase 1 화면 (2026-12-20, 브라우저에서 측정)

화면은 둘이다. 첫 화면과 뷰어다. 글자는 기본 18px, 버튼은 손가락 크기(56px 이상)로 잡았다.

- **첫 화면:** 큰 "파일 열기" 버튼과 "최근에 본 문서" 목록이 있다. 목록 줄을 누르면 다시 열리고, 휴지통을 누르면 확인 창이 뜬다. 확인 창은 "앱에 저장해 둔 사본만 지워요"라고 알려 준다.
- **뷰어:** 위에 "뒤로"와 파일 이름이 있고, 아래에 "3 / 33장" 쪽 표시와 [작게] [화면에 맞춤] [크게] 버튼이 있다. 뒤로 가기는 브라우저 기록(`history.pushState`)으로 처리해서 첫 화면으로 돌아간다. 안드로이드 뒤로 버튼은 아래 "안드로이드 포장"의 `back-button.ts`가 따로 받는다.
- **확대:** 두 손가락 벌리기, 두 번 톡, 버튼, Ctrl+휠(PC)을 쓸 수 있다. 손가락이 움직이는 동안에는 `transform`으로 가볍게 보여 주고, 손을 떼면 CSS `zoom`으로 확정한다. 손가락 아래 글자가 제자리에 남는지를 합성 터치 이벤트로 쟀고, 오차는 2px 이내였다.
- **화면에 맞춤:** 지금 보는 쪽의 폭에 맞춘다. 문서 전체에서 가장 넓은 쪽에 맞추면, 견적서 C(.xls)처럼 첫 시트(972px)가 둘째 시트(1839px) 때문에 0.20배로 작아진다. 지금은 첫 시트가 0.38배로 화면을 채운다.
- **가로 보기:** 화면에 맞춘 상태로 휴대폰을 돌리면 새 폭에 다시 맞춘다. 같은 PDF가 세로에서는 0.51배, 가로에서는 1.08배로, 글자가 두 배 넘게 커진다. 보던 쪽은 그대로 남는다. 직접 확대해 둔 상태에서는 배율을 유지한다.
- **PDF 선명도:** 확대가 끝나고 0.2초 뒤에 보이는 쪽만 지금 배율의 해상도로 다시 그린다. 화면 위아래 한 화면 범위까지 미리 그리고, 그보다 먼 쪽은 캔버스를 비워 메모리를 돌려준다. 캔버스 한 장은 1,600만 화소까지만 쓴다.

구조:

- 렌더러는 문서를 원래 크기(96dpi 기준 px)로 그리고 쪽 요소 목록을 돌려준다(`RenderResult.pages`). 배율은 뷰어(`src/viewer/DocumentView.tsx`) 한 곳에서 준다. 렌더러마다 따로 줄이던 코드는 지웠다.
- 확대 계산은 DOM을 모르는 순수 함수다(`src/viewer/zoom.ts`, 테스트 있음). 입력 어댑터(`gestures.ts`)가 이 계산을 부른다.
- 문서 열기는 한 곳(`openDocument`)으로 들어온다. 파일 선택, 최근 문서, 개발용 샘플, 앞으로 붙일 "다른 앱에서 열기"가 모두 같은 길을 쓴다.
- 최근 문서는 내용의 SHA-256을 id로 써서, 같은 파일을 두 번 열어도 한 줄로 합친다. 최대 30개, 전체 300MB까지 둔다. 지금은 IndexedDB에 저장하고, 안드로이드에서는 저장소만 바꿔 끼운다(`RecentStore`). 다른 앱이 넘긴 파일 권한은 잠깐만 유효하므로 사본이 필요하다.
- 개발용 샘플(거래처 문서)은 열어도 저장하지 않는다.
- PPTX 슬라이드 크기는 `presentation.xml`의 `sldSz`에서 읽는다. 전에는 4:3으로 고정해서 16:9 파일이 어긋날 수 있었다.

아직 못 한 것:

- PDF 선명도는 기기 화소 밀도 2배, 1.24배 확대까지만 쟀다. 캔버스 상한(1,600만 화소) 때문에 화소 밀도 3배 휴대폰에서는 A4가 화면 맞춤의 약 3배를 넘으면 더 선명해지지 않는다(계산).
- 16:9 PPTX는 확인하지 못했다. `sldSz` 읽기는 맞지만(4:3 샘플에서 960×720, 16:9로 바꾼 값에서 1280×720), pptx-preview가 16:9 파일을 그 크기로 제대로 그리는지는 16:9 샘플로 봐야 한다.
- 개발 모드(React StrictMode)에서는 문서를 두 번 그려서, 이 절의 시간은 앞 절의 시간과 바로 비교할 수 없다.
- 진짜 두 손가락 확대는 기기에서 확인해야 한다. 브라우저에서는 합성 터치 이벤트로만 확인했다. 특히 한 손가락으로 스크롤하던 중에 두 번째 손가락을 대는 경우를 봐야 한다.
- 화면 회전 잠금 버튼은 넣지 않았다. 휴대폰을 돌리면 따라 돈다. 버튼으로 돌리는 기능은 Capacitor 화면 방향 플러그인이 필요하다.
- 시트 사이를 오가는 탭, 쪽 번호를 눌러 이동하는 기능은 없다.

## 안드로이드 포장 (2026-12-20, 에뮬레이터에서 측정)

Capacitor 9.2로 묶었다. 디버그 APK는 23.7MB다(rhwp WASM 29MB가 압축됨).

- **파일 받기:** `android/app/src/main/java/io/github/readable_ko/docviewer/IncomingFilePlugin.java`가 받는다. 다른 앱이 넘긴 `content://` 파일을 앱 캐시에 바로 복사하고, 웹에는 경로만 넘긴다. 웹(`src/app/incoming.ts`)은 그 경로를 Capacitor 로컬 서버로 읽어서 `openDocument`에 넣는다. 큰 파일을 base64로 브리지에 태우지 않으려고 이렇게 했다. 원래 설계는 Kotlin이었지만, Capacitor 템플릿이 Java라서 설정을 늘리지 않으려고 Java로 썼다.
- **등록한 MIME:** PDF, Word(doc/docx), Excel(xls/xlsx), PowerPoint(ppt/pptx), 한글(`application/x-hwp`, `haansofthwp`, `vnd.hancom.hwp`, `hwp+zip` 등 8가지). `application/octet-stream`은 넣지 않았다.
- **에뮬레이터 결과:** Android 37, WebView Chrome 145, 411×838, 화소 밀도 2.625다.
  - 샘플 8개를 모두 다운로드 폴더에 넣고 "열기" intent(`content://media/...`)로 보냈다. 8개 모두 이 앱으로 열리고 렌더링이 끝났다.
  - 안드로이드 미디어 저장소는 `.hwp`를 `application/x-hwp`로 분류한다. 이 앱이 HWP 연결 앱 후보로 뜨는 것도 `cmd package query-activities`로 확인했다.
  - HWP는 Noto 글꼴로 정답지와 같은 배치가 나왔고, PPTX의 EMF 그림 5개도 깨진 것 없이 나왔다.
  - 상태 표시줄과 겹치지 않는다. Capacitor 9의 SystemBars 기본값 `native`가 WebView 여백을 잡아 준다.
- **갤럭시 결과 (2026-12-20):** S25 Ultra(SM-S938N), 안드로이드 17, One UI 9, WebView Chrome 159, 384×750, 화소 밀도 3.75다. 무선 디버깅으로 연결했다.
  - 이 앱이 HWP, PDF, docx, xlsx, xls, pptx 모두에서 연결 앱 후보로 뜬다(`cmd package query-activities`). 처음에는 어느 형식에도 기본 앱이 없어서 선택 창이 뜬다.
  - HWP 후보는 이 앱과 SKT 앱 하나뿐이다. 갤럭시 기본 상태에 HWP 뷰어가 없다는 뜻이다.
  - 삼성 미디어 저장소도 `.hwp`를 `application/x-hwp`로 분류한다. `application/octet-stream` 후보에는 삼성 헬스, 카카오맵까지 뜬다. 넣지 않기로 한 판단이 맞았다.
  - 샘플 8개를 열기 intent로 보냈다. 모두 열렸고, intent부터 렌더링 완료까지 걸린 시간은 다음과 같다. HWP 0.7초, PPTX(33장) 1.0초, 나머지는 0.2~0.4초.
  - 기기에 Noto Sans/Serif CJK 글꼴이 있어서 HWP, xls, PPTX가 에뮬레이터와 같은 글꼴과 배치로 나왔다. EMF 그림 5개도 모두 그려졌다.
  - 화소 밀도가 3.75라서 PDF는 화면 맞춤의 약 2.7배까지만 선명하다(계산).
- **뒤로 버튼:** Capacitor 코어에는 뒤로 처리가 없어서, 처음에는 뒤로를 누르면 앱이 바로 꺼졌다. `@capacitor/app`을 넣어도 다른 앱에서 연 문서에서는 뒤로가 동작하지 않았다. 사용자 터치 없이 `pushState`로 추가된 기록을 Chromium이 뒤로 갈 때 건너뛰기 때문이다(history manipulation intervention). 그래서 `src/app/back-button.ts`가 뒤로 버튼을 직접 받는다. 문서를 보고 있으면 닫고, 첫 화면이면 앱을 뒤로 보낸다(`minimizeApp`). 갤럭시에서 문서 → 첫 화면 → 앱 나감 순서로 동작하는 것을 확인했다.
- **확인하지 못한 것:**
  - 연결 앱 선택 창에서 손으로 "항상"을 고르는 흐름. 실기기에서도 intent를 직접 보냈다.
  - 카카오톡과 Gmail이 보내는 MIME.
  - 두 손가락 확대는 사용자가 갤럭시에서 직접 해 봤고 문제를 말하지 않았다. 수치로 잰 것은 아니다.
  - 첫 화면에서 삭제 확인 창이 떠 있을 때 뒤로를 누르면 창을 닫지 않고 앱이 뒤로 간다.
- **WebView 확인 도구:** `node tools/webview-eval.mjs "<JS 식>"`은 디버그 빌드 앱의 WebView에 JS를 보내서 상태를 읽는다. `ADB` 환경 변수에 adb 경로를 준다. 기기가 여러 대면 `ANDROID_SERIAL`로 고른다.
- **실기기 연결:** 갤럭시에서 개발자 옵션 > 무선 디버깅을 켜고 `adb pair <IP:포트>`로 페어링한다. USB 드라이버가 필요 없다. 휴대폰이 잠기면 무선 디버깅이 꺼질 수 있어서, 다시 켜면 페어링 없이 자동으로 붙는다. 디버그 앱과 정식 앱은 서명이 달라서, 정식 앱을 설치하기 전에 디버그 앱을 지워야 한다.

## 정식 버전 (2026-12-20)

- **앱 아이콘:** `res/drawable/ic_launcher_foreground.xml` 벡터 하나다. 남색(#1E3A8A) 바탕에 성씨 "고"를 테트리스 블록 세 줄로 쌓았다. 1줄은 흰 ㄱ, 2줄은 흰 점, 3줄은 ㅡ다. 점을 ㅡ에 바짝 붙여서 둘이 함께 ㄴ으로 읽힌다. ㅡ는 형식 색 다섯 칸(PDF 빨강, 한글 하늘, 워드 파랑, 엑셀 초록, PPT 주황)인데, 남색 위에서 파랑이 묻히지 않게 앱 안보다 한 단계 밝은 색을 쓴다. 벡터 아이콘에는 글꼴을 쓸 수 없어서 획을 직접 그렸고, 경로 좌표는 브라우저 미리보기 스크립트가 만든 값을 그대로 옮겼다. 기기 모양 틀에 잘리지 않게 108dp 캔버스의 가운데 66dp 안에만 그렸다. 안드로이드 13+ 테마 아이콘용 한 색 버전(`ic_launcher_monochrome.xml`)은 같은 세 줄을 한 색으로 그린다. minSdk가 26이라 적응형 아이콘만 있으면 되므로 PNG 아이콘은 지웠다.
- **앱 이름:** 홈 화면 이름은 `strings.xml`의 "문서 보기"다. 아이콘 밑에서 잘리지 않게 짧게 둔다. Play 스토어 제목은 Play Console에서 "영광의 모든 문서 보기"로 입력한다.
- **시작 화면:** Capacitor 기본 로고 PNG를 지우고, 연회색(#F5F5F5) 바탕 가운데에 앱 아이콘이 뜨는 시스템 시작 화면을 쓴다(`styles.xml`).
- **서명:** 업로드 키는 프로젝트 밖(`D:\Android\keys`)에 둔다. `android/local.properties`의 `releaseKeystoreProperties`가 비밀번호가 든 `keystore.properties`를 가리키고, `app/build.gradle`은 그 파일이 있을 때만 릴리스에 서명한다. 비밀번호는 저장소, 빌드 설정, 이 문서 어디에도 없다. 키를 잃으면 설치한 앱을 지우지 않고는 업데이트할 수 없으니 따로 백업해 둔다.
- **빌드:** `gradlew assembleRelease bundleRelease`. 릴리스 APK 18.5MB(폰에 직접 설치), AAB 19MB(Play 스토어). 서명은 APK Signature Scheme v2이고 인증서는 `CN=Doc Viewer`다.
- **확인:** 릴리스는 R8 코드 축소가 켜지는 첫 빌드라, 에뮬레이터와 갤럭시에서 다시 봤다. 테스트용으로 만든 PDF를 열기 intent로 보내 열렸고(파일 받기 플러그인이 축소 뒤에도 살아 있다), 뒤로 버튼은 첫 화면 → 런처 순서로 동작했다. 크래시 로그는 없었다. 정식 앱에서는 WebView 디버깅이 꺼져 있어 `webview-eval.mjs`가 동작하지 않으므로 화면 캡처로 확인한다.

빌드 방법(이 PC 기준. 환경 변수는 영구로 바꾸지 않았다):

```powershell
$env:JAVA_HOME = 'D:\Android\jdk-21'; $env:ANDROID_HOME = 'D:\Android\sdk'
npm run android                      # 웹 빌드 + cap sync
Start-Process android\gradlew.bat -ArgumentList assembleDebug -WorkingDirectory android -NoNewWindow -Wait
D:\Android\sdk\platform-tools\adb.exe install -r android\app\build\outputs\apk\debug\app-debug.apk
```

- 설치 위치: JDK 21(Microsoft OpenJDK 21.0.13)은 `D:\Android\jdk-21`, SDK는 `D:\Android\sdk`, 에뮬레이터 기기(`docviewer`, Pixel 7 크기)는 `D:\Android\avd`다. 에뮬레이터를 켤 때는 `ANDROID_AVD_HOME=D:\Android\avd`를 준다.
- Capacitor 9는 Java 21이 필요하다. 이 PC에 원래 있던 JDK 17로는 빌드되지 않는다.
- 이 PC의 cmd는 PowerShell의 현재 폴더를 이어받지 못해서 `cmd /c gradlew.bat`가 실패했다. 그래서 `Start-Process -WorkingDirectory`로 실행한다.
- 앱 id는 `io.github.readable_ko.docviewer`이다. GitHub 아이디 readable-ko를 거꾸로 쓴 도메인 관례이고, 하이픈은 쓸 수 없어 밑줄로 바꿨다. Play 스토어에 올리거나 아버지 폰에 설치한 뒤 바꾸면 재설치가 필요하다.

## 핵심 흐름

```
어느 앱에서든 문서 파일 열기 (내 파일, 카카오톡, 메일, 브라우저 다운로드 등)
  → 안드로이드가 이 앱을 연결 앱으로 띄움 (intent-filter, ACTION_VIEW)
     처음 한 번 "항상"을 고르면 이후에는 바로 이 앱으로 열림
  → content:// URI로 바이트 읽기
  → 확장자와 파일 앞부분 시그니처로 포맷 판별
  → 포맷별 엔진으로 렌더
  → (수정 시) 원본은 두고 사본으로 저장 (SAF, ACTION_CREATE_DOCUMENT)
```

주의할 점:

- 기본 앱 지정은 앱이 스스로 할 수 없다. 안드로이드는 사용자가 연결 앱 선택 창에서 "항상"을 고르거나 설정의 "기본 앱"에서 지정하게 한다. 형식마다 따로 묻는다. 그래서 첫 설치 때 아버지 폰에서 형식별로 한 번씩 열어 "항상"을 눌러 드리는 절차가 필요하다(추론, 실기기 확인 필요). 이미 기본 앱으로 지정된 앱(예: 폴라리스, 한컴)이 있으면 그 앱의 기본값부터 해제해야 한다.
- intent-filter는 MIME 타입 기준으로 등록한다. content:// URI에는 확장자가 없는 경우가 많아서 확장자 패턴(pathPattern) 필터는 잘 걸리지 않는다(추론).
- 보내는 앱이 MIME을 `application/octet-stream`으로 주면 이 앱이 후보에 안 뜰 수 있다. octet-stream까지 등록하면 모든 알 수 없는 파일에 이 앱이 뜬다. 1차로는 등록하지 않고, Phase 0에서 내 파일, 카카오톡, Gmail, 삼성 인터넷이 각 형식을 어떤 MIME으로 보내는지 기록해서 정한다.
- 연결 앱 선택 창에서 이 앱을 못 찾는 경우를 대비해 앱 안에 "파일 열기" 버튼(SAF 파일 선택기)을 둔다.
- HWP는 MIME 타입이 앱마다 다르게 온다(`application/x-hwp`, `application/haansofthwp`, `application/octet-stream` 등). 그래서 MIME만 믿지 않고 파일 시그니처로 판별한다. HWP 5.0은 OLE2(`D0 CF 11 E0`), HWPX/DOCX/XLSX/PPTX는 ZIP(`50 4B 03 04`)이라 ZIP 안의 경로까지 봐야 구분된다.
- 저장은 항상 사본이다. rhwp는 1.0 이전이고, HOP도 암호 걸린 HWP의 덮어쓰기와 HWPX 저장을 막아 두었다.

## 스택

| 층 | 선택 | 이유 |
| --- | --- | --- |
| 앱 껍데기 | Capacitor + Android | rhwp, pdf.js, docx-preview가 모두 웹 기술이다. WebView 안에서 그대로 돈다 |
| UI | React 19 + Vite + TypeScript + Tailwind + shadcn/ui | 평소 쓰는 스택 그대로 |
| 상태 | Zustand | 열린 문서, 최근 파일, 설정. 앱 밖(파일 열기 이벤트)에서도 부를 수 있어서 쓴다 |
| 최근 파일 저장 | IndexedDB(`idb-keyval`) | 사본 바이트와 목록을 따로 둔다 |
| 폼 | React Hook Form + Zod | 설정 화면(API 키 등)에만 쓴다 |
| 네이티브 | Java 플러그인 1개(`IncomingFilePlugin`) | 파일 열기 intent 수신, content:// 를 앱 캐시로 복사. 사본 저장은 Phase 2 |
| 음성 | 안드로이드 `SpeechRecognizer`(Capacitor 커뮤니티 플러그인) | 무료, 갤럭시 한국어 인식 사용. 추론 |
| API 키 보관 | Android Keystore 기반 보안 저장소 | 평문 저장 금지 |
| 서버 | 구독을 할 때만. Spring Boot, 기존 Oracle Cloud에 배포 | 결제 검증과 LLM 프록시 |

쓰지 않는 것과 이유:

- Next.js: 이 앱은 오프라인 클라이언트라서 서버 렌더링이 할 일이 없다. Vite가 더 단순하다.
- Tauri 2 모바일: HOP가 Tauri 2라 코드 재사용이 매력적이지만, HOP는 데스크톱 전용이고 Rust 안드로이드 빌드 부담이 크다. rhwp는 npm 패키지로 충분하다.
- React Native: 렌더러가 전부 웹이라 결국 WebView 안에 넣게 된다. 다리 하나가 더 생길 뿐이다.

## 데이터 형태

코드보다 먼저 정할 타입이다. 2단계 수동 수정과 3단계 AI 수정이 같은 `EditOp`를 쓴다.

```ts
// 포맷은 확장자가 아니라 시그니처 판별 결과
type DocFormat = 'hwp' | 'hwpx' | 'pdf' | 'docx' | 'doc' | 'xlsx' | 'xls' | 'pptx' | 'ppt';

type OpenedDoc = {
  id: string;
  name: string;
  format: DocFormat;
  bytes: Uint8Array;
  sourceUri: string; // content:// 원본, 덮어쓰지 않는다
};

// 포맷별 엔진은 표 하나에 등록한다. 화면 코드에 포맷 분기를 흩뿌리지 않는다.
type FormatEngine = {
  formats: DocFormat[];
  render: (doc: OpenedDoc, container: HTMLElement) => Promise<void>;
  supportedOps: EditOp['kind'][]; // 빈 배열이면 보기 전용
  apply?: (doc: OpenedDoc, ops: EditOp[]) => Promise<Uint8Array>; // 새 바이트를 돌려준다
};

type EditOp =
  | { kind: 'setCell'; sheet: string; cell: string; input: CellInput }      // XLSX: "B3"
  | { kind: 'fillField'; field: string; text: string }                      // HWP 누름틀
  | { kind: 'replaceText'; find: string; replace: string; nth?: number };   // HWP, DOCX
```

AI 쪽은 이 `EditOp[]`를 도구 호출(tool calling) 결과로만 받는다. AI가 파일을 직접 고치지 않는다.

`CellInput`은 칸에 넣을 값이다. 숫자와 글자를 문자열 하나로 받지 않고 나눠 받는다. "001" 같은 글자가 숫자 1로 바뀌지 않게 하려는 것이다.

```ts
type CellInput =
  | { kind: 'number'; value: number }
  | { kind: 'text'; value: string }
  | { kind: 'empty' };                    // 값만 지우고 칸 서식은 남긴다
```

XLSX 칸 고치기의 실제 형태는 `src/engines/sheet/edit.ts`에 있다. `setCell`은 `CellEdit`(`{ at: { sheet, cell }, input }`)와 같은 내용이다.

## AI 설계 (3단계)

흐름:

```
음성 또는 글 입력: "B3 금액을 150만원으로 바꿔 줘"
  → 문서 요약 전송 (시트 이름, 셀 범위, HWP 누름틀 목록, 문단 일부)
  → LLM이 EditOp[] 반환
  → 앱이 바뀌는 곳을 표시하고 확인을 받음
  → 확인하면 적용, 사본 저장
```

rhwp에는 이미 누름틀 채우기(`PutFieldText`, MCP의 `hwp_fill_fields`)와 검색 기능이 있다. HWP가 AI 수정에 가장 유리한 포맷이다.

LLM 공급자는 OpenAI 호환 인터페이스 하나 뒤에 둔다. DeepSeek, 다른 저가 모델, 개인 키를 설정만 바꿔 갈아 끼운다.

### 개인 API 키 방식

- 앱이 기기에서 바로 LLM API를 부른다. 서버가 필요 없다.
- 현실적으로 아버지가 API 키를 발급하고 충전하기는 어렵다. 이 방식은 사실상 개발자 본인이 키를 넣어 드리는 방식이다. 한 사람이 쓰기에는 이것으로 충분하다.

### 구독 방식의 문제

1. Play 스토어에서 디지털 기능을 파는 구독은 Google Play 결제를 써야 한다. 서버가 구매 토큰을 Google Play Developer API로 검증하고, 갱신과 해지 알림(RTDN)을 받아야 한다.
2. 앱에 공용 키를 넣으면 추출당한다. 그래서 LLM 호출은 반드시 서버를 거치고, 사용자별 사용량 제한이 필요하다.
3. 유료 판매에는 사업자등록, 통신판매업 신고, 개인정보처리방침이 따라온다(추론, 확정 전 확인 필요).
4. DeepSeek 공식 API를 쓰면 거래처 문서 내용이 중국 서버로 간다. 개인정보보호위원회는 2025년 4월 딥시크의 동의 없는 국외 이전을 지적하고 시정을 명령했다. 거래처가 보낸 견적서, 계약서, 개인정보가 담긴 문서를 보내는 것은 아버지 사업에도 위험하다.

대안: DeepSeek 오픈 가중치를 미국이나 국내 클라우드에서 호스팅한 API를 쓰거나, 다른 저가 모델을 쓴다. 공급자 인터페이스를 하나로 두면 이 결정은 나중에 바꿀 수 있다.

권하는 순서: 아버지 한 사람용으로 개인 키 방식을 먼저 완성한다. 실제로 쓰시는 걸 본 뒤에 구독을 판단한다.

## Play 스토어 배포

- 2023년 11월 13일 이후 만든 개인 개발자 계정은 테스터 12명이 14일 연속 참여한 비공개 테스트를 거쳐야 프로덕션에 올릴 수 있다(Google 공식 도움말). 조직 계정은 예외다.
- 아버지 한 사람이 목적이면 APK를 직접 설치하거나 Play 내부 테스트 트랙으로 충분하다. 내부 테스트는 위 14일 조건에 들지 않지만 설치 자체는 된다.
- 스토어 공개 시 개인정보처리방침 URL과 데이터 보안 양식이 필요하다. AI 기능이 문서를 외부로 보내므로 이 내용을 양식에 적어야 한다.

## 개발 기기 전략

순서는 세 단계다.

1. **데스크톱 브라우저 (지금).** 렌더러는 전부 웹 코드라서 Vite 개발 서버와 브라우저 모바일 화면으로 대부분 확인된다. 설치할 것이 없고, Claude가 직접 열어 보고 고칠 수 있다. 안드로이드 글꼴은 `font-aliases.css`로 흉내 낸다.
2. **Android SDK 명령줄 도구 + 에뮬레이터 (패키징 때).** Android Studio IDE 전체는 필요 없다. Capacitor는 `npx cap run android`로 Gradle 빌드와 설치를 하고, WebView 디버깅은 PC Chrome의 `chrome://inspect`로 한다. SDK, 플랫폼 도구, 에뮬레이터, 시스템 이미지만 설치한다.
3. **실제 갤럭시 (마지막).** 아래 "에뮬레이터로 확인할 수 없는 것"만 본다.

PWA(웹 앱 설치)로는 2단계를 대신할 수 없다. 다른 앱에서 파일을 열 때 연결 앱 목록에 뜨려면 안드로이드 앱의 intent-filter가 있어야 한다.

갤럭시가 손에 있다면 폰의 Chrome으로 PC의 개발 서버를 와이파이로 열어 실제 안드로이드 글꼴을 바로 볼 수 있다(`vite --host`). 다만 개발 서버의 샘플 파일이 같은 네트워크에 열리므로 사용자가 허락할 때만 쓴다.

에뮬레이터로 확인할 수 있는 것:

- 문서 렌더링. 에뮬레이터의 WebView도 갤럭시와 같은 Android System WebView(Chromium)다. 그래서 rhwp, pdf.js, 엑셀과 PPTX 렌더링 결과가 거의 같게 나온다(추론).
- 파일 열기 흐름. `adb push`로 샘플을 넣고 Files 앱이나 Chrome 다운로드에서 열면 intent 수신과 "항상" 지정을 확인할 수 있다.
- 화면 크기. 갤럭시와 비슷한 해상도와 글자 크기 설정으로 기기 프로필을 만든다.

에뮬레이터로 확인할 수 없는 것:

- 삼성 키보드의 한글 조합 입력. 에뮬레이터에는 Gboard가 들어 있다. HWP 직접 편집(Phase 2)에서 중요하다.
- 삼성 "내 파일" 앱과 삼성 인터넷이 넘기는 MIME 타입. 구글 Files 앱과 다를 수 있다.
- One UI의 연결 앱 선택 창과 기본 앱 설정 화면.
- 저사양 기기 속도. 33장짜리 시공계획서 같은 큰 파일에서 확인한다.

이 PC에서 에뮬레이터를 쓰려면 Windows 하이퍼바이저 플랫폼(WHPX)을 켜야 한다. AMD CPU도 이 방식으로 가속된다(추론, 설치 때 확인).

## 단계 계획

각 단계는 실기기에서 확인하는 조건으로 끝난다.

### Phase 0a. 브라우저 렌더링 검증 (완료)

결과는 위 "Phase 0a 결과". 아래 질문 중 3번에 답했다.

### Phase 0b. 기기 검증

남은 질문에 답한다. 1번과 4번은 에뮬레이터, 2번과 4번의 삼성 앱 부분은 실기기에서 본다.

1. rhwp가 안드로이드 WebView에서 한글 글꼴과 함께 제대로 그려지는가. rhwp는 `measureTextWidth`로 글자 폭을 재서 배치한다. 글꼴이 바뀌면 줄바꿈이 어긋난다.
2. `@rhwp/editor`가 터치와 삼성 키보드 한글 조합 입력에서 쓸 만한가. HOP 문서도 IME 문제를 미해결로 적어 두었다.
3. 실제 거래처 파일 5~10개가 각 렌더러에서 얼마나 맞게 나오는가. 특히 PPTX와 옛 형식.
4. 내 파일, 카카오톡, Gmail, 삼성 인터넷이 각 형식을 어떤 MIME으로 넘기는가. 이 앱이 연결 앱 후보에 뜨는가, "항상" 지정이 유지되는가.

종료 조건: 샘플 파일별 "열림/깨짐/안 열림" 표와 스크린샷.

### Phase 1. 뷰어

포맷 판별, 엔진 표, 최근 파일, 큰 글씨, 확대와 가로 보기, Capacitor 포장과 intent 수신까지 만들었다(위 "Phase 1 화면", "안드로이드 포장"). 남은 것은 실기기 확인, 앱 아이콘, 서명된 릴리스 빌드다. 종료 조건: 내 파일, 카카오톡, Gmail, 삼성 인터넷 다운로드에서 샘플 파일을 열면 "항상" 지정 뒤 모두 이 앱으로 바로 열린다.

### Phase 2. 수정

HWP는 rhwp 에디터, XLSX는 셀 값 수정, DOCX는 글자 바꾸기. 모두 사본 저장. 종료 조건: 수정한 파일을 PC의 한글과 Excel에서 다시 열어 내용과 서식이 유지된다.

#### XLSX 칸 고치기 (2026-12-21, 측정)

방식은 원본 zip에서 바뀐 시트 XML과 `workbook.xml`만 문자열로 고치는 것이다. 나머지 파트는 바이트 그대로 둔다. ExcelJS로 통째로 다시 쓰면 샘플 하나에서 외부 링크 파트 6개, 인쇄 설정, calcChain, 정의된 이름 대부분이 사라져서 그 방식은 버렸다.

1. 사용자가 고친 칸의 `<c>`만 바꾼다. 서식 번호(`s`)는 남긴다. 숫자는 `<v>`, 글자는 `t="inlineStr"`로 쓴다. 칸이나 행이 없으면 순서를 지켜 새로 넣는다. 수식 칸은 고치지 못하게 막는다.
2. 고친 파일을 ExcelJS로 읽기만 해서 수식을 얻고(공유 수식은 칸마다 풀어 준다), [fast-formula-parser](https://github.com/LesterLyu/fast-formula-parser) 1.0.19(MIT)로 모두 다시 계산한다. 결과가 바뀐 수식 칸의 `<v>`만 고치고 `<f>`는 건드리지 않는다.
3. 외부 통합문서 참조, `TODAY` 같은 휘발 함수, 순환 참조, 계산 실패는 저장된 값을 그대로 둔다. Excel이 열 때 다시 계산하도록 `<calcPr fullCalcOnLoad="1">`을 넣는다.

알게 된 것:

- ExcelJS는 결과가 0인 수식의 저장값(`<v>0</v>`)을 값 없음으로 읽는다. 그래서 저장된 결과는 시트 XML에서 직접 읽는다.
- fast-formula-parser는 한글 정의된 이름(예: `합계`)을 읽지 못한다. 수식 안에서 영문 별칭으로 바꿔 넘긴다. 한글 시트 이름은 따옴표가 없어도 읽는다.
- 한 계산기로 수식 안의 다른 수식을 다시 계산하면 위치 정보가 섞인다. 재귀 깊이마다 계산기를 하나씩 둔다.

샘플 xlsx 2개(`tools/check-xlsx-edit.mjs`, 수식이 참조하는 숫자 칸 하나를 바꿈):

| 샘플 | 수식 칸 | 다시 계산된 칸 | 저장값 유지 | 같은 값을 넣었을 때 바뀐 칸 | 바뀐 파트 |
| --- | --- | --- | --- | --- | --- |
| `견적서 A.xlsx` | 81 | 25 | 0 | 0 | `workbook.xml`, 시트 2개 |
| `견적서 B.xlsx` | 76 | 14 | 1(`TODAY`) | 0 | `workbook.xml`, 시트 2개 |

고친 파일을 이 PC의 Excel(COM)로 열었다. 두 파일 모두 복구 없이 열렸고, Excel이 다시 계산한 수식 값이 파일에 쓴 값과 81/81, 75/76 같았다. 다른 하나는 `TODAY` 칸이다. 비교로 `calcPr` 자리를 일부러 틀린 파일은 Excel이 열지 못했다. 외부 링크와 인쇄 설정 파트는 바이트가 같다.

화면(`src/screens/SheetEditUi.tsx`, 상태는 `src/app/sheet-edit.ts`):

- 헤더의 "고치기"를 누르면 칸 고르기 모드가 된다. 이 모드에서는 두 번 톡 확대를 끄고, 한 번 누르면 그 칸의 창이 아래에서 올라온다. 두 손가락 확대는 그대로 된다.
- 상태는 Zustand 스토어 하나에 모드(`off`, `pick`, `cell`, `working`, `leave`)와 edits, 마지막 결과로 둔다. 안드로이드 뒤로 버튼도 이 스토어에 물어 고친 내용이 있으면 확인 창을 띄운다.
- 고칠 때마다 새 바이트로 다시 그리고, 배율과 스크롤 위치는 이어 간다. 바꾼 칸과 다시 계산된 칸은 CSS 테두리로 표시한다.
- "저장해서 보내기"는 사본을 최근 문서에 넣고, 안드로이드에서는 `IncomingFilePlugin.shareDocument`로 앱 캐시(`shared/`)에 쓴 뒤 FileProvider URI로 공유 창을 띄운다. 브라우저에서는 내려받기로 대신한다.

남은 제한:

- `.xls`는 고치지 못한다.
- 날짜 서식 칸은 일련번호(숫자)로 고친다. 날짜 입력 칸은 아직 없다.
- 배열 수식은 다시 계산하지 않고 저장값을 둔다. 배열 수식 범위 안의 칸을 고치는 것도 막지 않는다.
- 수식이 수식을 부르는 사슬이 수천 단계로 길면 재귀가 깊어진다. 견적서 크기에서는 문제가 없다.

### Phase 3. AI

개인 키 설정, 음성 입력, `EditOp` 도구 호출, 변경 미리보기. 종료 조건: 음성 명령 10개 중 몇 개가 의도대로 적용됐는지 숫자로 기록한다.

### Phase 4. 구독 (선택)

Phase 3를 실제로 쓰신 뒤에 판단한다.

## 지금 필요한 것

- 샘플 파일은 받았다(위 "샘플 문서 분석"). 실제 거래처 Word 파일이 생기면 추가한다.
- Android SDK, JDK 21, 에뮬레이터는 설치했다(위 "안드로이드 포장"). 이 PC는 WHPX 가속이 이미 켜져 있었다.
- 실제 갤럭시는 Phase 2 HWP 편집과 아버지께 드리기 전 확인 때만 필요하다.

## 출처

- rhwp: https://github.com/edwardkim/rhwp (MIT, npm `@rhwp/core`, `@rhwp/editor`)
- HOP: https://github.com/golbin/hop (MIT, Tauri 2 데스크톱), 개발 문서 `docs/DEVELOPMENT.md`
- Google Play 비공개 테스트 요건: https://support.google.com/googleplay/android-developer/answer/14151465
- 개인정보보호위원회 딥시크 점검 결과: https://www.korea.kr/news/policyNewsView.do?newsId=156686001
- 옛 Office 형식 변환 정리: https://www.besthub.dev/articles/open-file-viewer-v0-1-48-finally-cracking-legacy-doc-xls-ppt-preview-in-the-browser-6df55dc96803
- PPTX 렌더러 후보: https://github.com/gptsci/pptxviewjs
- 폴라리스 뷰어 광고 관련 사용자 글: https://r1.community.samsung.com/t5/%EA%B0%A4%EB%9F%AD%EC%8B%9C-s/hwp-%ED%95%9C%EA%B8%80-%EB%B7%B0%EC%96%B4-%EC%97%90%EB%94%94%ED%84%B0-%EB%AD%98%EB%A1%9C-%EC%93%B0%EC%8B%9C%EB%82%98%EC%9A%94/m-p/25602377/highlight/true
