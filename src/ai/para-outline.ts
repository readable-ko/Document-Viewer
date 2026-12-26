import { listDocxParagraphs, readParagraph, type DocxEdit } from '../engines/docx-edit.ts';
import { listHwpParagraphs, readHwpParagraph, type HwpEdit } from '../engines/hwp-edit.ts';
import type { ListedPara, ParaForEdit } from '../engines/para-edit.ts';
import { fromLine, LOCKED, NO_SUCH_SPOT, toLine, withinLimit, type Outline } from './outline.ts';

const LAYOUT = `글 문서다. 자리는 문단 번호다(예: 7). "|" 로 시작하는 줄은 표의 한 줄이고, " | " 는 칸, " / " 는 같은 칸 안의 문단을 나눈다.
번호 뒤에 글이 없으면 빈 칸이고, 빈 칸에도 넣을 수 있다. 새 글자는 그 문단의 처음부터 끝까지 전부 적는다.`;

// 표 밖의 빈 문단은 간격을 띄우려고 둔 것이라 뺀다. 표의 빈 칸은 채워 넣을 곳이라 남긴다
function writeLines<Ref>(paras: ListedPara<Ref>[]): string {
  const lines: string[] = [];
  let open: { row: number; col: number } | null = null; // 지금 쓰고 있는 표 줄
  paras.forEach(({ text, editable, cell }, id) => {
    if (!text && !(editable && cell)) return;
    const item = `${id}${editable ? ':' : '='}${toLine(text)}`;
    if (!cell) lines.push(item);
    else if (open?.row !== cell.row) lines.push(`| ${item}`);
    else lines[lines.length - 1] += (open.col === cell.col ? ' / ' : ' | ') + item;
    open = cell ?? null;
  });
  return withinLimit(lines.join('\n'));
}

// 표 칸이면 같은 줄에서 바로 앞에 글이 든 칸("성명")
function rowName<Ref>(paras: ListedPara<Ref>[], id: number): string {
  const here = paras[id].cell;
  if (!here) return '';
  for (let i = id - 1; paras[i]?.cell?.row === here.row; i--) if (paras[i].cell?.col !== here.col && paras[i].text) return paras[i].text;
  return '';
}

function outlineParagraphs<Ref>(
  paras: ListedPara<Ref>[] | null,
  read: (at: Ref) => Promise<ParaForEdit | undefined>,
): Outline<{ at: Ref; text: string }> {
  if (!paras) throw new Error(LOCKED);
  return {
    layout: LAYOUT,
    text: writeLines(paras),
    similar: () => [],
    sameName: () => [],
    find: async (id) => {
      const listed = /^\d+$/.test(id.trim()) ? paras[Number(id)] : undefined;
      const para = listed && (await read(listed.at));
      if (!listed || !para) return NO_SUCH_SPOT;
      if (!para.editable) return { editable: false, reason: '그림이나 수식이 함께 든 문단이라 고칠 수 없어요' };
      const before = para.text;
      return {
        editable: true,
        id: String(Number(id)),
        place: '',
        label: rowName(paras, Number(id)),
        before,
        shown: before,
        change: (text) => {
          const after = fromLine(text, before);
          return { after, shown: after, edit: { at: listed.at, text: after } };
        },
      };
    },
  };
}

export const outlineDocx = async (bytes: Uint8Array): Promise<Outline<DocxEdit>> =>
  outlineParagraphs(await listDocxParagraphs(bytes), async (at) => (await readParagraph(bytes, at))?.para);

// rhwp 초기화는 부르는 쪽이 먼저 한다(hwp-edit.ts 와 같다)
export const outlineHwp = async (bytes: Uint8Array): Promise<Outline<HwpEdit>> =>
  outlineParagraphs(listHwpParagraphs(bytes), async (at) => readHwpParagraph(bytes, at));
