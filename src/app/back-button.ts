import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { editStoreFor } from './edit-stores';
import { useDocStore } from './store';

// 안드로이드 뒤로 버튼(뒤로 제스처 포함). WebView 기록에 맡기지 않는다.
// 다른 앱에서 열린 문서는 사용자 터치 없이 기록이 추가되는데, Chromium은 뒤로 갈 때 그런 기록을 건너뛴다.
// 그래서 문서를 보고 있으면 닫고, 첫 화면이면 안드로이드 기본 동작처럼 앱을 뒤로 보낸다.
// 고친 내용이 있으면 닫기 전에 확인 창을 띄운다.
// 고친 내용과 상관없는 창(바로 가기 목록 등)이 떠 있으면 그 창부터 닫는다
let closeTop: (() => void) | null = null;
export function interceptBack(close: () => void): () => void {
  closeTop = close;
  return () => {
    if (closeTop === close) closeTop = null;
  };
}

export async function listenForBackButton(): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) return () => {};
  const handle = await NativeApp.addListener('backButton', () => {
    const { doc } = useDocStore.getState();
    if (closeTop) closeTop();
    else if (doc) editStoreFor(doc.format).getState().requestLeave();
    else void NativeApp.minimizeApp();
  });
  return () => void handle.remove();
}
