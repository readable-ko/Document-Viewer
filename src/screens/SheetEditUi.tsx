import { CalendarDays } from 'lucide-react';
import { useEffect, useState, type FormEvent, type MouseEvent } from 'react';
import { inputText, parseCellText } from '@/app/cell-input';
import { dateText, longDate } from '@/app/date-input';
import { useSheetEditStore, type CellTarget } from '@/app/edit-stores';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { CellAddress, EditResult } from '@/engines/sheet/edit';
import { asXlsx } from '@/engines/sheet/xls-to-xlsx';
import { hasAdjustableNumber } from '@/engines/sheet/formula-numbers';
import { MentionButton } from './AiUi';
import { EditTextarea } from './EditTextarea';
import { MARK_COLORS, Swatch, type EditorUi } from './EditUi';

// 엑셀 칸 고치기 화면 조각들. 상태는 useSheetEditStore 에서 읽는다.

// 바뀐 칸(파랑), 다시 계산된 칸(주황), 예전 값일 수 있는 칸(빨강 점선), 지금 고르는 칸(초록)에 테두리를 그리는 CSS
function markCss(result: EditResult | null, selected: CellAddress | null): string {
  const rule = (a: CellAddress, color: string, line = 'solid') =>
    `.doc-content [data-sheet="${CSS.escape(a.sheet)}"] td[data-cell="${CSS.escape(a.cell)}"]` +
    `{outline:3px ${line} ${color};outline-offset:-3px}`;
  return [
    ...(result?.recalculated ?? []).map((a) => rule(a, MARK_COLORS.recalculated)),
    ...(result?.stale ?? []).map((a) => rule(a, MARK_COLORS.stale, 'dashed')),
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
    <>
      <p className="flex flex-wrap items-center gap-x-4 text-lg">
        <span>
          바뀐 칸 <strong className="tabular-nums">{count}</strong>개
        </span>
        {count > 0 && <span className="text-base text-neutral-600"><Swatch color={MARK_COLORS.changed} />바꾼 칸</span>}
        {(result?.recalculated.length ?? 0) > 0 && (
          <span className="text-base text-neutral-600"><Swatch color={MARK_COLORS.recalculated} />다시 계산된 칸</span>
        )}
      </p>
      <StaleWarning cells={result?.stale ?? []} />
      <OldFormatNotice />
    </>
  );
}

// 옛 엑셀(.xls)은 새 형식으로 보내진다는 것과, 그때 빠지는 것을 보내기 전에 알린다
function OldFormatNotice() {
  const original = useSheetEditStore((s) => s.session?.original);
  const [lost, setLost] = useState<string[] | null>(null);
  useEffect(() => {
    let current = true;
    setLost(null);
    if (original) {
      asXlsx(original).then((file) => current && setLost(file.bytes === original ? null : file.lost), () => {});
    }
    return () => {
      current = false;
    };
  }, [original]);
  if (!lost) return null;
  return (
    <>
      <p className="text-base text-neutral-600">옛 엑셀 파일이라 새 엑셀 파일(.xlsx)로 저장돼요. 원래 파일은 그대로 있어요.</p>
      {lost.length > 0 && (
        <p className="text-lg text-red-700" role="status">
          <strong>새 파일에는 빠져요:</strong> {lost.join(', ')}
        </p>
      )}
    </>
  );
}

// 보내기 버튼 바로 위에 두어 예전 금액이 든 파일을 모르고 보내지 않게 한다
function StaleWarning({ cells }: { cells: CellAddress[] }) {
  if (cells.length === 0) return null;
  const shown = cells.slice(0, 3).map((a) => `${a.sheet} ${a.cell}`).join(', ');
  return (
    <p className="text-lg text-red-700" role="status">
      <Swatch color={MARK_COLORS.stale} dashed />
      <strong>예전 값일 수 있는 칸 {cells.length}개</strong> ({shown}{cells.length > 3 && ' 등'}). 앱이 계산하지 못했어요.
      Excel에서 열면 맞게 바뀌어요.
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
    <BottomSheet open={mode.kind === 'target'} onClose={close}>
      {mode.kind === 'target' && (
        <CellForm key={`${mode.target.at.sheet}!${mode.target.at.cell}`} target={mode.target} onCancel={close} />
      )}
    </BottomSheet>
  );
}

function CellForm({ target: { at, cell }, onCancel }: { target: CellTarget; onCancel: () => void }) {
  const askDraft = useSheetEditStore((s) => s.askDraft);
  const openAsk = useSheetEditStore((s) => s.openAsk);
  const mention = <MentionButton core={{ askDraft, openAsk }} place={`${at.sheet} ${at.cell} 칸`} />;
  const apply = useSheetEditStore((s) => s.apply);
  const isStale = useSheetEditStore((s) => s.result?.stale.some((a) => a.sheet === at.sheet && a.cell === at.cell) ?? false);
  const [text, setText] = useState(cell.editable ? inputText(cell.input, cell.date) : '');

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
            ? '이 칸은 아래 수식으로 계산돼요. 값을 바꾸려면 수식에 쓰인 칸을 고쳐 주세요.'
            : '이 시트는 고칠 수 없어요.'}
        </DialogDescription>
        {cell.reason === 'formula' && cell.formula && (
          <p className="rounded-xl bg-neutral-100 px-4 py-3 text-2xl leading-snug break-all select-text" aria-label="수식">
            {cell.formula}
          </p>
        )}
        {cell.reason === 'formula' && hasAdjustableNumber(cell.formula) && (
          <p className="text-lg leading-relaxed text-neutral-700">세율처럼 수식 안에 적힌 숫자는 “AI에게 말로 고치기”로 바꿀 수 있어요.</p>
        )}
        {isStale && (
          <p className="text-xl leading-relaxed text-red-700">
            앱이 이 칸을 계산하지 못해서 예전 값이 보여요. Excel에서 열면 맞게 바뀌어요.
          </p>
        )}
        {mention}
        <Button type="button" onClick={onCancel} className="h-14 text-xl">
          확인
        </Button>
      </>
    );
  }

  const input = parseCellText(text, cell.input, cell.date);
  const numberToText = cell.input.kind === 'number' && input.kind === 'text';
  const day = cell.date && input.kind === 'number' ? input.value : undefined;

  // 읽기만 하고 바꾸기를 눌러도 고친 칸으로 세지 않는다
  const submit = (value: string) => {
    if (value === inputText(cell.input, cell.date)) onCancel();
    else void apply({ at, input: parseCellText(value, cell.input, cell.date) });
  };

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        submit(text);
      }}
      className="edit-form"
    >
      {title}
      <DialogDescription className="text-lg text-neutral-600">
        {cell.input.kind === 'text' ? '글자를 고치고 바꾸기를 누르세요' : (
          <>지금 값 <strong className="ml-1 text-xl text-neutral-900">{cell.display || '(비어 있음)'}</strong></>
        )}
      </DialogDescription>
      {/* 숫자 칸과 빈 칸에도 글자 자판을 띄운다. 숫자 자판에서는 글자로 바꿀 수 없다 */}
      <EditTextarea label="새 값" value={text} multiline={cell.multiline} onChange={setText} onSubmit={submit} />
      {cell.date && (
        <DatePicker
          value={(day !== undefined && dateText(day, cell.date.date1904)) || ''}
          label={day !== undefined ? longDate(day, cell.date.date1904) : undefined}
          onPick={setText}
        />
      )}
      {numberToText && (
        <p className="text-lg text-red-600" role="status">
          {cell.date
            ? '날짜로 읽을 수 없어서 글자로 들어가요. 날짜는 2026-03-11처럼 적어 주세요.'
            : '숫자 칸에 글자를 넣어요. 이 칸을 쓰는 합계에서 빠지거나 오류가 나올 수 있어요.'}
        </p>
      )}
      {mention}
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

// 달력에서 고르는 버튼. 투명한 날짜 입력칸을 버튼 위에 덮어서 휴대폰의 달력 창을 그대로 쓴다
function DatePicker({ value, label, onPick }: { value: string; label: string | undefined; onPick: (date: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative flex h-14 items-center gap-2 rounded-lg border px-4 text-lg font-medium focus-within:ring-3 focus-within:ring-ring/50">
        <CalendarDays className="size-6" />
        달력에서 고르기
        <input
          type="date"
          aria-label="달력에서 고르기"
          value={value}
          max="9999-12-31"
          onClick={(e) => e.currentTarget.showPicker?.()}
          onChange={(e) => onPick(e.target.value)}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
        />
      </div>
      {label && <p className="text-lg text-neutral-700" role="status">{label}</p>}
    </div>
  );
}

// 칸 고치기는 칸 주소를 달아 그리는 렌더러로 본 것만 한다
export const sheetEditorUi: EditorUi = {
  canEdit: (rendererId) => rendererId === 'exceljs' || rendererId === 'xls',
  pickLabel: '바꿀 칸을 누르세요',
  pick: pickCell,
  Marks: SheetMarks,
  Dialog: CellDialog,
  Summary: SheetSummary,
};
