import type { ReactNode } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';

// 아래에서 올라오는 창의 틀. 화면보다 길어지면 창 안에서 스크롤한다
export function BottomSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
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
