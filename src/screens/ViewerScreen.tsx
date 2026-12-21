import { Check, ChevronLeft, Pencil } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { currentBytes, useSheetEditStore } from '@/app/sheet-edit';
import type { OpenDoc } from '@/app/store';
import { Button } from '@/components/ui/button';
import { renderersFor } from '@/engines/registry';
import type { Renderer } from '@/engines/types';
import { DocumentView, type ViewStatus } from '@/viewer/DocumentView';
import { CellDialog, EditBar, LeaveDialog, PickBanner, WorkingOverlay, markCss } from './SheetEditUi';

export function ViewerScreen({ doc }: { doc: OpenDoc }) {
  const candidates = doc.format ? renderersFor(doc.format) : [];
  const [renderer, setRenderer] = useState<Renderer | undefined>(candidates[0]);
  const [status, setStatus] = useState<ViewStatus | null>(null);
  const onStatus = useCallback((s: ViewStatus) => setStatus(s), []);

  const edit = useSheetEditStore();
  useEffect(() => edit.begin(doc), [doc, edit.begin]);
  const active = edit.session?.docId === doc.id;
  const bytes = (active && currentBytes(edit)) || doc.bytes;
  // 칸 고치기는 서식까지 그리는 ExcelJS 렌더러로 본 xlsx 만 한다
  const editable = doc.format === 'xlsx' && renderer?.id === 'exceljs' && status?.kind !== 'error';
  const mode = active ? edit.mode : { kind: 'off' as const };
  const picking = mode.kind === 'pick' || mode.kind === 'cell';
  const showBar = editable && active && (mode.kind !== 'off' || edit.edits.length > 0);
  const marks = useMemo(
    () => (active ? markCss(edit.result, edit.mode.kind === 'cell' ? edit.mode.at : null) : ''),
    [active, edit.result, edit.mode],
  );

  // 편집 모드에서 누른 칸을 찾는다. 병합 칸은 대표 칸 주소가 붙어 있다
  const onPick = (e: MouseEvent) => {
    if (mode.kind !== 'pick' || !(e.target instanceof Element)) return;
    const td = e.target.closest('td[data-cell]');
    const sheet = td?.closest('[data-sheet]')?.getAttribute('data-sheet');
    const cell = td?.getAttribute('data-cell');
    if (sheet != null && cell) void edit.openCell({ sheet, cell });
  };

  return (
    <div className="relative flex h-dvh flex-col bg-neutral-300">
      <header className="flex h-16 shrink-0 items-center gap-1 bg-white pr-2 shadow-sm landscape:h-12">
        <Button type="button" variant="ghost" onClick={edit.requestLeave} className="h-full gap-1 rounded-none px-3 text-lg">
          <ChevronLeft className="size-7" />
          뒤로
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-lg font-medium">{doc.name}</h1>
        {editable && (
          <Button
            type="button"
            variant={picking ? 'default' : 'outline'}
            onClick={edit.toggle}
            disabled={mode.kind === 'working'}
            className="h-12 gap-1 px-3 text-lg"
          >
            {picking ? <Check className="size-6" /> : <Pencil className="size-6" />}
            {picking ? '고치기 끝' : '고치기'}
          </Button>
        )}
      </header>
      {editable && picking && <PickBanner />}

      {import.meta.env.DEV && (
        <DevBar candidates={candidates} renderer={renderer} onPick={setRenderer} status={status} />
      )}

      <style>{marks}</style>
      {renderer ? (
        <div className="flex min-h-0 flex-1 flex-col" onClick={onPick}>
          <DocumentView
            key={`${doc.id}:${renderer.id}`}
            bytes={bytes}
            renderer={renderer}
            onStatus={onStatus}
            doubleTapZoom={!picking}
          />
        </div>
      ) : (
        <div className="grid flex-1 place-items-center bg-neutral-100 p-6 text-center">
          <div className="space-y-3">
            <p className="text-2xl font-semibold">이 형식은 아직 볼 수 없어요</p>
            <p className="text-lg text-neutral-500">{doc.format ? `.${doc.format} 파일` : '어떤 파일인지 알아보지 못했어요'}</p>
          </div>
        </div>
      )}
      {showBar && <EditBar />}
      <WorkingOverlay mode={mode} />
      <CellDialog />
      <LeaveDialog />
    </div>
  );
}

// 개발 서버 전용: 렌더러 비교와 걸린 시간, 대체 처리 기록
function DevBar({ candidates, renderer, onPick, status }: {
  candidates: Renderer[];
  renderer: Renderer | undefined;
  onPick: (r: Renderer) => void;
  status: ViewStatus | null;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 bg-amber-50 px-3 py-1 text-xs" data-testid="devbar">
      {candidates.length > 1 &&
        candidates.map((r) => (
          <button
            key={r.id}
            type="button"
            className={`rounded px-2 py-0.5 ${renderer?.id === r.id ? 'bg-blue-600 text-white' : 'bg-white'}`}
            onClick={() => onPick(r)}
          >
            {r.label}
          </button>
        ))}
      <span data-testid="dev-status">
        {status?.kind === 'done' && `${status.pageCount}${status.unit}, ${status.ms}ms${status.notes.length ? ` · ${status.notes.join(' / ')}` : ''}`}
        {status?.kind === 'error' && `오류: ${status.message}`}
        {status?.kind === 'rendering' && '그리는 중'}
      </span>
    </div>
  );
}
