import { Undo2, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { inputText, parseCellText } from '@/app/cell-input';
import { useSheetEditStore, type EditMode } from '@/app/sheet-edit';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { CellAddress, CellForEdit, EditResult } from '@/engines/sheet/edit';

// 엑셀 칸 고치기 화면 조각들. 상태는 useSheetEditStore 하나에서 읽는다.

const COLORS = { changed: '#2563eb', recalculated: '#ea580c', selected: '#16a34a' };

// 바뀐 칸(파랑), 다시 계산된 칸(주황), 지금 고르는 칸(초록)에 테두리를 그리는 CSS
export function markCss(result: EditResult | null, selected: CellAddress | null): string {
  const rule = (a: CellAddress, color: string) =>
    `.doc-content [data-sheet="${CSS.escape(a.sheet)}"] td[data-cell="${CSS.escape(a.cell)}"]` +
    `{outline:3px solid ${color};outline-offset:-3px}`;
  return [
    ...(result?.recalculated ?? []).map((a) => rule(a, COLORS.recalculated)),
    ...(result?.changed ?? []).map((a) => rule(a, COLORS.changed)),
    ...(selected ? [rule(selected, COLORS.selected)] : []),
  ].join('\n');
}

export function PickBanner() {
  return (
    <div className="shrink-0 bg-blue-600 px-4 py-3 text-center text-xl font-semibold text-white" role="status">
      바꿀 칸을 누르세요
    </div>
  );
}

// 아래 띠: 바뀐 칸 수, 되돌리기, 저장해서 보내기
export function EditBar() {
  const result = useSheetEditStore((s) => s.result);
  const edits = useSheetEditStore((s) => s.edits);
  const notice = useSheetEditStore((s) => s.notice);
  const busy = useSheetEditStore((s) => s.mode.kind === 'working');
  const undo = useSheetEditStore((s) => s.undo);
  const saveAndShare = useSheetEditStore((s) => s.saveAndShare);
  const count = result?.changed.length ?? 0;

  return (
    <div className="shrink-0 space-y-2 border-t bg-white px-3 pt-2 pb-3 shadow-[0_-1px_4px_rgb(0_0_0/0.1)]">
      {notice && <p className="text-lg text-neutral-700" role="status">{notice}</p>}
      <p className="flex flex-wrap items-center gap-x-4 text-lg">
        <span>
          바뀐 칸 <strong className="tabular-nums">{count}</strong>개
        </span>
        {count > 0 && <span className="text-base text-neutral-600"><Swatch color={COLORS.changed} />바꾼 칸</span>}
        {(result?.recalculated.length ?? 0) > 0 && (
          <span className="text-base text-neutral-600"><Swatch color={COLORS.recalculated} />다시 계산된 칸</span>
        )}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button" variant="outline" disabled={busy || edits.length === 0} onClick={() => void undo()}
          className="h-14 gap-1 px-1 text-lg"
        >
          <Undo2 className="size-5" />
          되돌리기
        </Button>
        <Button
          type="button" disabled={busy || !result} onClick={() => void saveAndShare()}
          className="h-14 gap-1 px-1 text-lg"
        >
          <Send className="size-5" />
          저장해서 보내기
        </Button>
      </div>
    </div>
  );
}

function Swatch({ color }: { color: string }) {
  return <span className="mr-1 inline-block size-4 rounded-sm border-[3px] align-[-2px]" style={{ borderColor: color }} />;
}

export function WorkingOverlay({ mode }: { mode: EditMode }) {
  if (mode.kind !== 'working') return null;
  return (
    <div className="absolute inset-0 z-40 grid place-items-center bg-neutral-900/30">
      <div className="flex items-center gap-3 rounded-2xl bg-white px-6 py-5 text-xl shadow-lg">
        <div className="size-8 animate-spin rounded-full border-4 border-neutral-300 border-t-neutral-800" />
        {mode.message}
      </div>
    </div>
  );
}

// 아래에서 올라오는 칸 고치기 창
export function CellDialog() {
  const mode = useSheetEditStore((s) => s.mode);
  const closeCell = useSheetEditStore((s) => s.closeCell);
  const open = mode.kind === 'cell';
  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeCell()}>
      <DialogContent
        showCloseButton={false}
        className="top-auto bottom-0 left-0 max-w-none translate-x-0 translate-y-0 gap-5 rounded-none rounded-t-2xl p-5 text-lg sm:max-w-none data-open:slide-in-from-bottom-10 data-open:zoom-in-100 data-closed:zoom-out-100"
      >
        {open && <CellForm key={`${mode.at.sheet}!${mode.at.cell}`} at={mode.at} cell={mode.cell} onCancel={closeCell} />}
      </DialogContent>
    </Dialog>
  );
}

function CellForm({ at, cell, onCancel }: { at: CellAddress; cell: CellForEdit; onCancel: () => void }) {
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
    void apply(parsed.input);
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

export function LeaveDialog() {
  const open = useSheetEditStore((s) => s.mode.kind === 'leave');
  const stay = useSheetEditStore((s) => s.stay);
  const leave = useSheetEditStore((s) => s.leave);
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && stay()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-xl">고친 내용을 저장하지 않고 나갈까요?</AlertDialogTitle>
          <AlertDialogDescription className="text-lg">
            나가면 고친 내용이 없어져요. 원래 파일은 그대로 있어요.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          {/* 고친 내용을 버리는 쪽은 눈에 덜 띄게 하고, 계속 고치기를 주 버튼으로 둔다.
              좁은 화면에서는 아래 순서가 뒤집혀 보여서 계속 고치기가 위에 온다 */}
          <AlertDialogAction variant="outline" onClick={leave} className="h-14 text-lg text-red-700">
            저장하지 않고 나가기
          </AlertDialogAction>
          <AlertDialogCancel variant="default" className="h-14 text-lg">계속 고치기</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
