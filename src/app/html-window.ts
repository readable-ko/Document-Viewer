import { Capacitor, registerPlugin } from '@capacitor/core';
import { toBase64 } from '@/lib/base64';

// HTML 은 앱 화면에서 그리지 않는다. 비밀번호를 푸는 스크립트를 실행해야 해서 인터넷을 막은 별도 창에서 연다.
// 네이티브 쪽은 HtmlPlugin.java 와 HtmlActivity.java
type HtmlPlugin = { open(options: { name: string; base64: string }): Promise<void> };

const Html = registerPlugin<HtmlPlugin>('Html');

export async function openHtmlWindow(name: string, bytes: Uint8Array): Promise<void> {
  if (!Capacitor.isNativePlatform()) throw new Error('HTML 문서는 휴대폰 앱에서만 열려요');
  await Html.open({ name, base64: toBase64(bytes) });
}
