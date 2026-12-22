// 워드 문단 고치기를 시험 문서와 실제 샘플(.docx)로 확인한다.
// 문서마다 두 가지로 고친다. 하나는 빈 칸, 서식이 섞인 문단, 본문 문단을 한 곳씩 고치고, 하나(-all)는 고칠 수 있는 문단을 모두 고친다.
// 막힌 문단 수, 다시 적용한 결과, 바뀐 zip 항목만 출력한다. 거래처 문서의 글자와 파일 이름은 출력하지 않는다.
// 사용: node tools/check-docx-edit.mjs [--out <폴더>]
//   --out 을 주면 고친 파일과 넣은 글자 목록(.expect.json)을 쓴다. 샘플 글자가 들어가므로 저장소 밖 폴더를 준다.
//   tools/check-docx-word.ps1 이 이 폴더를 PC 워드로 열어 글자와 글자별 굵기, 크기를 본다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { applyDocxEdits, readParagraph } from '../src/engines/docx-edit.ts';
import { scanParagraphs } from '../src/engines/docx-xml.ts';
import { openOoxml } from '../src/engines/ooxml.ts';

const outIndex = process.argv.indexOf('--out');
const outDir = outIndex > 0 ? process.argv[outIndex + 1] : undefined;
if (outDir) mkdirSync(outDir, { recursive: true });

// 문단 글자마다의 서식 "13B"(13pt 굵게), "11". 크기를 직접 적지 않은 run 이 있으면 스타일을 봐야 하므로 null 이다
function fontsOf(xml, { openEnd, closeStart }) {
  const fonts = [];
  for (const [, rPr = '', content] of xml.slice(openEnd, closeStart).matchAll(/<w:r(?:\s[^>]*)?>(?:<w:rPr>(.*?)<\/w:rPr>)?(.*?)<\/w:r>/gs)) {
    const halfPoints = /<w:sz w:val="(\d+)"/.exec(rPr)?.[1];
    const bold = /<w:b(?: w:val="(?:1|true|on)")?\/>/.test(rPr);
    for (const [, text] of content.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)) {
      if (!halfPoints || text.includes('&')) return null;
      fonts.push(...[...text].map(() => `${halfPoints / 2}${bold ? 'B' : ''}`));
    }
  }
  return fonts;
}

// 끝 글자 앞에 표시 글자를 넣는다. 새 글자는 바로 앞 글자의 서식이어야 한다. 앞은 워드에서 찾을 만큼만 남긴다
function insertMark(text, fonts, mark) {
  const at = text.length - 1;
  const from = Math.max(0, at - 20);
  const expect = { text: text.slice(from, at) + mark + text.slice(at) };
  if (fonts?.length === text.length) expect.fonts = [...fonts.slice(from, at), ...[...mark].map(() => fonts[at - 1]), fonts[at]];
  return { text: text.slice(0, at) + mark + text.slice(at), expect };
}

async function changedParts(before, after) {
  const [a, b] = [await JSZip.loadAsync(before), await JSZip.loadAsync(after)];
  if (Object.keys(a.files).join() !== Object.keys(b.files).join()) return '항목 목록이 다름';
  const changed = [];
  for (const path of Object.keys(a.files)) {
    const [x, y] = [await a.files[path].async('nodebuffer'), await b.files[path].async('nodebuffer')];
    if (!x.equals(y)) changed.push(path);
  }
  return changed;
}

async function check(label, bytes) {
  const { xml } = await openOoxml(bytes, 'word/document.xml');
  const paragraphs = scanParagraphs(xml);
  const targets = await Promise.all(paragraphs.map((_, para) => readParagraph(bytes, { para })));
  const editable = targets.flatMap(({ at, para }) => (para.editable ? [{ at, text: para.text, fonts: fontsOf(xml, paragraphs[at.para]) }] : []));
  const plain = editable.filter((p) => p.text.length >= 2 && !/[\t\n]/.test(p.text));
  const empty = editable.find((p) => p.text === '');
  const mixed = plain.find((p) => new Set(p.fonts).size > 1);
  const body = plain.findLast((p) => p !== mixed);

  const some = [];
  if (empty) some.push({ at: empty.at, text: '홍길동', expect: { text: '홍길동' } });
  if (mixed) some.push({ at: mixed.at, ...insertMark(mixed.text, mixed.fonts, '가나다') });
  if (body) some.push({ at: body.at, ...insertMark(body.text, body.fonts, '라마바') });
  // 문단마다 다른 표시 글자
  const all = editable.map((p) => {
    const mark = `가${p.at.para}나`;
    return /[\t\n]/.test(p.text) || p.text.length < 2 ? { at: p.at, text: p.text + mark, expect: { text: mark } } : { at: p.at, ...insertMark(p.text, p.fonts, mark) };
  });

  for (const [name, edits] of [[label, some], [`${label}-all`, all]]) {
    const started = performance.now();
    const result = await applyDocxEdits(bytes, edits);
    const ms = Math.round(performance.now() - started);
    const again = await applyDocxEdits(bytes, edits);
    console.log(JSON.stringify({
      doc: name, paragraphs: paragraphs.length, editable: editable.length,
      blocked: Object.fromEntries(Object.entries(Object.groupBy(targets.filter((t) => !t.para.editable), (t) => t.para.reason)).map(([k, v]) => [k, v.length])),
      edits: edits.length, withFonts: edits.filter((e) => e.expect.fonts).length,
      changedParts: await changedParts(bytes, result.bytes), sameBytesTwice: Buffer.from(result.bytes).equals(again.bytes), ms,
    }));
    if (!outDir) continue;
    writeFileSync(join(outDir, `${name}.docx`), result.bytes);
    writeFileSync(join(outDir, `${name}.expect.json`), JSON.stringify(edits.map((e) => e.expect)));
  }
}

await check('form', new Uint8Array(readFileSync(new URL('../src/engines/testdata/docx-form.docx', import.meta.url))));
const configUrl = new URL('../samples.local.json', import.meta.url);
if (existsSync(configUrl)) {
  const config = JSON.parse(readFileSync(configUrl, 'utf8'));
  for (const [i, name] of config.files.entries()) {
    if (name.toLowerCase().endsWith('.docx')) await check(`sample-${i}`, new Uint8Array(readFileSync(join(config.dir, name))));
  }
}
