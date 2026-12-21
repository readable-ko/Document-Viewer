import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { useDocStore } from './store';

// 안드로이드에서 다른 앱이 "열기"로 넘긴 문서를 받는다. 네이티브 쪽은 IncomingFilePlugin.java.
// 네이티브가 파일을 앱 캐시에 복사해 두고 경로만 알려 주면, 여기서 로컬 서버로 바이트를 읽는다.

type FileOpenedEvent = { path?: string; name?: string; mime?: string; error?: string };

type IncomingFilePlugin = {
  addListener(event: 'fileOpened', listener: (e: FileOpenedEvent) => void): Promise<PluginListenerHandle>;
  // 앱 캐시에 파일을 쓰고 안드로이드 "공유" 창을 띄운다
  shareDocument(options: { name: string; mimeType: string; base64: string }): Promise<void>;
};

const IncomingFile = registerPlugin<IncomingFilePlugin>('IncomingFile');

export type IncomingError = { message: string };

export async function listenForIncomingFiles(onError: (e: IncomingError) => void): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) return () => {};
  const handle = await IncomingFile.addListener('fileOpened', async (e) => {
    try {
      if (e.error || !e.path) throw new Error(e.error ?? '파일 경로를 받지 못했어요');
      const res = await fetch(Capacitor.convertFileSrc(e.path));
      if (!res.ok) throw new Error(`파일을 읽지 못했어요 (${res.status})`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      await useDocStore.getState().openDocument({ name: e.name ?? '문서', bytes, source: 'intent' });
    } catch (err) {
      onError({ message: err instanceof Error ? err.message : String(err) });
    }
  });
  return () => void handle.remove();
}

// 고친 문서를 다른 앱(카카오톡 등)으로 보낸다. 브라우저(개발 서버)에서는 내려받기로 대신한다
export async function shareDocument(name: string, bytes: Uint8Array, mimeType: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await IncomingFile.shareDocument({ name, mimeType, base64: toBase64(bytes) });
    return;
  }
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
