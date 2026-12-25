// 문서가 화면보다 넓으면 넓은 만큼 화면을 맞춘다. HtmlActivity 가 문서의 스크립트보다 먼저 넣는다.
// 비밀번호를 넣은 뒤에야 내용이 생기는 문서가 있어서 때를 가리지 않고 되풀이해 잰다.
(() => {
  const running = Symbol.for('doc-viewer-fit');
  if (window !== window.top || window[running]) return;
  window[running] = true;
  const EVERY = 400;
  const MAX = 2400;
  const meta = document.createElement('meta');
  meta.name = 'viewport';
  let width = 0; // 0 이면 화면 폭 그대로다
  let screen = 0;
  let tried = new Map(); // 바로 앞에서 넓힌 까닭. 요소마다 넘친 폭
  const hopeless = new WeakMap(); // 넓혀도 줄지 않는 넘침. 폭이 정해진 틀이나 width:110% 같은 것이다

  const rootOf = (doc) => doc.scrollingElement ?? doc.documentElement;

  function setWidth(next, resetZoom = false) {
    width = next;
    meta.remove(); // 다시 넣어야 문서가 나중에 적은 것보다 우리 것이 먹는다
    meta.content = (width ? `width=${width}` : 'width=device-width') + (resetZoom ? ', initial-scale=1' : '');
    (document.head ?? document.documentElement).append(meta);
  }

  function overflows(doc, found = new Map()) {
    const root = rootOf(doc);
    if (root) found.set(root, root.scrollWidth - root.clientWidth);
    for (const frame of doc.querySelectorAll('iframe, frame')) {
      if (frame.contentDocument) overflows(frame.contentDocument, found);
    }
    return found;
  }

  function fit() {
    if (!document.documentElement) return;
    // 문서가 적어 둔 것은 확대를 막기도 한다. 늘 우리 것만 둔다
    const theirs = [...document.querySelectorAll('meta[name="viewport" i]')].filter((m) => m !== meta);
    theirs.forEach((m) => m.remove());
    const now = Math.round(visualViewport.width * visualViewport.scale);
    const turned = Math.abs(now - screen) > 8;
    // 확대한 채 돌릴 때마다 점점 커지지 않게 배율도 처음으로 돌린다. 문서를 여는 중에 하면 오른쪽이 잘린다
    const resetZoom = turned && screen > 0;
    screen = now;
    if (turned || !meta.isConnected) {
      tried = new Map();
      setWidth(0, resetZoom);
      return;
    }
    if (theirs.length) {
      setWidth(width);
      return;
    }
    const current = rootOf(document).clientWidth;
    if (width && Math.abs(current - width) > 2) return; // 바꾼 폭이 아직 화면에 닿지 않았다

    const found = overflows(document);
    const stuck = [...found].filter(([el, over]) => tried.has(el) && over >= tried.get(el));
    tried = new Map();
    if (stuck.length) {
      stuck.forEach(([el, over]) => hopeless.set(el, over));
      setWidth(0);
      return;
    }
    const wide = [...found].filter(([el, over]) => over > (hopeless.get(el) ?? 1));
    if (!wide.length || current >= MAX) return;
    tried = new Map(wide);
    setWidth(Math.min(MAX, current + Math.max(...tried.values())));
  }

  fit();
  setInterval(fit, EVERY);
})();
