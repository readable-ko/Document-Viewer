// 한글 문단 고치기를 시험 문서와 실제 샘플(.hwp)로 확인한다.
// 문서마다 고칠 수 있는 빈 칸, 글자 칸, 본문 문단을 하나씩 골라 표시 글자를 넣고,
// 막힌 문단 수, 손실 보고, 다시 열기 결과만 출력한다. 거래처 문서의 글자와 파일 이름은 출력하지 않는다.
// 쪽 수는 Node 의 가짜 글자 폭으로 잰 값이라 참고만 한다(진짜 글꼴은 브라우저에서 본다).
// 사용: node tools/check-hwp-edit.mjs [--out <폴더>]
//   --out 을 주면 고친 파일(form.hwp, sample-<번호>.hwp)과 넣은 글자 목록(.expect.json)을 쓴다.
//   tools/check-hwp-hancom.ps1 이 이 폴더를 PC 한컴으로 열어 본다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import init, { HwpDocument } from '@rhwp/core';
import { applyHwpEdits, hitParagraph } from '../src/engines/hwp-edit.ts';

const outIndex = process.argv.indexOf('--out');
const outDir = outIndex > 0 ? process.argv[outIndex + 1] : undefined;
if (outDir) mkdirSync(outDir, { recursive: true });

globalThis.measureTextWidth = (font, text) => {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 12);
  return [...text].reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2e80 ? size : size * 0.55), 0);
};
await init({ module_or_path: readFileSync(createRequire(import.meta.url).resolve('@rhwp/core/rhwp_bg.wasm')) });

// 넣는 글자. 원래 문서에 없을 만한 것으로 고른다
const MARK = { empty: '홍길동', cell: '가나다', body: '라마바' };

// 쪽마다 격자로 눌러 보며 서로 다른 문단을 모으고, 문단마다 한 번씩 hitParagraph 를 부른다
function scan(bytes) {
  const doc = new HwpDocument(bytes);
  const points = new Map();
  for (let page = 0; page < doc.pageCount(); page++) {
    const { width, height } = JSON.parse(doc.getPageInfo(page));
    for (let y = 20; y < height; y += 8) {
      for (let x = 20; x < width; x += 16) {
        const { sectionIndex, paragraphIndex, parentParaIndex, cellPath } = JSON.parse(doc.hitTest(page, x, y));
        const key = JSON.stringify([sectionIndex, paragraphIndex, parentParaIndex, cellPath]);
        if (!points.has(key)) points.set(key, [page, x, y]);
      }
    }
  }
  doc.free();
  return [...points.values()].map(([page, x, y]) => hitParagraph(bytes, page, x, y)).filter(Boolean);
}

function check(label, bytes) {
  const hits = scan(bytes);
  const editable = hits.filter((h) => h.para.editable);
  const blocked = hits.filter((h) => !h.para.editable).map((h) => h.para.reason);
  const empty = editable.find((h) => h.at.kind === 'cell' && h.para.text === '');
  const cell = editable.find((h) => h.at.kind === 'cell' && h.para.text.length >= 2);
  const body = editable.find((h) => h.at.kind === 'body' && h.para.text.length >= 2);
  const edits = [];
  if (empty) edits.push({ at: empty.at, text: MARK.empty });
  // 칸은 가운데에 넣고(끝 글자 앞), 본문은 끝에 붙인다
  if (cell) edits.push({ at: cell.at, text: cell.para.text.slice(0, -1) + MARK.cell + cell.para.text.slice(-1) });
  if (body) edits.push({ at: body.at, text: `${body.para.text} ${MARK.body}` });
  const result = applyHwpEdits(bytes, edits);
  const again = applyHwpEdits(bytes, edits);
  const reopened = new HwpDocument(result.bytes);
  const reopenPages = reopened.pageCount();
  reopened.free();
  console.log(JSON.stringify({
    doc: label,
    paragraphs: hits.length,
    editable: editable.length,
    blocked: Object.fromEntries([...new Set(blocked)].map((r) => [r, blocked.filter((b) => b === r).length])),
    edits: edits.length,
    sameBytesTwice: result.bytes.length === again.bytes.length && result.bytes.every((b, i) => b === again.bytes[i]),
    pagesNode: `${result.pagesBefore}->${result.pagesAfter}`,
    reopenPages,
  }));
  if (outDir) {
    writeFileSync(join(outDir, `${label}.hwp`), result.bytes);
    const expect = [empty && MARK.empty, cell && MARK.cell, body && MARK.body].filter(Boolean);
    writeFileSync(join(outDir, `${label}.expect.json`), JSON.stringify(expect));
  }
}

check('form', new Uint8Array(readFileSync(new URL('../src/engines/testdata/hwp-form.hwp', import.meta.url))));
const configUrl = new URL('../samples.local.json', import.meta.url);
if (existsSync(configUrl)) {
  const config = JSON.parse(readFileSync(configUrl, 'utf8'));
  config.files.forEach((name, i) => {
    if (name.toLowerCase().endsWith('.hwp')) check(`sample-${i}`, new Uint8Array(readFileSync(join(config.dir, name))));
  });
}
