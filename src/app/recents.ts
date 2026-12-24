import { createStore, del, get, set, update } from 'idb-keyval';
import type { DocFormat } from '@/formats/detect';

// 최근 문서. 안드로이드에서 다른 앱이 넘겨준 파일 권한은 잠깐만 유효하다.
// 그래서 다시 열려면 앱 안에 사본을 둬야 한다. 목록(메타)과 내용(바이트)은 따로 둔다.

// 고친 목록(edits) 그대로다. id 가 내용의 해시라서, 같은 id 의 원본에 다시 적용하면 고치던 상태가 된다
export type Draft = readonly unknown[];

export type RecentMeta = {
  id: string; // 내용의 SHA-256. 같은 파일을 또 열면 한 줄로 합쳐진다
  name: string;
  format: DocFormat | null;
  size: number;
  openedAt: number;
  draft?: Draft; // 고치다 만 내용. 저장하거나 버리면 없어진다
  renamed?: boolean; // name 이 사용자가 앱에서 지은 이름인지. 같은 파일을 다시 받아도 이 이름을 쓴다
  edited?: boolean; // 앱에서 고쳐 저장한 사본인지. 원본과 이름이 같을 수 있어서 목록에 표시한다
};

// 지금은 브라우저 IndexedDB에 둔다. 안드로이드 앱으로 묶을 때 저장 위치를 바꿔 끼울 수 있게 틀만 정해 둔다.
export interface RecentStore {
  list(): Promise<RecentMeta[]>; // 최근 연 순서
  put(meta: RecentMeta, bytes: Uint8Array): Promise<void>;
  bytes(id: string): Promise<Uint8Array | undefined>;
  setDraft(id: string, draft: Draft | null): Promise<void>; // 목록에 없는 문서면 아무것도 하지 않는다
  rename(id: string, name: string): Promise<void>; // 목록에 없는 문서면 아무것도 하지 않는다
  remove(id: string): Promise<void>;
}

export const RECENT_LIMITS = { count: 30, totalBytes: 300 * 1024 * 1024 };

// 새 항목을 맨 앞에 넣고, 개수와 전체 크기 한도를 넘는 오래된 항목을 골라낸다. 고치다 만 문서는 지우지 않는다.
export function upsertRecent(
  list: RecentMeta[],
  meta: RecentMeta,
  limits = RECENT_LIMITS,
): { keep: RecentMeta[]; drop: RecentMeta[] } {
  const known = list.find((m) => m.id === meta.id);
  const first: RecentMeta = {
    ...meta,
    ...(known?.draft && { draft: known.draft }),
    ...(known?.edited && { edited: true }),
    ...(known?.renamed && { name: known.name, renamed: true }),
  };
  const merged = [first, ...list.filter((m) => m.id !== meta.id)];
  const keep: RecentMeta[] = [];
  const drop: RecentMeta[] = [];
  let total = 0;
  for (const m of merged) {
    // 방금 연 문서는 한도를 넘어도 남긴다
    if (m !== merged[0] && !m.draft && (keep.length >= limits.count || total + m.size > limits.totalBytes)) drop.push(m);
    else {
      keep.push(m);
      total += m.size;
    }
  }
  return { keep, drop };
}

export function withDraft(list: RecentMeta[], id: string, draft: Draft | null): RecentMeta[] {
  return list.map((m) => {
    if (m.id !== id) return m;
    const { draft: _, ...rest } = m;
    return draft ? { ...rest, draft } : rest;
  });
}

export const withName = (list: RecentMeta[], id: string, name: string): RecentMeta[] =>
  list.map((m) => (m.id === id ? { ...m, name, renamed: true } : m));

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
  // 읽고 고쳐 쓰기를 한 트랜잭션으로 한다. 문서 열기와 고치던 내용 보관이 겹쳐도 서로 지우지 않는다
  const change = (edit: (list: RecentMeta[]) => RecentMeta[]) =>
    update<RecentMeta[]>(LIST_KEY, (list) => edit(list ?? []), metaDb);
  return {
    async list() {
      return (await get<RecentMeta[]>(LIST_KEY, metaDb)) ?? [];
    },
    async put(meta, bytes) {
      await set(meta.id, bytes, fileDb);
      let drop: RecentMeta[] = [];
      await change((list) => {
        const next = upsertRecent(list, meta);
        drop = next.drop;
        return next.keep;
      });
      await Promise.all(drop.map((m) => del(m.id, fileDb)));
    },
    bytes(id) {
      return get<Uint8Array>(id, fileDb);
    },
    setDraft(id, draft) {
      return change((list) => withDraft(list, id, draft));
    },
    rename(id, name) {
      return change((list) => withName(list, id, name));
    },
    async remove(id) {
      await change((list) => list.filter((m) => m.id !== id));
      await del(id, fileDb);
    },
  };
}
