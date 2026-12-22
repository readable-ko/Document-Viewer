# Play 스토어에 올리기

내부 테스트로 먼저 나눠 준다. 이메일로 등록한 사람만(최대 100명) Play 스토어에서 설치할 수 있고, 데이터 보안 양식 없이 시작할 수 있다. 새 버전은 올린 뒤 몇 분 안에 받을 수 있지만, 처음에는 링크가 열리기까지 몇 시간 걸릴 수 있다.

## 올리는 순서

1. **개발자 계정 만들기.** <https://play.google.com/console>에서 만든다. 등록비는 25달러이고 한 번만 낸다. 본인 이름의 신분증과 카드가 필요할 수 있고, 정보가 맞지 않으면 등록비를 돌려받지 못한다. 개인 계정은 Play Console 모바일 앱으로 안드로이드 기기도 확인받아야 한다.
2. **앱 만들기.** 이름은 `영광의 모든 문서 보기`, 언어는 한국어, 종류는 앱, 가격은 무료로 한다. 패키지 이름을 물으면 `io.github.readable_ko.docviewer`를 넣는다. 패키지 이름은 나중에 바꿀 수 없다.
3. **테스터 등록.** 테스트 및 출시 > 테스트 > 내부 테스트에서 이메일 목록을 만든다. 받을 사람의 휴대폰 Play 스토어에 로그인된 구글 계정을 넣는다.
4. **파일 올리기.** 내부 테스트에서 새 버전을 만들고 `android/app/build/outputs/bundle/release/app-release.aab`를 올린다. 앱 서명 키는 Google이 만드는 기본값을 쓴다. 출시 노트는 아래 글을 넣는다.
5. **링크 보내기.** 출시한 뒤 테스터 탭의 링크를 복사해 보낸다. 받은 사람은 링크에서 참여를 누르고 Play 스토어에서 설치한다. 처음 48시간까지는 앱 이름이 임시 이름으로 보일 수 있다.

APK로 설치한 앱이 있으면 먼저 지운다. Google이 만든 키로 서명한 앱은 APK와 서명이 달라서 덮어쓸 수 없다. 지우면 최근 문서 목록도 사라진다.

## 스토어에 넣을 글

앱 이름(30자까지)

```text
영광의 모든 문서 보기
```

간단한 설명(80자까지)

```text
한글, 워드, 엑셀, PPT, PDF를 앱 하나로 보고, 글자를 고쳐 바로 보내세요.
```

자세한 설명(4,000자까지)

```text
휴대폰으로 받은 문서를 앱 하나로 엽니다. 글자와 버튼이 커서 보기 편합니다.

볼 수 있는 파일
- 한글: hwp, hwpx
- 워드: docx
- 엑셀: xlsx, xls
- 파워포인트: pptx
- PDF

고칠 수 있는 파일
- 엑셀(xlsx): 칸을 눌러 값을 바꾸면 합계를 다시 계산합니다.
- 한글(hwp), 워드(docx): 문단을 눌러 글자를 바꿉니다.
- 원본은 그대로 두고, 고친 사본을 만들어 다른 앱으로 보냅니다.

문서는 휴대폰 안에서만 엽니다. 서버로 보내지 않습니다.

알아 두실 점
- 예전 형식인 doc와 ppt는 열 수 없습니다.
- 그림이 함께 든 문단처럼 고칠 수 없는 곳은 앱이 알려 줍니다.
- 휴대폰에 없는 글꼴은 비슷한 글꼴로 바꿔 보여 줍니다.
```

출시 노트

```text
첫 버전입니다. 한글, 워드, 엑셀, PPT, PDF를 볼 수 있고 엑셀, 한글, 워드는 고칠 수 있습니다.
```

## 이미지

| 넣을 곳 | 파일 |
| --- | --- |
| 앱 아이콘 | `store/icon-512.png` |
| 그래픽 이미지 | `store/feature-1024x500.png` |
| 휴대전화 스크린샷 | `store/screenshots/` 6장 |

아이콘과 그래픽 이미지는 `node tools/make-store-assets.mjs`로 다시 만든다. 앱 아이콘 벡터를 읽어서 그리므로 앱 아이콘과 늘 같다. 스크린샷은 1080×2400이고, 긴 변이 짧은 변의 2.3배를 넘으면 올릴 수 없다. 스토어 추천 영역까지 노린다면 9:16(1080×1920) 4장이 필요하다. 스크린샷 속 상호와 금액은 지어낸 것이다.

## 새 버전 올리기

`android/app/build.gradle`의 `versionCode`를 1 올리고 `versionName`을 바꾼 뒤 `gradlew bundleRelease`로 다시 만든다. Play는 이미 올린 `versionCode`를 다시 받지 않는다.

## 전체 공개로 바꿀 때 남은 일

- 비공개 테스트에 테스터 12명이 14일 연속 참여해야 한다. 2023년 11월 13일 이후에 만든 개인 계정의 조건이다.
- 개인정보처리방침 주소와 데이터 보안 양식을 넣는다.
- PPT를 그리는 pptx-preview는 소스가 공개되어 있지 않다. 배포 조건을 다시 확인한다.

## 참고

- 계정 등록: <https://support.google.com/googleplay/android-developer/answer/6112435>
- 앱 만들기: <https://support.google.com/googleplay/android-developer/answer/9859152>
- 내부 테스트: <https://support.google.com/googleplay/android-developer/answer/9845334>
- 이미지 규격: <https://support.google.com/googleplay/android-developer/answer/9866151>
- 개인 계정 테스트 조건: <https://support.google.com/googleplay/android-developer/answer/14151465>
