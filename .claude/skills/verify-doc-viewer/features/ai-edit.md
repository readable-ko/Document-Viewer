# AI에게 말로 고치기

고칠 곳을 말이나 글로 부탁하면 AI가 찾고, 사용자가 바뀔 곳을 확인한 뒤 바꾼다. 엑셀, 한글, 워드에서 된다.

## Sub-features

- 처음 쓸 때 동의와 OpenAI 키 받기
- 부탁 적기와 말하기, AI가 되물으면 덧붙여 답하기
- 바뀔 곳 확인, 빠졌을 수 있는 칸 함께 바꾸기, 한 번에 되돌리기
- 키 바꾸기와 지우기, 개인정보 안내

## How to get to it (user POV)

- 문서를 열고 "고치기", 아래 띠의 "AI에게 말로 고치기"를 누른다.
- 키와 개인정보 안내는 첫 화면 맨 아래에 있다.

## Driving it with drive-app

`tools/drive-app.ts`에는 AI의 가짜 답이 없어서 이 기능을 끝까지 누를 수 없다. 화면은 테스트로 본다.

```powershell
npx playwright test tests/screen/ai.spec.ts
```

AI가 말을 알아듣는지는 `node tools/ai-eval.ts luna medium`으로 본다. 돈이 조금 든다.

키 보관, 인터넷 연결, 받아쓰기 창은 안드로이드에서만 된다. 에뮬레이터에 아무 글자로 된 `sk-` 키를 넣고 보내면 "AI 키가 맞지 않거나"가 나와야 한다.

## Gotchas

- 진짜 키를 대신 넣거나 읽지 않는다. 진짜 답은 키 주인이 직접 넣고 본다.
- 부탁하는 창에는 가짜 문서만 쓴다. 보내기를 누르면 문서의 글이 OpenAI로 간다.
