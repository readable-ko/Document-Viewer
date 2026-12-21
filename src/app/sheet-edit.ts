import { create } from 'zustand';
import {
  applyCellEdits, readCellForEdit,
  type CellAddress, type CellEdit, type CellForEdit, type CellInput, type EditResult,
} from '@/engines/sheet/edit';
import { copyName } from './cell-input';
import { shareDocument } from './incoming';
import { useDocStore, type OpenDoc } from './store';

// 엑셀 칸 고치기 화면의 상태. 편집 모드, 고친 목록, 마지막 계산 결과를 한 곳에 둔다.
// 안드로이드 뒤로 버튼도 이 상태를 보고 나가기 확인 창을 띄운다.

export type EditMode =
  | { kind: 'off' } // 보기만
  | { kind: 'pick' } // 바꿀 칸 고르기
  | { kind: 'cell'; at: CellAddress; cell: CellForEdit } // 칸 하나를 고치는 창
  | { kind: 'working'; message: string } // 계산이나 저장 중. 다른 버튼은 막는다
  | { kind: 'leave'; back: 'off' | 'pick' }; // 나가기 확인 창. back 은 "계속 고치기"로 돌아갈 모드

type Session = {
  docId: string;
  name: string;
  original: Uint8Array; // 고치기는 항상 이 원본에서 다시 시작한다
  keepCopy: boolean; // 저장한 사본을 최근 문서에 넣을지. 개발용 샘플은 넣지 않는다
};

type SheetEditState = {
  session: Session | null;
  edits: CellEdit[];
  result: EditResult | null; // edits 가 있을 때 마지막 결과
  savedEdits: CellEdit[]; // 마지막으로 저장해서 보낸 때의 edits
  mode: EditMode;
  notice: string | null; // 아래 띠에 보여 줄 안내나 오류

  begin: (doc: OpenDoc) => void;
  toggle: () => void;
  openCell: (at: CellAddress) => Promise<void>;
  closeCell: () => void;
  apply: (input: CellInput) => Promise<void>;
  undo: () => Promise<void>;
  saveAndShare: () => Promise<void>;
  requestLeave: () => void;
  stay: () => void;
  leave: () => void;
};

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const hasUnsavedEdits = (s: Pick<SheetEditState, 'edits' | 'savedEdits'>) =>
  s.edits.length > 0 && s.edits !== s.savedEdits;

// 화면에 그릴 바이트. 고친 것이 있으면 마지막 결과다
export const currentBytes = (s: Pick<SheetEditState, 'session' | 'result'>) => s.result?.bytes ?? s.session?.original;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useSheetEditStore = create<SheetEditState>()((setState, getState) => {
  // 오래 걸리는 일. 끝났을 때 다른 문서로 바뀌었으면 결과를 버린다
  async function run(label: string, task: (session: Session) => Promise<Partial<SheetEditState>>) {
    const session = getState().session;
    if (!session || getState().mode.kind === 'working') return;
    setState({ mode: { kind: 'working', message: label }, notice: null });
    let next: Partial<SheetEditState>;
    try {
      next = { mode: { kind: 'pick' }, ...(await task(session)) };
    } catch (e) {
      next = { mode: { kind: 'pick' }, notice: `하지 못했어요: ${message(e)}` };
    }
    if (getState().session === session) setState(next);
  }

  return {
    session: null,
    edits: [],
    result: null,
    savedEdits: [],
    mode: { kind: 'off' },
    notice: null,

    // 뷰어가 문서를 열 때마다 새로 시작한다. 같은 문서를 다시 열어도 앞서 버린 고침이 살아나지 않는다
    begin(doc) {
      setState({
        session: { docId: doc.id, name: doc.name, original: doc.bytes, keepCopy: doc.source !== 'sample' },
        edits: [], result: null, savedEdits: [], mode: { kind: 'off' }, notice: null,
      });
    },

    toggle() {
      const { mode } = getState();
      if (mode.kind === 'off') setState({ mode: { kind: 'pick' }, notice: null });
      else if (mode.kind === 'pick') setState({ mode: { kind: 'off' } });
    },

    async openCell(at) {
      const s = getState();
      const bytes = currentBytes(s);
      if (s.mode.kind !== 'pick' || !bytes) return;
      try {
        const cell = await readCellForEdit(bytes, at);
        if (getState().mode.kind === 'pick') setState({ mode: { kind: 'cell', at, cell }, notice: null });
      } catch (e) {
        setState({ notice: `이 칸을 읽지 못했어요: ${message(e)}` });
      }
    },

    closeCell() {
      if (getState().mode.kind === 'cell') setState({ mode: { kind: 'pick' } });
    },

    async apply(input) {
      const { mode, edits } = getState();
      if (mode.kind !== 'cell') return;
      const next = [...edits, { at: mode.at, input }];
      await run('바꾸는 중…', async (session) => ({
        edits: next,
        result: await applyCellEdits(session.original, next),
      }));
    },

    async undo() {
      const { edits } = getState();
      if (edits.length === 0) return;
      const next = edits.slice(0, -1);
      await run('되돌리는 중…', async (session) => ({
        edits: next,
        result: next.length ? await applyCellEdits(session.original, next) : null,
      }));
    },

    async saveAndShare() {
      const { result, edits } = getState();
      if (!result) return;
      await run('저장하는 중…', async (session) => {
        const name = copyName(session.name);
        if (session.keepCopy) await useDocStore.getState().addRecentCopy({ name, bytes: result.bytes });
        await shareDocument(name, result.bytes, XLSX_MIME);
        return { savedEdits: edits, notice: `저장했어요: ${name}` };
      });
    },

    requestLeave() {
      const s = getState();
      if (s.mode.kind === 'working' || s.mode.kind === 'leave') return;
      // 칸 창이 열려 있으면 창만 닫는다
      if (s.mode.kind === 'cell') {
        setState({ mode: { kind: 'pick' } });
        return;
      }
      if (hasUnsavedEdits(s)) setState({ mode: { kind: 'leave', back: s.mode.kind } });
      else getState().leave();
    },

    stay() {
      const { mode } = getState();
      if (mode.kind === 'leave') setState({ mode: { kind: mode.back } });
    },

    leave() {
      setState({ mode: { kind: 'off' } });
      useDocStore.getState().closeDocument();
    },
  };
});
