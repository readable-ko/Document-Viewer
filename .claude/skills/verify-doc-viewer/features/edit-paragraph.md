# 워드와 한글 문단 고치기

docx 와 hwp 의 문단 글을 바꾼다. 원본은 그대로 두고 고친 사본을 보낸다.

## Sub-features

- `edit-docx` 워드 문단을 고쳐 보낸다.
- `edit-hwp` 한글 문단을 고쳐 보낸다.
- `edit-locked` 보낸 곳에서 잠근 문서는 고칠 수 없다고 알려 준다.

## How to get to it (user POV)

- 워드나 한글 문서를 열고 "고치기"를 누른 뒤 문단이나 표의 칸을 누른다.

## Driving it with drive-app

Preconditions:

- [준비](README.md#준비)를 마쳤다.

- **워드.** 마지막 문단을 고쳐 보내고 사본을 연다. 사본에 고친 글이 보인다.

  ```bash
  node tools/drive-app.ts run edit-docx "open .screen/docs/tmp-워드.docx" "tap 고치기" "text 위와 같이 신청합니다." "fill 고칠 글=위와 같이 다시 신청합니다." "tap 바꾸기" "see 고친 곳 1개" "send tmp-워드_수정.docx" "tap 뒤로" "open .screen/evidence/edit-docx/tmp-워드_수정.docx" "scroll-to 위와 같이 다시 신청합니다." "see 위와 같이 다시 신청합니다."
  ```

- **한글.** 좌표 150,266 의 문단을 고쳐 보내고 사본에서 같은 자리를 누른다. 고치는 창에 고친 글이 들어 있다.

  ```bash
  node tools/drive-app.ts run edit-hwp "open .screen/docs/tmp-한글.hwp" "tap 고치기" "hwp 150,266" "see-field 고칠 글=위와 같이 신청합니다." "fill 고칠 글=위와 같이 다시 신청합니다." "tap 바꾸기" "send tmp-한글_수정.hwp" "tap 뒤로" "open .screen/evidence/edit-hwp/tmp-한글_수정.hwp" "tap 고치기" "hwp 150,266" "see-field 고칠 글=위와 같이 다시 신청합니다."
  ```

- **잠긴 문서.** 문단을 누른다. 입력칸 대신 까닭이 나온다.

  ```bash
  cp src/engines/testdata/docx-locked.docx .screen/docs/tmp-잠긴워드.docx
  node tools/drive-app.ts run edit-locked "open .screen/docs/tmp-잠긴워드.docx" "tap 고치기" "text 위와 같이 신청합니다." "see 이 문서는 보낸 곳에서 고치지 못하게 잠가 두었어요."
  ```

## Gotchas

- 한글은 글을 그림으로 그려서 글로 찾아 누를 수 없다. 좌표는 첫 쪽의 크기를 기준으로 하고 화면 크기와 상관없다.
- 그림, 수식, 링크가 든 문단은 고칠 수 없다. 누르면 까닭이 나온다.
- 삼성 키보드로 한글을 적는 것은 휴대폰에서만 볼 수 있다. `fill`은 글자를 한 번에 넣는다.
