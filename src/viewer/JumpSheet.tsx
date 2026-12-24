import { useEffect, useRef } from 'react';
import { interceptBack } from '@/app/back-button';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';

// 시트나 쪽을 골라 바로 가는 창. 이름이 있으면(시트) 한 줄에 하나씩, 없으면 번호판으로 보여 준다
export function JumpSheet({ open, unitLabel, count, labels, current, onPick, onClose }: {
  open: boolean;
  unitLabel: string;
  count: number;
  labels?: string[];
  current: number;
  onPick: (index: number) => void;
  onClose: () => void;
}) {
  useEffect(() => (open ? interceptBack(onClose) : undefined), [open, onClose]);
  return (
    <BottomSheet open={open} onClose={onClose}>
      <DialogTitle className="text-xl font-semibold">어느 {unitLabel}로 갈까요?</DialogTitle>
      <DialogDescription className="sr-only">누르면 그 {unitLabel}로 바로 갑니다</DialogDescription>
      <div className={labels ? 'grid min-h-0 gap-2 overflow-y-auto' : 'grid min-h-0 grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-2 overflow-y-auto'}>
        {Array.from({ length: count }, (_, i) => (
          <JumpButton key={i} current={i === current} onClick={() => onPick(i)} wide={!!labels}>
            {labels?.[i] ?? i + 1}
          </JumpButton>
        ))}
      </div>
      <Button type="button" variant="outline" onClick={onClose} className="h-14 shrink-0 text-lg">닫기</Button>
    </BottomSheet>
  );
}

function JumpButton({ current, wide, onClick, children }: {
  current: boolean;
  wide: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  // 목록이 길면 지금 보는 곳이 보이게 연다
  useEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: 'center' });
  }, [current]);
  return (
    <Button
      ref={ref}
      type="button"
      variant={current ? 'default' : 'outline'}
      aria-current={current || undefined}
      onClick={onClick}
      className={`h-auto min-h-14 text-lg tabular-nums ${wide ? 'justify-start px-4 py-2 text-left break-all whitespace-normal' : 'px-1'}`}
    >
      {children}
    </Button>
  );
}
