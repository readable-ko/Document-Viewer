import { ChevronLeft, Download, Send } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { interceptBack } from '@/app/back-button';
import { makePdf, savePdf, sharePdf, type MadePdf } from '@/app/pdf';
import {
  AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { pdfRenderer } from '@/engines/pdf';
import { DocumentView } from '@/viewer/DocumentView';
import { WorkingOverlay } from './EditUi';

type State =
  | { kind: 'idle' }
  | { kind: 'making' }
  | { kind: 'made'; pdf: MadePdf }
  | { kind: 'failed'; message: string };

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

// 제목 줄의 단추 하나와, 만든 뒤에 보여 주는 미리 보기 창
export function PdfButton({ name, pages }: { name: string; pages: HTMLElement[] }) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const close = useCallback(() => setState({ kind: 'idle' }), []);

  const make = async () => {
    setState({ kind: 'making' });
    try {
      const pdf = await makePdf(name, pages);
      setState(pdf ? { kind: 'made', pdf } : { kind: 'idle' });
    } catch (e) {
      setState({ kind: 'failed', message: reason(e) });
    }
  };

  // 만드는 동안 뒤로를 눌러 문서가 닫히면 빈 PDF 가 된다
  const making = state.kind === 'making';
  useEffect(() => (making ? interceptBack(() => {}) : undefined), [making]);

  return (
    <>
      <Button type="button" variant="outline" aria-label="PDF로 만들기" onClick={() => void make()} disabled={making} className="h-12 px-3 text-lg">
        PDF
      </Button>
      {making && (
        <div className="fixed inset-0 z-40">
          <WorkingOverlay mode={{ kind: 'working', message: 'PDF로 만드는 중…' }} />
        </div>
      )}
      {state.kind === 'made' && <Preview pdf={state.pdf} onClose={close} />}
      <AlertDialog open={state.kind === 'failed'} onOpenChange={(next) => !next && close()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl">PDF를 만들지 못했어요</AlertDialogTitle>
            <AlertDialogDescription className="text-lg break-words">{state.kind === 'failed' && state.message}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={close} className="h-14 text-lg">확인</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function Preview({ pdf, onClose }: { pdf: MadePdf; onClose: () => void }) {
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => interceptBack(onClose), [onClose]);

  const run = async (work: () => Promise<void>, done: string | null, failed: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await work();
      setNotice(done);
    } catch (e) {
      setNotice(`${failed}: ${reason(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="top-0 left-0 flex h-dvh max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0 sm:max-w-none"
      >
        <header className="flex h-16 shrink-0 items-center gap-1 bg-white pr-3 shadow-sm landscape:h-12">
          <Button type="button" variant="ghost" onClick={onClose} className="h-full gap-1 rounded-none px-3 text-lg">
            <ChevronLeft className="size-7" />
            닫기
          </Button>
          <DialogTitle className="shrink-0 text-lg font-semibold">PDF 미리 보기</DialogTitle>
          <DialogDescription className="min-w-0 truncate text-base text-neutral-600">{pdf.name}</DialogDescription>
        </header>
        <div className="flex min-h-0 flex-1 flex-col">
          <DocumentView bytes={pdf.bytes} renderer={pdfRenderer} />
        </div>
        <div className="shrink-0 space-y-2 border-t bg-white px-3 pt-2 pb-3">
          {notice && <p className="text-lg text-neutral-700" role="status">{notice}</p>}
          <div className="grid auto-cols-fr grid-flow-col gap-2">
            {pdf.canSave && (
              <Button
                type="button" variant="outline" disabled={busy} className="h-auto min-h-14 gap-1 px-1 py-1 text-lg break-keep whitespace-normal"
                onClick={() => void run(savePdf, '저장했어요. "내 파일" 앱의 다운로드에 있어요.', '저장하지 못했어요')}
              >
                <Download className="size-5" />
                휴대폰에 저장
              </Button>
            )}
            <Button
              type="button" disabled={busy} className="h-auto min-h-14 gap-1 px-1 py-1 text-lg break-keep whitespace-normal"
              onClick={() => void run(sharePdf, null, '보내지 못했어요')}
            >
              <Send className="size-5" />
              보내기
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
