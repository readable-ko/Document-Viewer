# 엑셀 칸 고치기

xlsx 나 xls 의 칸 값을 바꾸면 관련된 수식이 다시 계산된다. 원본은 그대로 두고 고친 사본을 보낸다.

## Sub-features

- `edit-sheet` 칸을 고치고 다시 계산하고 사본을 보낸다.
- `edit-old` 옛 엑셀(xls)을 고치면 xlsx 사본이 나간다.
- `edit-formula` 수식 칸은 수식을 보여 주고 고치지 못하게 한다.
- `edit-resume` 고치던 중에 앱이 꺼져도 이어서 고친다. 저장하지 않고 나가면 버린다.

## How to get to it (user POV)

- 엑셀 문서를 열고 "고치기"를 누른 뒤 칸을 누른다.
- 최근에 본 문서에서 "고치던 내용이 있어요"가 붙은 문서를 누른다.

## Driving it with drive-app

Preconditions:

- [준비](README.md#준비)를 마쳤다.
- `tmp-엑셀.xlsx`의 "견적" 시트는 B2 수량 3, B3 단가 1500, B4 금액 `=B2*B3`이다.

- **고치고 보내기.** 수량을 7 로 바꾸고 보낸 다음 사본을 연다. 금액이 10,500 이 되고, 사본에서도 10,500 이고, 목록에 "고친 문서"가 보인다.

  ```bash
  node tools/drive-app.ts run edit-sheet "open .screen/docs/tmp-엑셀.xlsx" "see-cell 견적!B4=4,500" "tap 고치기" "cell 견적!B2" "fill 새 값=7" "tap 바꾸기" "see-cell 견적!B4=10,500" "see 바뀐 칸 1개" "send tmp-엑셀_수정.xlsx" "tap 뒤로" "see 고친 문서" "open .screen/evidence/edit-sheet/tmp-엑셀_수정.xlsx" "see-cell 견적!B4=10,500"
  ```

- **옛 엑셀.** 을지의 단가를 바꾼다. 갑지의 한글 금액이 바뀌고 `_수정.xlsx` 사본이 나간다.

  ```bash
  node tools/drive-app.ts run edit-old "open .screen/docs/tmp-옛엑셀.xls" "tap 고치기" "see 새 엑셀 파일(.xlsx)로 저장돼요" "cell 을지!C2" "fill 새 값=246000" "tap 바꾸기" "see-cell 갑지!B4=일금 사백일십일만이천원정" "send tmp-옛엑셀_수정.xlsx" "tap 뒤로" "open .screen/evidence/edit-old/tmp-옛엑셀_수정.xlsx" "see-cell 을지!D6=4,112,000"
  ```

- **수식 칸.** 금액 칸을 누른다. 수식이 보이고 입력칸은 없다.

  ```bash
  node tools/drive-app.ts run edit-formula "open .screen/docs/tmp-엑셀.xlsx" "tap 고치기" "cell 견적!B4" "see =B2*B3"
  ```

- **이어 고치기와 버리기.** 고친 뒤 앱을 껐다 켜고 목록에서 연다. 고친 값이 남아 있다. 저장하지 않고 나가면 표시가 없어진다.

  ```bash
  node tools/drive-app.ts run edit-resume "open .screen/docs/tmp-엑셀.xlsx" "tap 고치기" "cell 견적!B2" "fill 새 값=7" "tap 바꾸기" "see-cell 견적!B4=10,500" "restart" "see 고치던 내용이 있어요" "recent tmp-엑셀.xlsx" "see-cell 견적!B4=10,500" "tap 뒤로" "tap 저장하지 않고 나가기" "gone 고치던 내용이 있어요"
  ```

## Gotchas

- 화면의 값은 칸 서식을 따른다. 1500 을 넣어도 서식에 따라 `1,500`으로 보인다.
- 브라우저에는 공유 창이 없어서 "저장해서 보내기"가 파일을 내려받는다. 공유 창은 휴대폰에서 본다.
- 파일이 맞는지는 사본을 다시 열어 본다. "저장했어요" 안내만으로는 모른다.
