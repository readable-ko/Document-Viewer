import { outlineDocx, outlineHwp } from '@/ai/para-outline';
import { outlineSheets } from '@/ai/sheet-outline';
import { applyDocxEdits, readParagraph, type DocxParaRef, type DocxTarget } from '@/engines/docx-edit';
import { readyHwp } from '@/engines/hwp';
import { applyHwpEdits, hitParagraph, type HwpEdit } from '@/engines/hwp-edit';
import { readyCalc } from '@/engines/sheet/calc-ready';
import { applyCellEdits, readCellForEdit, type CellAddress, type CellEdit, type CellForEdit } from '@/engines/sheet/edit';
import type { DocFormat } from '@/formats/detect';
import { createEditStore, type EditCore } from './edit-store';
import { useDocStore } from './store';

// 형식마다 고치기 상태 하나. 다른 점은 엔진 연결(EditSpec)뿐이다.

export type CellTarget = { at: CellAddress; cell: CellForEdit };

export const useSheetEditStore = createEditStore({
  extension: 'xlsx',
  mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  read: async (bytes, at: CellAddress): Promise<CellTarget> => ({ at, cell: await readCellForEdit(bytes, at) }),
  apply: async (original, edits: CellEdit[]) => {
    await readyCalc();
    return applyCellEdits(original, edits);
  },
  outline: outlineSheets,
});

// 누른 자리. 쪽 번호와 그 쪽 안 좌표(rhwp 쪽 px)
export type HwpPlace = { page: number; x: number; y: number };

export const useHwpEditStore = createEditStore({
  extension: 'hwp',
  mime: 'application/x-hwp',
  read: async (bytes, place: HwpPlace) => {
    await readyHwp();
    return hitParagraph(bytes, place.page, place.x, place.y);
  },
  apply: async (original, edits: HwpEdit[]) => {
    await readyHwp();
    return applyHwpEdits(original, edits);
  },
  outline: async (bytes) => {
    await readyHwp();
    return outlineHwp(bytes);
  },
});

// 누른 문단. 번호가 없는 자리는 고칠 수 없는 까닭을 적는다.
// outside 는 본문(document.xml) 밖에 있는 머리말, 꼬리말, 각주다. none 은 그 쪽에 번호 붙은 문단이 하나도 없을 때다
export type DocxPlace = DocxParaRef | 'outside' | 'none';

export const useDocxEditStore = createEditStore({
  extension: 'docx',
  mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  read: async (bytes, place: DocxPlace): Promise<DocxTarget | 'outside' | 'none' | null> =>
    typeof place === 'string' ? place : readParagraph(bytes, place),
  apply: applyDocxEdits,
  outline: outlineDocx,
});

// 고치기가 없는 형식. 뒤로 가면 바로 닫는다
const closeDocument = () => useDocStore.getState().closeDocument();
const IDLE: EditCore = {
  session: null, steps: [], result: null, savedSteps: [], mode: { kind: 'off' }, askDraft: null, notice: null,
  begin: () => {}, end: () => {}, toggle: () => {}, close: () => {}, undo: async () => {}, saveAndShare: async () => {},
  openAsk: () => {}, typeAsk: () => {}, sendAsk: async () => {}, backToAsk: () => {}, acceptReview: async () => {},
  requestLeave: closeDocument, stay: () => {}, leave: closeDocument,
};

// 뷰어(훅으로 부름)와 뒤로 버튼(getState)이 같이 쓰는 모양
export type EditCoreStore = { (): EditCore; getState: () => EditCore };
const idleStore: EditCoreStore = Object.assign(() => IDLE, { getState: () => IDLE });

const STORES: Partial<Record<DocFormat, EditCoreStore>> = {
  xlsx: useSheetEditStore, xls: useSheetEditStore, hwp: useHwpEditStore, docx: useDocxEditStore,
};

export const editStoreFor = (format: DocFormat | null): EditCoreStore => (format && STORES[format]) || idleStore;
