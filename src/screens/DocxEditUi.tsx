import type { MouseEvent } from 'react';
import { useDocxEditStore } from '@/app/edit-stores';
import { BottomSheet } from '@/components/BottomSheet';
import type { DocxEditResult, DocxParaRef } from '@/engines/docx-edit';
import { paraMark, paraOfMark } from '@/engines/docx-xml';
import { MARK_COLORS, type EditorUi } from './EditUi';
import { BlockedNotice, ChangedCount, ParaEditor } from './ParaEditUi';

// 워드 문단 고치기 화면 조각들. 상태는 useDocxEditStore 에서 읽는다.
// 렌더러가 본문 문단마다 dv-p-<번호> 클래스를 붙여 둔다. 쪽 하나는 section.docx 다.

const NUMBERED = '[class*="dv-p-"]';
// 머리말, 꼬리말, 각주는 쪽 바로 아래에 본문(article)과 나란히 있다
const OUTSIDE = 'section.docx > header, section.docx > footer, section.docx > ol';

// 누른 자리에서 가장 가까운 문단. 표 옆 여백을 누르면 그 줄의 칸이 잡히게 높이를 먼저 맞추고, 같은 높이에서 가로로 가까운 것을 고른다.
// 세로로 합쳐져 숨은 칸의 문단은 크기가 0 이라 뺀다
function nearestParagraph(scope: Element, x: number, y: number): Element | null {
  let nearest: { p: Element; dx: number; dy: number } | null = null;
  for (const p of scope.querySelectorAll(NUMBERED)) {
    const r = p.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const dx = Math.max(r.left - x, 0, x - r.right);
    const dy = Math.max(r.top - y, 0, y - r.bottom);
    if (!nearest || dy < nearest.dy || (dy === nearest.dy && dx < nearest.dx)) nearest = { p, dx, dy };
  }
  return nearest?.p ?? null;
}

// 고르기 모드에서 누른 문단을 찾는다. 폰에서는 글자가 작아 빗나가기 쉬워서, 빈 자리를 누르면 그 칸이나 쪽에서 가장 가까운 문단을 고른다
function pickParagraph(e: MouseEvent) {
  if (!(e.target instanceof Element)) return;
  const page = e.target.closest('section.docx');
  if (!page) return;
  e.preventDefault(); // 고르는 동안에는 문서 안 링크로 넘어가지 않는다
  const { open } = useDocxEditStore.getState();
  if (e.target.closest(OUTSIDE)) {
    void open('outside');
    return;
  }
  const paragraph = e.target.closest(NUMBERED) ?? nearestParagraph(e.target.closest('td') ?? page, e.clientX, e.clientY);
  const para = paragraph && paraOfMark(paragraph.className);
  void open(para === null ? 'none' : { para });
}

// 고친 문단(파랑)과 지금 고르는 문단(초록)에 테두리를 그리는 CSS
function markCss(result: DocxEditResult | null, selected: DocxParaRef | null): string {
  const rule = ({ para }: DocxParaRef, color: string) => `.doc-content .${paraMark(para)}{outline:3px solid ${color};outline-offset:1px}`;
  const rules = [
    ...(result?.changed ?? []).map((at) => rule(at, MARK_COLORS.changed)),
    ...(selected ? [rule(selected, MARK_COLORS.selected)] : []),
  ];
  return `@media screen{${rules.join('\n')}}`;
}

function DocxMarks() {
  const result = useDocxEditStore((s) => s.result);
  const mode = useDocxEditStore((s) => s.mode);
  const selected = mode.kind === 'target' && typeof mode.target !== 'string' ? mode.target.at : null;
  return <style>{markCss(result, selected)}</style>;
}

function DocxSummary() {
  return <ChangedCount count={useDocxEditStore((s) => s.result)?.changed.length ?? 0} />;
}

const UNNUMBERED: Record<'outside' | 'none', string> = {
  outside: '머리말과 꼬리말, 각주는 고칠 수 없어요. 본문의 글을 눌러 주세요.',
  none: '이 쪽에는 고칠 수 있는 글이 없어요.',
};

function ParaDialog() {
  const mode = useDocxEditStore((s) => s.mode);
  const apply = useDocxEditStore((s) => s.apply);
  const close = useDocxEditStore((s) => s.close);
  const target = mode.kind === 'target' ? mode.target : null;
  return (
    <BottomSheet open={target !== null} onClose={close}>
      {typeof target === 'string' && <BlockedNotice onClose={close}>{UNNUMBERED[target]}</BlockedNotice>}
      {target && typeof target !== 'string' && (
        <ParaEditor
          key={target.at.para}
          para={target.para}
          blocked="이 글에는 그림이나 링크, 글상자처럼 글자가 아닌 것이 함께 들어 있어서 고칠 수 없어요."
          onSubmit={(text) => void apply({ at: target.at, text })}
          onClose={close}
        />
      )}
    </BottomSheet>
  );
}

export const docxEditorUi: EditorUi = {
  canEdit: (rendererId) => rendererId === 'docx-preview',
  pickLabel: '바꿀 곳을 누르세요',
  pick: pickParagraph,
  Marks: DocxMarks,
  Dialog: ParaDialog,
  Summary: DocxSummary,
};
