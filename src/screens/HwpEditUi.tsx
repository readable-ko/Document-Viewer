import { useEffect, useState, type FormEvent, type MouseEvent, type RefObject } from 'react';
import { useHwpEditStore } from '@/app/edit-stores';
import { typedText } from '@/app/para-input';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { HwpHit, HwpMark } from '@/engines/hwp-edit';
import type { ViewStatus } from '@/viewer/DocumentView';
import { EditSheet, MARK_COLORS, Swatch, type EditorUi } from './EditUi';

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
  const count = result?.changed.length ?? 0;
  const pages = result && result.pagesAfter !== result.pagesBefore ? result : null;
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-4 text-lg">
        <span>
          고친 곳 <strong className="tabular-nums">{count}</strong>개
        </span>
        {count > 0 && <span className="text-base text-neutral-600"><Swatch color={MARK_COLORS.changed} />고친 곳</span>}
      </p>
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
  const close = useHwpEditStore((s) => s.close);
  return (
    <EditSheet open={mode.kind === 'target'} onClose={close}>
      {mode.kind === 'target' && <ParaForm key={JSON.stringify(mode.target.at)} hit={mode.target} onCancel={close} />}
    </EditSheet>
  );
}

const BLOCKED: Record<'object' | 'read-only', string> = {
  object: '이 글에는 표나 그림, 수식이 함께 들어 있어서 고칠 수 없어요. 표 안의 글이면 그 칸을 눌러 주세요.',
  'read-only': '이 문서는 보낸 곳에서 고치지 못하게 잠가 두었어요.',
};

function ParaForm({ hit, onCancel }: { hit: HwpHit; onCancel: () => void }) {
  const apply = useHwpEditStore((s) => s.apply);
  const original = hit.para.editable ? hit.para.text : '';
  const [text, setText] = useState(original);
  const title = <DialogTitle className="text-xl font-semibold">고칠 글</DialogTitle>;

  if (!hit.para.editable) {
    return (
      <>
        {title}
        <DialogDescription className="text-xl leading-relaxed text-neutral-800">{BLOCKED[hit.para.reason]}</DialogDescription>
        <Button type="button" onClick={onCancel} className="h-14 text-xl">
          확인
        </Button>
      </>
    );
  }

  const finish = (value: string) => {
    if (value === original) onCancel();
    else void apply({ at: hit.at, text: value });
  };

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        finish(text);
      }}
      className="grid gap-4"
    >
      {title}
      <DialogDescription className="text-lg text-neutral-600">글자를 고치고 바꾸기를 누르세요</DialogDescription>
      <textarea
        autoFocus
        aria-label="고칠 글"
        enterKeyHint="done"
        rows={1}
        value={text}
        onChange={(e) => {
          // 조합 중에 누른 Enter 는 줄바꿈으로 들어온다. 그 줄바꿈은 지우고 바꾸기로 본다
          const typed = typedText(text, e.target.value);
          setText(typed.text);
          if (typed.submit) finish(typed.text);
        }}
        onKeyDown={(e) => {
          // 한글 조합 중의 Enter 는 글자를 확정하는 키라서 여기서는 바꾸기로 보지 않는다
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            finish(text);
          }
        }}
        className="field-sizing-content max-h-[40dvh] min-h-16 w-full resize-none rounded-xl border-2 border-neutral-400 px-4 py-3 text-2xl leading-snug outline-none focus:border-blue-600"
      />
      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" onClick={onCancel} className="h-14 text-xl">
          취소
        </Button>
        <Button type="submit" className="h-14 text-xl">
          바꾸기
        </Button>
      </div>
    </form>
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
