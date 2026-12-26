import { Capacitor } from '@capacitor/core';

// 파일 이름의 #, ?, % 는 주소에서 다른 뜻이라 그대로 쓰면 다른 파일을 찾는다. Capacitor 는 경로를 바꿔 주지 않는다
export const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

// 네이티브가 앱 캐시에 둔 파일을 읽는다
export async function readNativeFile(path: string): Promise<Uint8Array> {
  const res = await fetch(Capacitor.convertFileSrc(encodePath(path)), { cache: 'no-store' });
  if (!res.ok) throw new Error(`파일을 읽지 못했어요 (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}
