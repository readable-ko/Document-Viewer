import { ChevronLeft } from 'lucide-react';
import { useCallback, useState } from 'react';
import type { OpenDoc } from '@/app/store';
import { useDocStore } from '@/app/store';
import { Button } from '@/components/ui/button';
import { renderersFor } from '@/engines/registry';
import type { Renderer } from '@/engines/types';
import { DocumentView, type ViewStatus } from '@/viewer/DocumentView';

export function ViewerScreen({ doc }: { doc: OpenDoc }) {
  const closeDocument = useDocStore((s) => s.closeDocument);
  const candidates = doc.format ? renderersFor(doc.format) : [];
  const [renderer, setRenderer] = useState<Renderer | undefined>(candidates[0]);
  const [status, setStatus] = useState<ViewStatus | null>(null);
  const onStatus = useCallback((s: ViewStatus) => setStatus(s), []);

  return (
    <div className="flex h-dvh flex-col bg-neutral-300">
      <header className="flex h-16 shrink-0 items-center gap-1 bg-white pr-4 shadow-sm landscape:h-12">
        <Button type="button" variant="ghost" onClick={closeDocument} className="h-full gap-1 rounded-none px-3 text-lg">
          <ChevronLeft className="size-7" />
          뒤로
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-lg font-medium">{doc.name}</h1>
      </header>

      {import.meta.env.DEV && (
        <DevBar candidates={candidates} renderer={renderer} onPick={setRenderer} status={status} />
      )}

      {renderer ? (
        <DocumentView key={`${doc.id}:${renderer.id}`} bytes={doc.bytes} renderer={renderer} onStatus={onStatus} />
      ) : (
        <div className="grid flex-1 place-items-center bg-neutral-100 p-6 text-center">
          <div className="space-y-3">
            <p className="text-2xl font-semibold">이 형식은 아직 볼 수 없어요</p>
            <p className="text-lg text-neutral-500">{doc.format ? `.${doc.format} 파일` : '어떤 파일인지 알아보지 못했어요'}</p>
          </div>
        </div>
      )}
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
