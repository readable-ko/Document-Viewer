import { Trash2 } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import type { RecentMeta } from '@/app/recents';
import { FormatBadge } from './FormatBadge';

const dateFormat = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function RecentList({ items, onOpen, onRemove }: {
  items: RecentMeta[];
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  if (items.length === 0) {
    return <p className="rounded-2xl bg-white p-6 text-center text-lg text-neutral-500">아직 본 문서가 없어요</p>;
  }
  return (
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
              {item.draft && <span className="mt-1 block text-base font-semibold text-orange-700">고치던 내용이 있어요</span>}
            </span>
          </button>
          <RemoveButton name={item.name} hasDraft={!!item.draft} onConfirm={() => onRemove(item.id)} />
        </li>
      ))}
    </ul>
  );
}

function RemoveButton({ name, hasDraft, onConfirm }: { name: string; hasDraft: boolean; onConfirm: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" aria-label={`${name} 목록에서 지우기`} className="mr-2 size-14 text-neutral-500">
          <Trash2 className="size-6" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-xl">목록에서 지울까요?</AlertDialogTitle>
          <AlertDialogDescription className="text-lg break-all">
            {name}
            <br />
            {hasDraft && '고치던 내용도 함께 없어져요. '}
            앱에 저장해 둔 사본만 지워요. 카카오톡이나 내 파일에 있는 원래 파일은 그대로 있어요.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-14 text-lg">그대로 두기</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} className="h-14 text-lg">
            지우기
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
