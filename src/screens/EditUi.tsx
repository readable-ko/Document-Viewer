import { Send, Undo2 } from 'lucide-react';
import type { ComponentType, MouseEvent, ReactNode, RefObject } from 'react';
import type { EditCore, EditMode } from '@/app/edit-store';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import type { ViewStatus } from '@/viewer/DocumentView';

// 고치기 화면에서 형식(엑셀, 한글, 워드)과 상관없는 조각들. 형식마다 다른 것은 EditorUi 로 받는다.

// 형식별 화면 조각. 상태는 각 형식의 스토어에서 읽는다
export type EditorUi = {
  canEdit: (rendererId: string | undefined) => boolean; // 이 렌더러로 본 문서를 고칠 수 있는지
  pickLabel: string; // 고르기 모드 띠 문구
  pick: (e: MouseEvent) => void; // 고르기 모드에서 누른 자리를 연다
  Marks: ComponentType<{ status: ViewStatus | null; content: RefObject<HTMLDivElement | null> }>; // 고른 곳, 고친 곳 표시
  Dialog: ComponentType; // 아래에서 올라오는 고치는 창
  Summary: ComponentType; // 아래 띠 첫 줄(고친 수, 색 설명)
};

export const MARK_COLORS = { changed: '#2563eb', recalculated: '#ea580c', stale: '#dc2626', selected: '#16a34a' };

export function PickBanner({ label }: { label: string }) {
  return (
    <div className="shrink-0 bg-blue-600 px-4 py-3 text-center text-xl font-semibold text-white" role="status">
      {label}
    </div>
  );
}

export function Swatch({ color, dashed = false }: { color: string; dashed?: boolean }) {
  return (
    <span
      className="mr-1 inline-block size-4 rounded-sm border-[3px] align-[-2px]"
      style={{ borderColor: color, borderStyle: dashed ? 'dashed' : 'solid' }}
    />
  );
}

// 아래 띠: 안내, 고친 수, 되돌리기, 저장해서 보내기
export function EditBar({ core, summary }: { core: EditCore; summary: ReactNode }) {
  const busy = core.mode.kind === 'working';
  return (
    <div className="shrink-0 space-y-2 border-t bg-white px-3 pt-2 pb-3 shadow-[0_-1px_4px_rgb(0_0_0/0.1)]">
      {core.notice && <p className="text-lg text-neutral-700" role="status">{core.notice}</p>}
      {summary}
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button" variant="outline" disabled={busy || core.edits.length === 0} onClick={() => void core.undo()}
          className="h-14 gap-1 px-1 text-lg"
        >
          <Undo2 className="size-5" />
          되돌리기
        </Button>
        <Button
          type="button" disabled={busy || !core.result} onClick={() => void core.saveAndShare()}
          className="h-14 gap-1 px-1 text-lg"
        >
          <Send className="size-5" />
          저장해서 보내기
        </Button>
      </div>
    </div>
  );
}

export function WorkingOverlay({ mode }: { mode: EditMode<unknown> }) {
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

// 고치는 창 안쪽 폼. 화면이 모자라면 입력칸만 줄어들고 버튼은 늘 보인다
export const EDIT_FORM = 'flex min-h-0 flex-col gap-4 *:shrink-0 [&>textarea]:shrink';

// 아래에서 올라오는 창의 틀. 화면보다 길어지면 창 안에서 스크롤한다
export function EditSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        // 자판을 띄울지는 입력칸(autoFocus)이 정한다. 창이 첫 칸을 대신 고르지 않게 한다
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus();
        }}
        className="top-auto bottom-0 left-0 flex max-h-[calc(100dvh-1rem)] max-w-none translate-x-0 translate-y-0 flex-col gap-5 overflow-y-auto rounded-none rounded-t-2xl p-5 text-lg sm:max-w-none data-open:slide-in-from-bottom-10 data-open:zoom-in-100 data-closed:zoom-out-100"
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function LeaveDialog({ core }: { core: EditCore }) {
  return (
    <AlertDialog open={core.mode.kind === 'leave'} onOpenChange={(next) => !next && core.stay()}>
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
          <AlertDialogAction variant="outline" onClick={core.leave} className="h-14 text-lg text-red-700">
            저장하지 않고 나가기
          </AlertDialogAction>
          <AlertDialogCancel variant="default" className="h-14 text-lg">계속 고치기</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
