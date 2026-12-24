# 최근에 본 문서

첫 화면에 열었던 문서가 최근 순서로 남는다. 앱이 사본을 갖고 있어서 원래 파일이 없어도 다시 열린다.

## Sub-features

- `recent-list` 이름을 바꾸고 지운다. 앱을 껐다 켜도 그대로다.
- `edit-resume` 고치던 문서를 다시 연다. [엑셀 칸 고치기](edit-sheet.md)에 있다.

## How to get to it (user POV)

- 앱을 켜면 첫 화면에 있다. 문서에서는 "뒤로"를 누른다.
- 이름은 목록의 줄 끝 단추나, 연 문서 위의 이름을 눌러 바꾼다.

## Driving it with drive-app

Preconditions:

- [준비](README.md#준비)를 마쳤다.

- **목록에서 이름 바꾸기와 지우기.** 이름을 바꾸고 껐다 켠 뒤 지운다. 바꾼 이름에 확장자가 그대로 붙고, 지운 뒤에는 껐다 켜도 목록이 비어 있다.

  ```bash
  node tools/drive-app.ts run recent-list "open .screen/docs/tmp-문서.pdf" "tap 뒤로" "tap tmp-문서.pdf 이름 바꾸기와 지우기" "tap 이름 바꾸기" "fill 새 이름=3월 도면" "tap 바꾸기" "see 3월 도면.pdf" "restart" "see 3월 도면.pdf" "tap 3월 도면.pdf 이름 바꾸기와 지우기" "tap 목록에서 지우기" "tap 지우기" "restart" "see 아직 본 문서가 없어요"
  ```

- **연 문서에서 이름 바꾸기.** 문서 위의 이름을 누른다. 문서 위의 이름이 바뀌고 목록에도 같은 이름이 보인다.

  ```bash
  node tools/drive-app.ts run recent-rename-open "open .screen/docs/tmp-문서.pdf" "tap tmp-문서.pdf, 이름 바꾸기" "fill 새 이름=3월 도면" "tap 바꾸기" "see 3월 도면.pdf" "tap 뒤로" "see 3월 도면.pdf"
  ```

## Gotchas

- 이름 칸에는 확장자가 없다. 확장자까지 적으면 두 번 붙는다.
- 원본과 고친 사본의 이름이 같을 수 있다. "고친 문서" 표시로 구분한다.
- 목록은 브라우저마다 따로다. `run`을 새로 하면 비어 있다.
