import { useEffect } from 'react';
import policy from '../../PRIVACY.md?raw';
import { interceptBack } from '@/app/back-button';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';

// 저장소의 PRIVACY.md 를 그대로 보여 준다. Play 에 적는 주소와 앱 안의 글이 달라지지 않게 하려는 것이다
const [heading, intro, ...lines] = policy.split(/\r?\n/).filter(Boolean).map((line) => line.replace(/<(https:[^>]+)>/g, '$1'));

export function PrivacySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => (open ? interceptBack(onClose) : undefined), [open, onClose]);
  return (
    <BottomSheet open={open} onClose={onClose}>
      <DialogTitle className="text-xl font-semibold">{heading.replace(/^# /, '')}</DialogTitle>
      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain text-lg leading-relaxed break-words select-text">
        <DialogDescription className="text-lg text-neutral-800">{intro}</DialogDescription>
        {lines.map((line) =>
          line.startsWith('## ') ? <h3 key={line} className="pt-3 font-semibold">{line.slice(3)}</h3> : <p key={line}>{line.replace(/^- /, '')}</p>,
        )}
      </div>
      <Button type="button" onClick={onClose} className="h-14 shrink-0 text-xl">닫기</Button>
    </BottomSheet>
  );
}
