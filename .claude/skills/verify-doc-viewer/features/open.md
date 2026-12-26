# 문서 열기

xlsx, xls, docx, hwp, pptx, pdf, html 을 한 앱에서 연다. PPT, PDF, HTML 은 보기만 한다.

## Sub-features

- `open-formats` 여섯 형식을 그린다.
- `open-jump` 시트나 쪽을 골라 바로 간다.
- `open-refused` 열 수 없는 파일은 까닭을 알려 준다.
- `open-link` 워드 속 링크를 누르면 가는 곳을 보여 주고 묻는다. 시험 문서는 `tmp-링크.docx`.
- `open-html` HTML 과 보안 HTML 은 인터넷을 막은 별도 창에서 연다. 에뮬레이터에서만 볼 수 있다.

## How to get to it (user POV)

- 첫 화면에서 "파일 열기"를 누르고 파일을 고른다.
- 첫 화면의 최근에 본 문서를 누른다. [최근에 본 문서](recent-list.md)에서 본다.
- 휴대폰의 내 파일이나 카카오톡에서 문서를 누르고 이 앱을 고른다. 휴대폰에서만 볼 수 있다.

## Driving it with drive-app

Preconditions:

- [준비](README.md#준비)를 마쳤다.

- **여섯 형식.** 하나씩 열고 뒤로 나온다. 모든 단계가 `됨`이고, 캡처마다 문서 글이 네모 없이 보인다. 마지막 캡처의 목록에 여섯 문서가 있다.

  ```bash
  node tools/drive-app.ts run open-formats "open .screen/docs/tmp-엑셀.xlsx" "see 품목" "tap 뒤로" "open .screen/docs/tmp-옛엑셀.xls" "tap 뒤로" "open .screen/docs/tmp-워드.docx" "scroll-to 위와 같이 신청합니다." "see 위와 같이 신청합니다." "tap 뒤로" "open .screen/docs/tmp-한글.hwp" "tap 뒤로" "open .screen/docs/tmp-슬라이드.pptx" "tap 뒤로" "open .screen/docs/tmp-문서.pdf" "tap 뒤로" "see tmp-문서.pdf"
  ```

- **바로 가기.** 아래의 "1 / 9시트"를 누르고 시트를 고른다. 일곱째 시트가 화면에 보인다.

  ```bash
  node tools/drive-app.ts run open-jump "open .screen/docs/tmp-엑셀.xlsx" "tap 1 / 9시트, 바로 가기" "tap 시트7" "see 7번째 시트"
  ```

- **열 수 없는 파일.** 글 파일을 고른다. 빈 화면이 아니라 안내가 나온다.

  ```bash
  printf '그냥 글' > .screen/docs/tmp-글.txt
  node tools/drive-app.ts run open-refused "pick .screen/docs/tmp-글.txt" "see 이 파일은 볼 수 없어요"
  ```

- **HTML.** 브라우저에서는 열지 않고 안내만 나온다. 창은 `:html` 프로세스의 `HtmlActivity`라서 에뮬레이터에 릴리스 APK 를 깔고 본다. 마지막 줄이 `11가지 가운데 11가지 됨`이다. 필요한 것은 [TESTING.md](../../../../docs/TESTING.md)의 "HTML 창 확인"에 있다.

  ```bash
  node tools/drive-app.ts run open-html "pick .screen/docs/tmp-보안.html" "see HTML 문서는 휴대폰 앱에서만 열려요"
  node tools/check-html.ts emulator-5580
  ```

## Gotchas

- 한글, PPT, PDF 의 글은 그림으로 그려져서 `see`로 찾지 못할 수 있다. 캡처를 눈으로 본다.
- `open`은 다 그려질 때까지 기다린다. 열 수 없는 파일에는 `pick`을 쓴다.
- `see`는 지금 화면에 보이는 글만 인정한다. 아래쪽 글은 `scroll-to`로 먼저 내린다.
- PC 와 휴대폰은 글꼴이 달라서 줄이 다른 곳에서 바뀔 수 있다.
- 한글과 워드의 "PDF" 단추는 안드로이드에서만 된다. 이 도구로 누르면 만들지 못했다고 나온다. `npx playwright test pdf.spec`과 에뮬레이터로 본다.
