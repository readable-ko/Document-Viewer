import { create } from 'zustand';
import { openHtmlWindow } from './html-window';
import { contentId, indexedDbRecentStore, type Draft, type RecentMeta } from './recents';
import { detectFormat, type DocFormat } from '@/formats/detect';

// 문서가 어디서 왔는지. 개발용 샘플은 거래처 문서라 브라우저에 사본을 남기지 않는다.
export type DocSource = 'picker' | 'recent' | 'sample' | 'intent';

export type OpenDoc = { id: string; name: string; format: DocFormat | null; bytes: Uint8Array; source: DocSource; draft?: Draft; renamed?: boolean };

type DocState = {
  doc: OpenDoc | null;
  recents: RecentMeta[];
  notice: string | null; // 첫 화면에 보여 줄 오류 안내
  setNotice: (notice: string | null) => void;
  // 파일 선택, 최근 문서, 샘플, 다른 앱에서 열기가 모두 이 한 곳으로 들어온다
  openDocument: (input: { name: string; bytes: Uint8Array; source: DocSource }) => Promise<void>;
  openRecent: (id: string) => Promise<void>;
  closeDocument: () => void;
  // 고친 사본을 열지 않고 최근 문서에만 넣는다
  addRecentCopy: (input: { name: string; bytes: Uint8Array; renamed?: boolean }) => Promise<void>;
  // 앱 안의 이름만 바꾼다. 열려 있는 문서면 화면과 보낼 이름도 함께 바뀐다
  renameDocument: (id: string, name: string) => Promise<void>;
  // 고치다 만 내용을 보관한다. null 이면 지운다
  keepDraft: (id: string, draft: Draft | null) => Promise<void>;
  loadRecents: () => Promise<void>;
  removeRecent: (id: string) => Promise<void>;
};

const recentStore = indexedDbRecentStore();
const VIEWER_STATE = { screen: 'viewer' };

export const useDocStore = create<DocState>()((setState, getState) => ({
  doc: null,
  recents: [],
  notice: null,
  setNotice: (notice) => setState({ notice }),

  async openDocument({ name, bytes, source }) {
    const id = await contentId(bytes);
    const format = detectFormat(bytes);
    const known = await recentStore.list().then((list) => list.find((m) => m.id === id), () => undefined);
    const renamed = known?.renamed;
    const shownName = renamed ? known.name : name;
    const keepCopy = async () => {
      if (source === 'sample') return;
      try {
        await recentStore.put({ id, name, format, size: bytes.byteLength, openedAt: Date.now() }, bytes);
        await getState().loadRecents();
      } catch (e) {
        // 저장 공간이 모자라도 문서는 보여 준다
        console.warn('최근 문서 저장 실패', e);
      }
    };
    if (format === 'html') {
      // 별도 창이 위에 뜬다. doc 은 그대로라서 고치던 문서가 열려 있으면 뒤에 남는다
      setState({ notice: null });
      await keepCopy();
      await openHtmlWindow(shownName, bytes).catch((e: unknown) => setState({ notice: e instanceof Error ? e.message : String(e) }));
      return;
    }
    setState({ doc: { id, name: shownName, format, bytes, source, draft: known?.draft, renamed }, notice: null });
    // 뒤로 가기(안드로이드 뒤로 버튼 포함)로 첫 화면에 돌아오게 한다
    if (history.state?.screen !== 'viewer') history.pushState(VIEWER_STATE, '');
    await keepCopy();
  },

  async openRecent(id) {
    const meta = getState().recents.find((m) => m.id === id);
    const bytes = await recentStore.bytes(id);
    if (!meta || !bytes) {
      await getState().removeRecent(id);
      throw new Error('저장해 둔 사본이 없어요');
    }
    await getState().openDocument({ name: meta.name, bytes, source: 'recent' });
  },

  closeDocument() {
    if (history.state?.screen === 'viewer') history.back();
    else setState({ doc: null });
  },

  async addRecentCopy({ name, bytes, renamed }) {
    const id = await contentId(bytes);
    await recentStore.put({ id, name, format: detectFormat(bytes), size: bytes.byteLength, openedAt: Date.now(), renamed, edited: true }, bytes);
    await getState().loadRecents();
  },

  async renameDocument(id, name) {
    const { doc } = getState();
    if (doc?.id === id) setState({ doc: { ...doc, name, renamed: true } });
    try {
      await recentStore.rename(id, name);
      await getState().loadRecents();
    } catch (e) {
      console.warn('이름 저장 실패', e);
    }
  },

  async keepDraft(id, draft) {
    try {
      await recentStore.setDraft(id, draft);
      await getState().loadRecents();
    } catch (e) {
      console.warn('고치던 내용 보관 실패', e);
    }
  },

  async loadRecents() {
    setState({ recents: await recentStore.list() });
  },

  async removeRecent(id) {
    await recentStore.remove(id);
    await getState().loadRecents();
  },
}));

// 뒤로 가기로 뷰어 기록을 벗어나면 문서를 닫는다
window.addEventListener('popstate', (e) => {
  if ((e.state as typeof VIEWER_STATE | null)?.screen !== 'viewer') useDocStore.setState({ doc: null });
});
