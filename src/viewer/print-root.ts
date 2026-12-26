// 그려 둔 쪽을 종이에 옮긴다. 보이는 화면은 건드리지 않고 쪽을 복사해서, 인쇄할 때만 나오는 자리(.print-root)에 놓는다.
// 안드로이드의 WebView 는 종이 크기를 한 가지만 쓴다. 방향은 쪽마다 바뀌지만 크기가 다른 쪽은 그 종이 가운데에 놓인다.

export type Paper = { width: number; height: number }; // px, 96dpi
export type PrintRoot = { paper: Paper; remove: () => void };

const A4_RATIO = 297 / 210;

// 종이 한 장의 크기. 워드 쪽은 글이 길면 종이보다 길게 그려지고, 원래 종이 높이는 min-height 에 있다
function paperOf(page: HTMLElement): Paper & { long: boolean } {
  const { width, height } = page.getBoundingClientRect();
  if (!page.matches('section.docx')) return { width, height, long: false };
  const sheet = parseFloat(getComputedStyle(page).minHeight) || width * A4_RATIO;
  return { width, height: sheet, long: height > sheet + 1 };
}

const mostCommon = (papers: Paper[]): Paper => {
  const count = (p: Paper) => papers.filter((q) => Math.abs(q.width - p.width) < 1 && Math.abs(q.height - p.height) < 1).length;
  return papers.reduce((best, p) => (count(p) > count(best) ? p : best));
};

export async function openPrintRoot(pages: HTMLElement[]): Promise<PrintRoot> {
  if (pages.length === 0) throw new Error('만들 쪽이 없어요');
  const root = document.createElement('div');
  root.className = 'print-root doc-content';
  root.ariaHidden = 'true';
  root.inert = true;
  const style = document.createElement('style');
  const copies = pages.map((page) => page.cloneNode(true) as HTMLElement);
  root.append(style, ...copies);
  // 맨 앞에 둔다. 한글 쪽의 SVG 는 url(#이름)으로 제 안의 도형을 찾는데, 이름이 같으면 앞의 것이 쓰인다.
  // 인쇄할 때는 원래 화면이 숨어서 그쪽 도형을 찾으면 그림이 빠진다
  document.body.prepend(root);
  try {
    const papers = copies.map(paperOf);
    style.textContent = papers.map((p, i) => `@page sheet${i}{size:${p.width}px ${p.height}px;margin:0}`).join('');
    copies.forEach((copy, i) => {
      copy.classList.add('print-page');
      copy.classList.toggle('print-long', papers[i].long);
      copy.style.setProperty('page', `sheet${i}`);
      if (!papers[i].long) copy.style.height = `${papers[i].height}px`;
    });
    await Promise.all([...root.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
    await document.fonts.ready;
    return { paper: mostCommon(papers), remove: () => root.remove() };
  } catch (e) {
    root.remove();
    throw e;
  }
}
