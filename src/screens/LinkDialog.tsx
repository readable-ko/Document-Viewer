import { useEffect, type MouseEvent } from 'react';
import { interceptBack } from '@/app/back-button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

// 문서 안의 링크를 누르면 바로 넘어가지 않게 붙잡고, 바깥 주소면 돌려준다. 그냥 두면 Capacitor 가 묻지 않고 브라우저나 전화 앱으로 넘긴다.
// 목차처럼 문서 안으로 가는 링크는 여기서 옮겨 준다. 브라우저에 맡기면 주소가 바뀌어서 앱이 뒤로 간 줄 알고 문서를 닫는다
export function catchLink(e: MouseEvent): URL | null {
  const link = e.target instanceof Element ? e.target.closest('a') : null;
  const href = link?.getAttribute('href');
  if (!link || !href) return null;
  e.preventDefault();
  if (href.startsWith('#')) {
    link.closest('.doc-content')?.querySelector(`#${CSS.escape(href.slice(1))}`)?.scrollIntoView();
    return null;
  }
  return URL.canParse(link.href) ? new URL(link.href) : null;
}

export function LinkDialog({ link, onClose }: { link: URL | null; onClose: () => void }) {
  useEffect(() => (link ? interceptBack(onClose) : undefined), [link, onClose]);
  if (!link) return null;
  // https:// 없이 적은 주소는 앱 안의 주소로 읽혀서 갈 곳이 없다
  const web = /^https?:$/.test(link.protocol) && link.origin !== location.origin;
  return (
    <AlertDialog open onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-xl">{web ? '문서 속 링크를 열까요?' : '이 링크는 열지 않아요'}</AlertDialogTitle>
          <AlertDialogDescription className="text-lg break-keep">
            {web
              ? '누르면 인터넷으로 나가요. 모르는 사람이 보낸 문서라면 열지 마세요. 앱을 설치하라고 하면 설치하지 마세요.'
              : '인터넷 주소가 아닌 링크는 안전을 위해 막았어요.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {/* 앞에 아는 이름을 붙여 속이는 주소가 많아서 진짜로 가는 곳만 보여 준다 */}
        {web && <p className="rounded-lg bg-neutral-100 p-3 text-lg font-semibold break-all">{link.host}</p>}
        <AlertDialogFooter>
          {web && (
            <AlertDialogAction asChild variant="outline" className="h-14 text-lg">
              <a href={link.href} target="_blank" rel="noreferrer" onClick={onClose}>브라우저로 열기</a>
            </AlertDialogAction>
          )}
          <AlertDialogCancel variant="default" className="h-14 text-lg">{web ? '열지 않기' : '확인'}</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
