// 보고 있는 HTML 을 PDF 로 만들 글로 옮긴다. HtmlActivity 가 문서에 넣어 돌리고, 돌려받은 글을 스크립트를 끈 창에서 인쇄한다.
// 보안 HTML 은 푼 내용을 iframe 에 넣는다. 그대로 인쇄하면 iframe 은 오른쪽이 잘리고 줄이 쪽 사이에서 반으로 갈린다.
// 그래서 글이 가장 많은 문서 하나만 꺼낸다. 비밀번호를 넣는 화면도 함께 빠진다.
(() => {
  const PAPER = 718; // A4 폭(794px)에서 양쪽 10mm 를 뺀 것
  const documents = (doc) => [doc, ...[...doc.querySelectorAll('iframe, frame')].flatMap((f) => (f.contentDocument?.body ? documents(f.contentDocument) : []))];
  const letters = (doc) => doc.body?.innerText.trim().length ?? 0;
  const doc = documents(document).reduce((best, next) => (letters(next) > letters(best) ? next : best));
  const root = doc.documentElement;
  const copy = root.cloneNode(true);

  // 복사하면 사라지는 것: 캔버스에 그린 그림과 입력칸에 적은 글
  const drawn = root.querySelectorAll('canvas');
  copy.querySelectorAll('canvas').forEach((canvas, i) => {
    const image = doc.createElement('img');
    try {
      image.src = drawn[i].toDataURL();
    } catch {
      return; // 다른 곳에서 온 그림이 섞이면 읽을 수 없다
    }
    image.style.cssText = canvas.style.cssText;
    image.width = drawn[i].clientWidth;
    image.height = drawn[i].clientHeight;
    canvas.replaceWith(image);
  });
  const typed = root.querySelectorAll('input, textarea, select');
  copy.querySelectorAll('input, textarea, select').forEach((field, i) => {
    const now = typed[i];
    if (now.type === 'password') field.removeAttribute('value');
    else if (now.type === 'checkbox' || now.type === 'radio') field.toggleAttribute('checked', now.checked);
    else if (now.tagName === 'TEXTAREA') field.textContent = now.value;
    else if (now.tagName === 'SELECT') [...field.options].forEach((option, k) => option.toggleAttribute('selected', k === now.selectedIndex));
    else field.setAttribute('value', now.value);
  });

  // noscript 는 스크립트를 끈 창에서 "스크립트를 켜 주세요" 같은 글로 나타난다
  copy.querySelectorAll('script, noscript, meta[http-equiv="refresh" i]').forEach((el) => el.remove());
  // 넓은 문서는 종이 폭에 맞춰 줄인다. WebView 는 넘친 오른쪽을 잘라 버린다
  const zoom = Math.min(1, PAPER / Math.max(root.scrollWidth, doc.body?.scrollWidth ?? 0));
  const style = doc.createElement('style');
  style.textContent = `@page{size:auto;margin:10mm}@media print{html{zoom:${zoom}}*{print-color-adjust:exact!important;-webkit-print-color-adjust:exact!important}tr,img{break-inside:avoid}}`;
  copy.append(style);
  return (doc.compatMode === 'CSS1Compat' ? '<!DOCTYPE html>' : '') + copy.outerHTML;
})()
