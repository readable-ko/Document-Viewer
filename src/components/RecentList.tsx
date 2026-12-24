import { EllipsisVertical, Pencil, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { interceptBack } from '@/app/back-button';
import type { RecentMeta } from '@/app/recents';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { BottomSheet } from './BottomSheet';
import { FormatBadge } from './FormatBadge';
import { RenameSheet } from './RenameSheet';

const dateFormat = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// 목록 위에 떠 있는 창. 한 번에 하나만 뜬다
type Popup = { kind: 'menu' | 'rename' | 'remove'; item: RecentMeta };

export function RecentList({ items, onOpen, onRename, onRemove }: {
  items: RecentMeta[];
  onOpen: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
}) {
  const [popup, setPopup] = useState<Popup | null>(null);
  const close = useCallback(() => setPopup(null), []);

  if (items.length === 0) {
    return <p className="rounded-2xl bg-white p-6 text-center text-lg text-neutral-500">아직 본 문서가 없어요</p>;
  }
  return (
    <>
      <ul className="divide-y overflow-hidden rounded-2xl bg-white">
        {items.map((item) => (
          <li key={item.id} className="flex items-center">
            <button
              type="button"
              onClick={() => onOpen(item.id)}
              className="flex min-h-20 min-w-0 flex-1 items-center gap-4 p-4 text-left active:bg-neutral-100"
            >
              <FormatBadge format={item.format} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-lg leading-snug break-all">{item.name}</span>
                <span className="mt-1 block text-base text-neutral-500">{dateFormat.format(item.openedAt)}</span>
                {item.edited && <span className="mt-1 block text-base font-semibold text-blue-700">고친 문서</span>}
                {item.draft && <span className="mt-1 block text-base font-semibold text-orange-700">고치던 내용이 있어요</span>}
              </span>
            </button>
            <Button
              type="button"
              variant="ghost"
              aria-label={`${item.name} 이름 바꾸기와 지우기`}
              onClick={() => setPopup({ kind: 'menu', item })}
              className="mr-2 size-14 text-neutral-500"
            >
              <EllipsisVertical className="size-7" />
            </Button>
          </li>
        ))}
      </ul>
      <ItemMenu
        item={popup?.kind === 'menu' ? popup.item : null}
        onPick={(kind, item) => setPopup({ kind, item })}
        onClose={close}
      />
      <RenameSheet
        name={popup?.kind === 'rename' ? popup.item.name : null}
        onSave={(name) => popup && onRename(popup.item.id, name)}
        onClose={close}
      />
      <RemoveDialog item={popup?.kind === 'remove' ? popup.item : null} onConfirm={onRemove} onClose={close} />
    </>
  );
}

function ItemMenu({ item, onPick, onClose }: {
  item: RecentMeta | null;
  onPick: (kind: 'rename' | 'remove', item: RecentMeta) => void;
  onClose: () => void;
}) {
  const open = item !== null;
  useEffect(() => (open ? interceptBack(onClose) : undefined), [open, onClose]);
  return (
    <BottomSheet open={open} onClose={onClose}>
      {item && (
        <>
          <DialogTitle className="line-clamp-3 text-xl leading-snug font-semibold break-all">{item.name}</DialogTitle>
          <DialogDescription className="sr-only">이 문서로 할 일을 고르세요</DialogDescription>
          <div className="grid gap-3">
            <Button type="button" variant="outline" onClick={() => onPick('rename', item)} className="h-16 justify-start gap-3 px-5 text-xl">
              <Pencil className="size-6" />
              이름 바꾸기
            </Button>
            <Button type="button" variant="outline" onClick={() => onPick('remove', item)} className="h-16 justify-start gap-3 px-5 text-xl text-red-700">
              <Trash2 className="size-6" />
              목록에서 지우기
            </Button>
          </div>
          <Button type="button" variant="ghost" onClick={onClose} className="h-14 text-lg">닫기</Button>
        </>
      )}
    </BottomSheet>
  );
}

function RemoveDialog({ item, onConfirm, onClose }: {
  item: RecentMeta | null;
  onConfirm: (id: string) => void;
  onClose: () => void;
}) {
  const open = item !== null;
  useEffect(() => (open ? interceptBack(onClose) : undefined), [open, onClose]);
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      {item && (
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl">목록에서 지울까요?</AlertDialogTitle>
            <AlertDialogDescription className="text-lg break-all">
              {item.name}
              <br />
              {item.draft && '고치던 내용도 함께 없어져요. '}
              앱에 저장해 둔 사본만 지워요. 카카오톡이나 내 파일에 있는 원래 파일은 그대로 있어요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-14 text-lg">그대로 두기</AlertDialogCancel>
            <AlertDialogAction onClick={() => onConfirm(item.id)} className="h-14 text-lg">
              지우기
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
}
