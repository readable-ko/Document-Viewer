import { useEffect, type MouseEvent, type RefObject } from 'react';
import { useHwpEditStore } from '@/app/edit-stores';
import { BottomSheet } from '@/components/BottomSheet';
import type { HwpMark } from '@/engines/hwp-edit';
import type { ViewStatus } from '@/viewer/DocumentView';
import { MARK_COLORS, type EditorUi } from './EditUi';
import { ChangedCount, ParaEditor } from './ParaEditUi';

// 한글 문단 고치기 화면 조각들. 상태는 useHwpEditStore 에서 읽는다.
// 렌더러는 쪽마다 SVG 하나를 그린다(.doc-page > svg). 좌표는 SVG viewBox 기준이라 확대, 스크롤과 상관없다.

function viewBoxOf(svg: SVGSVGElement): { x: number; y: number; width: number; height: number } {
  const v = svg.viewBox.baseVal;
  return v && v.width > 0 ? v : { x: 0, y: 0, width: svg.width.baseVal.value, height: svg.height.baseVal.value };
}

// 고르기 모드에서 누른 쪽 번호와 그 쪽 안 좌표를 찾는다
function pickParagraph(e: MouseEvent) {
  if (!(e.target instanceof Element)) return;
  const frame = e.target.closest('.doc-page');
  const svg = frame?.querySelector('svg');
  if (!frame?.parentElement || !svg) return;
  const page = [...frame.parentElement.children].filter((el) => el.classList.contains('doc-page')).indexOf(frame);
  const box = svg.getBoundingClientRect();
  if (page < 0 || box.width === 0 || box.height === 0) return;
  const view = viewBoxOf(svg);
  const x = view.x + ((e.clientX - box.left) / box.width) * view.width;
  const y = view.y + ((e.clientY - box.top) / box.height) * view.height;
  void useHwpEditStore.getState().open({ page, x, y });
}

// 글자에 겹치지 않게 테두리를 조금 밖으로 둔다(쪽 px)
const MARK_PAD = 2;

// 고른 문단(초록)과 고친 문단(파랑)을 쪽 위에 테두리로 겹쳐 그린다.
// 다시 그릴 때마다 쪽 요소가 새로 생기므로, 그리기가 끝난(status done) 뒤에 붙인다
function HwpMarks({ status, content }: { status: ViewStatus | null; content: RefObject<HTMLDivElement | null> }) {
  const result = useHwpEditStore((s) => s.result);
  const mode = useHwpEditStore((s) => s.mode);
  useEffect(() => {
    const frames = content.current?.querySelectorAll<HTMLElement>('.doc-page');
    if (status?.kind !== 'done' || !frames) return;
    const marks: [HwpMark, string][] = [
      ...(result?.marks ?? []).map((m): [HwpMark, string] => [m, MARK_COLORS.changed]),
      ...(mode.kind === 'target' ? mode.target.marks : []).map((m): [HwpMark, string] => [m, MARK_COLORS.selected]),
    ];
    const added: HTMLElement[] = [];
    for (const [mark, color] of marks) {
      const frame = frames[mark.page];
      const svg = frame?.querySelector('svg');
      if (!frame || !svg) continue;
      const view = viewBoxOf(svg);
      const el = document.createElement('div');
      el.className = 'hwp-mark';
      Object.assign(el.style, {
        position: 'absolute',
        pointerEvents: 'none',
        left: `${((mark.x - MARK_PAD - view.x) / view.width) * 100}%`,
        top: `${((mark.y - MARK_PAD - view.y) / view.height) * 100}%`,
        width: `${((mark.width + MARK_PAD * 2) / view.width) * 100}%`,
        height: `${((mark.height + MARK_PAD * 2) / view.height) * 100}%`,
        outline: `3px solid ${color}`,
        borderRadius: '2px',
      });
      frame.style.position = 'relative';
      frame.appendChild(el);
      added.push(el);
    }
    return () => added.forEach((el) => el.remove());
  }, [status, content, result, mode]);
  return null;
}

function HwpSummary() {
  const result = useHwpEditStore((s) => s.result);
  const pages = result && result.pagesAfter !== result.pagesBefore ? result : null;
  return (
    <>
      <ChangedCount count={result?.changed.length ?? 0} />
      {pages && (
        <p className="rounded-lg bg-amber-100 px-3 py-2 text-lg text-amber-900" role="status">
          {pages.pagesBefore}쪽에서 {pages.pagesAfter}쪽으로 {pages.pagesAfter > pages.pagesBefore ? '늘었어요' : '줄었어요'}
        </p>
      )}
    </>
  );
}

function ParaDialog() {
  const mode = useHwpEditStore((s) => s.mode);
  const apply = useHwpEditStore((s) => s.apply);
  const close = useHwpEditStore((s) => s.close);
  const target = mode.kind === 'target' ? mode.target : null;
  return (
    <BottomSheet open={target !== null} onClose={close}>
      {target && (
        <ParaEditor
          key={JSON.stringify(target.at)}
          para={target.para}
          blocked="이 글에는 표나 그림, 수식이 함께 들어 있어서 고칠 수 없어요. 표 안의 글이면 그 칸을 눌러 주세요."
          onSubmit={(text) => void apply({ at: target.at, text })}
          onClose={close}
        />
      )}
    </BottomSheet>
  );
}

// .hwp 만 고친다. .hwpx 는 확인하지 않아서 고치기 버튼을 두지 않는다(편집기 표에 hwp 만 있다)
export const hwpEditorUi: EditorUi = {
  canEdit: (rendererId) => rendererId === 'rhwp',
  pickLabel: '바꿀 곳을 누르세요',
  pick: pickParagraph,
  Marks: HwpMarks,
  Dialog: ParaDialog,
  Summary: HwpSummary,
};
