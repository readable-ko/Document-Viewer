import { Check, ChevronLeft, Pencil } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { currentBytes, type EditMode } from '@/app/edit-store';
import { editStoreFor } from '@/app/edit-stores';
import { pdfName } from '@/app/copy-name';
import { canMakePdf } from '@/app/pdf';
import { useDocStore, type OpenDoc } from '@/app/store';
import { CannotOpen } from '@/components/CannotOpen';
import { RenameSheet } from '@/components/RenameSheet';
import { Button } from '@/components/ui/button';
import { renderersFor } from '@/engines/registry';
import type { Renderer } from '@/engines/types';
import type { DocFormat } from '@/formats/detect';
import { DocumentView, type ViewStatus } from '@/viewer/DocumentView';
import { AiDialog } from './AiUi';
import { EditBar, LeaveDialog, PickBanner, WorkingOverlay, type EditorUi } from './EditUi';
import { PdfButton } from './PdfUi';
import { docxEditorUi } from './DocxEditUi';
import { hwpEditorUi } from './HwpEditUi';
import { catchLink, LinkDialog } from './LinkDialog';
import { sheetEditorUi } from './SheetEditUi';

// 고칠 수 있는 형식의 화면 조각. 상태 스토어 표(editStoreFor)와 같은 형식만 둔다
const EDITOR_UI: Partial<Record<DocFormat, EditorUi>> = {
  xlsx: sheetEditorUi, xls: sheetEditorUi, hwp: hwpEditorUi, docx: docxEditorUi,
};

const OFF: EditMode<unknown> = { kind: 'off' };

export function ViewerScreen({ doc }: { doc: OpenDoc }) {
  const candidates = doc.format ? renderersFor(doc.format) : [];
  const [renderer, setRenderer] = useState<Renderer | undefined>(candidates[0]);
  const [status, setStatus] = useState<ViewStatus | null>(null);
  const onStatus = useCallback((s: ViewStatus) => setStatus(s), []);
  const contentRef = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState(false);
  const closeRename = useCallback(() => setRenaming(false), []);
  const [link, setLink] = useState<URL | null>(null);
  const closeLink = useCallback(() => setLink(null), []);

  // 뷰어는 문서마다 새로 만들어지므로(App 의 key) 형식, 스토어, 화면 조각이 한 뷰어 안에서 바뀌지 않는다
  const ui = doc.format ? EDITOR_UI[doc.format] : undefined;
  const edit = editStoreFor(doc.format)();
  // 이름만 바뀌면 doc 은 새 객체지만 bytes 는 그대로다. 그때는 고치던 내용을 처음부터 다시 시작하지 않는다
  const docRef = useRef(doc);
  docRef.current = doc;
  useEffect(() => {
    edit.begin(docRef.current);
    return edit.end;
  }, [doc.id, doc.bytes, edit.begin, edit.end]);
  const active = edit.session?.docId === doc.id;
  const bytes = (active && currentBytes(edit)) || doc.bytes;
  const editable = !!ui && ui.canEdit(renderer?.id) && status?.kind !== 'error' && !(status?.kind === 'done' && status.viewOnly);
  const mode = active ? edit.mode : OFF;
  // 고치기를 켜 둔 동안. 고치는 창이나 부탁하는 창이 떠 있을 때도 그렇다
  const picking = !['off', 'working', 'leave'].includes(mode.kind);
  const showBar = editable && active && (mode.kind !== 'off' || edit.steps.length > 0);

  return (
    <div className="relative flex h-dvh flex-col bg-neutral-300">
      <header className="flex h-16 shrink-0 items-center gap-1 bg-white pr-2 shadow-sm landscape:h-12">
        <Button type="button" variant="ghost" onClick={edit.requestLeave} className="h-full gap-1 rounded-none px-3 text-lg">
          <ChevronLeft className="size-7" />
          뒤로
        </Button>
        <h1 className="h-full min-w-0 flex-1 text-lg font-medium">
          {/* 점선 밑줄은 눌러서 바꿀 수 있다는 표시다 */}
          <button
            type="button"
            aria-label={`${doc.name}, 이름 바꾸기`}
            onClick={() => setRenaming(true)}
            disabled={mode.kind === 'working'}
            className="block h-full w-full truncate text-left underline decoration-neutral-400 decoration-dotted underline-offset-4 active:bg-neutral-100"
          >
            {doc.name}
          </button>
        </h1>
        {/* 고치는 중에는 고르는 표시가 떠 있고 자리도 좁다 */}
        {canMakePdf(doc.format) && status?.kind === 'done' && !picking && (
          <PdfButton name={pdfName(doc, active && edit.steps.length > 0)} pages={status.pages} />
        )}
        {editable && (
          <Button
            type="button"
            variant={picking ? 'default' : 'outline'}
            onClick={edit.toggle}
            disabled={mode.kind === 'working'}
            className="h-12 gap-1 px-3 text-lg"
          >
            {picking ? <Check className="size-6" /> : <Pencil className="size-6 max-[480px]:hidden" />}
            {picking ? '고치기 끝' : '고치기'}
          </Button>
        )}
      </header>
      {editable && picking && <PickBanner label={ui.pickLabel} />}

      {import.meta.env.DEV && (
        <DevBar candidates={candidates} renderer={renderer} onPick={setRenderer} status={status} />
      )}

      {editable && <ui.Marks status={status} content={contentRef} />}
      {renderer ? (
        <div
          ref={contentRef}
          className="flex min-h-0 flex-1 flex-col"
          onClick={editable && mode.kind === 'pick' ? ui.pick : (e) => setLink(catchLink(e))}
        >
          <DocumentView
            key={`${doc.id}:${renderer.id}`}
            bytes={bytes}
            renderer={renderer}
            onStatus={onStatus}
            doubleTapZoom={!picking}
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <CannotOpen bytes={doc.bytes} format={doc.format} />
        </div>
      )}
      {showBar && <EditBar core={edit} summary={<ui.Summary />} />}
      <WorkingOverlay mode={mode} />
      {ui && <ui.Dialog />}
      {active && <AiDialog core={edit} />}
      <LeaveDialog core={edit} />
      <LinkDialog link={link} onClose={closeLink} />
      <RenameSheet
        name={renaming ? doc.name : null}
        onSave={(name) => void useDocStore.getState().renameDocument(doc.id, name)}
        onClose={closeRename}
      />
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
