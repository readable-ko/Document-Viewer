import { createStore, del, get, set } from 'idb-keyval';
import type { DocFormat } from '@/formats/detect';

// 최근 문서. 안드로이드에서 다른 앱이 넘겨준 파일 권한은 잠깐만 유효하다.
// 그래서 다시 열려면 앱 안에 사본을 둬야 한다. 목록(메타)과 내용(바이트)은 따로 둔다.

export type RecentMeta = {
  id: string; // 내용의 SHA-256. 같은 파일을 또 열면 한 줄로 합쳐진다
  name: string;
  format: DocFormat | null;
  size: number;
  openedAt: number;
};

// 지금은 브라우저 IndexedDB에 둔다. 안드로이드 앱으로 묶을 때 저장 위치를 바꿔 끼울 수 있게 틀만 정해 둔다.
export interface RecentStore {
  list(): Promise<RecentMeta[]>; // 최근 연 순서
  put(meta: RecentMeta, bytes: Uint8Array): Promise<void>;
  bytes(id: string): Promise<Uint8Array | undefined>;
  remove(id: string): Promise<void>;
}

export const RECENT_LIMITS = { count: 30, totalBytes: 300 * 1024 * 1024 };

// 새 항목을 맨 앞에 넣고, 개수와 전체 크기 한도를 넘는 오래된 항목을 골라낸다.
export function upsertRecent(
  list: RecentMeta[],
  meta: RecentMeta,
  limits = RECENT_LIMITS,
): { keep: RecentMeta[]; drop: RecentMeta[] } {
  const merged = [meta, ...list.filter((m) => m.id !== meta.id)];
  const keep: RecentMeta[] = [];
  const drop: RecentMeta[] = [];
  let total = 0;
  for (const m of merged) {
    // 방금 연 문서는 한도를 넘어도 남긴다
    if (m !== meta && (keep.length >= limits.count || total + m.size > limits.totalBytes)) drop.push(m);
    else {
      keep.push(m);
      total += m.size;
    }
  }
  return { keep, drop };
}

export async function contentId(bytes: Uint8Array): Promise<string> {
  // crypto.subtle은 https나 localhost에서만 있다. 없으면 같은 파일 합치기만 포기한다
  if (!globalThis.crypto?.subtle) return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const LIST_KEY = 'list';

export function indexedDbRecentStore(): RecentStore {
  const metaDb = createStore('doc-viewer-recents', 'meta');
  const fileDb = createStore('doc-viewer-files', 'bytes');
  return {
    async list() {
      return (await get<RecentMeta[]>(LIST_KEY, metaDb)) ?? [];
    },
    async put(meta, bytes) {
      const { keep, drop } = upsertRecent(await this.list(), meta);
      await set(meta.id, bytes, fileDb);
      await set(LIST_KEY, keep, metaDb);
      await Promise.all(drop.map((m) => del(m.id, fileDb)));
    },
    bytes(id) {
      return get<Uint8Array>(id, fileDb);
    },
    async remove(id) {
      await set(LIST_KEY, (await this.list()).filter((m) => m.id !== id), metaDb);
      await del(id, fileDb);
    },
  };
}
