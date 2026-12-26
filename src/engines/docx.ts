import { parseAsync, renderDocument, type Options } from 'docx-preview';
import { paraOfMark, tagParagraphs } from './docx-xml';
import { openOoxml } from './ooxml';
import type { Renderer } from './types';

const OPTIONS: Partial<Options> = { inWrapper: true, breakPages: true, ignoreWidth: false };

// docx-preview 가 읽어 낸 문서에서 여기서 쓰는 부분만 적었다. 패키지의 타입은 비어 있다
type ModelNode = { type: string; name?: string; className?: string; children?: ModelNode[] };
type Model = { documentPart: { body: ModelNode } };

// 문단 맨 앞에 넣어 둔 번호 책갈피를 떼고, 같은 이름을 화면 문단의 클래스로 옮긴다
function marksToClasses(node: ModelNode): void {
  const first = node.children?.[0];
  if (node.type === 'paragraph' && first?.type === 'bookmarkStart' && first.name && paraOfMark(first.name) !== null) {
    node.children?.shift();
    node.className = [node.className, first.name].filter(Boolean).join(' ');
  }
  node.children?.forEach(marksToClasses);
}

// 워드는 HTML 파일을 통째로 품을 수 있고(altChunk), docx-preview 는 그것을 iframe 으로 그린다.
// 가두지 않으면 품은 HTML 이 저절로 다른 주소로 옮겨 가려 한다. 문서에 붙이기 전에 해야 듣는다
async function show(model: Model, container: HTMLElement): Promise<void> {
  const nodes = await renderDocument(model, OPTIONS);
  for (const node of nodes) {
    if (!(node instanceof Element)) continue;
    for (const frame of node.querySelectorAll('iframe')) {
      frame.setAttribute('sandbox', '');
      frame.style.pointerEvents = 'none'; // 안의 링크는 붙잡을 수 없어서 누르지 못하게 한다
    }
  }
  container.replaceChildren(...nodes);
}

// docx-preview 는 화면의 문단이 document.xml 의 몇 번째 문단인지 알려 주지 않는다.
// 문단마다 번호를 적은 사본을 그려서 화면의 <p> 가 dv-p-<번호> 클래스를 갖게 한다. 사본은 이 함수 밖으로 나가지 않는다
async function renderTagged(bytes: Uint8Array, container: HTMLElement): Promise<void> {
  const { zip, path, xml } = await openOoxml(bytes, 'word/document.xml');
  // 본문만 압축하지 않고 넣는다. 나머지 항목은 압축을 풀지 않고 그대로 옮겨진다
  zip.file(path, tagParagraphs(xml), { compression: 'STORE', createFolders: false });
  const copy = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const model: Model = await parseAsync(copy, OPTIONS);
  marksToClasses(model.documentPart.body);
  await show(model, container);
}

export const docxRenderer: Renderer = {
  id: 'docx-preview',
  label: 'docx-preview (HTML)',
  formats: ['docx'],
  async render(bytes, container) {
    const notes: string[] = [];
    try {
      await renderTagged(bytes, container);
    } catch (e) {
      // 번호를 붙이지 못해도 보기는 되어야 한다. 이때는 누를 문단이 없어서 고칠 수 없다
      notes.push(`문단 번호를 붙이지 못함: ${e instanceof Error ? e.message : String(e)}`);
      await show(await parseAsync(bytes, OPTIONS), container);
    }
    const pages = [...container.querySelectorAll<HTMLElement>('section.docx')];
    return { pages, unit: 'page', notes };
  },
};
