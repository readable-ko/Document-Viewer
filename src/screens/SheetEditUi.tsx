import { useState, type FormEvent, type MouseEvent } from 'react';
import { inputText, parseCellText } from '@/app/cell-input';
import { useSheetEditStore, type CellTarget } from '@/app/edit-stores';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { CellAddress, EditResult } from '@/engines/sheet/edit';
import { EditSheet, MARK_COLORS, Swatch, type EditorUi } from './EditUi';

// 엑셀 칸 고치기 화면 조각들. 상태는 useSheetEditStore 에서 읽는다.

// 바뀐 칸(파랑), 다시 계산된 칸(주황), 지금 고르는 칸(초록)에 테두리를 그리는 CSS
function markCss(result: EditResult | null, selected: CellAddress | null): string {
  const rule = (a: CellAddress, color: string) =>
    `.doc-content [data-sheet="${CSS.escape(a.sheet)}"] td[data-cell="${CSS.escape(a.cell)}"]` +
    `{outline:3px solid ${color};outline-offset:-3px}`;
  return [
    ...(result?.recalculated ?? []).map((a) => rule(a, MARK_COLORS.recalculated)),
    ...(result?.changed ?? []).map((a) => rule(a, MARK_COLORS.changed)),
    ...(selected ? [rule(selected, MARK_COLORS.selected)] : []),
  ].join('\n');
}

function SheetMarks() {
  const result = useSheetEditStore((s) => s.result);
  const mode = useSheetEditStore((s) => s.mode);
  return <style>{markCss(result, mode.kind === 'target' ? mode.target.at : null)}</style>;
}

function SheetSummary() {
  const result = useSheetEditStore((s) => s.result);
  const count = result?.changed.length ?? 0;
  return (
    <p className="flex flex-wrap items-center gap-x-4 text-lg">
      <span>
        바뀐 칸 <strong className="tabular-nums">{count}</strong>개
      </span>
      {count > 0 && <span className="text-base text-neutral-600"><Swatch color={MARK_COLORS.changed} />바꾼 칸</span>}
      {(result?.recalculated.length ?? 0) > 0 && (
        <span className="text-base text-neutral-600"><Swatch color={MARK_COLORS.recalculated} />다시 계산된 칸</span>
      )}
    </p>
  );
}

// 편집 모드에서 누른 칸을 찾는다. 병합 칸은 대표 칸 주소가 붙어 있다
function pickCell(e: MouseEvent) {
  if (!(e.target instanceof Element)) return;
  const td = e.target.closest('td[data-cell]');
  const sheet = td?.closest('[data-sheet]')?.getAttribute('data-sheet');
  const cell = td?.getAttribute('data-cell');
  if (sheet != null && cell) void useSheetEditStore.getState().open({ sheet, cell });
}

// 아래에서 올라오는 칸 고치기 창
function CellDialog() {
  const mode = useSheetEditStore((s) => s.mode);
  const close = useSheetEditStore((s) => s.close);
  return (
    <EditSheet open={mode.kind === 'target'} onClose={close}>
      {mode.kind === 'target' && (
        <CellForm key={`${mode.target.at.sheet}!${mode.target.at.cell}`} target={mode.target} onCancel={close} />
      )}
    </EditSheet>
  );
}

function CellForm({ target: { at, cell }, onCancel }: { target: CellTarget; onCancel: () => void }) {
  const apply = useSheetEditStore((s) => s.apply);
  const [text, setText] = useState(cell.editable ? inputText(cell.input) : '');
  const [error, setError] = useState<string | null>(null);

  const title = (
    <DialogTitle className="text-xl font-semibold">
      {at.sheet} · <span className="tabular-nums">{at.cell}</span> 칸
    </DialogTitle>
  );

  if (!cell.editable) {
    return (
      <>
        {title}
        <DialogDescription className="text-xl leading-relaxed text-neutral-800">
          {cell.reason === 'formula'
            ? '이 칸은 다른 칸의 값으로 계산돼요. 계산에 쓰이는 칸을 바꿔 주세요.'
            : '이 시트는 고칠 수 없어요.'}
        </DialogDescription>
        <Button type="button" onClick={onCancel} className="h-14 text-xl">
          확인
        </Button>
      </>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseCellText(text, cell.input);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    void apply({ at, input: parsed.input });
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      {title}
      <DialogDescription className="text-lg text-neutral-600">
        지금 값 <strong className="ml-1 text-xl text-neutral-900">{cell.display || '(비어 있음)'}</strong>
      </DialogDescription>
      <input
        autoFocus
        aria-label="새 값"
        inputMode={cell.input.kind === 'text' ? 'text' : 'decimal'}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        className="h-16 w-full rounded-xl border-2 border-neutral-400 px-4 text-2xl outline-none focus:border-blue-600"
      />
      {error && <p className="text-lg text-red-600" role="alert">{error}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" onClick={onCancel} className="h-14 text-xl">
          취소
        </Button>
        <Button type="submit" className="h-14 text-xl">
          바꾸기
        </Button>
      </div>
    </form>
  );
}

// 칸 고치기는 서식까지 그리는 ExcelJS 렌더러로 본 xlsx 만 한다
export const sheetEditorUi: EditorUi = {
  canEdit: (rendererId) => rendererId === 'exceljs',
  pickLabel: '바꿀 칸을 누르세요',
  pick: pickCell,
  Marks: SheetMarks,
  Dialog: CellDialog,
  Summary: SheetSummary,
};
