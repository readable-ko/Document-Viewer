// 시험 파일은 tools/make-docx-fixture.mjs 가 만든 합성 문서다. 거래처 문서는 쓰지 않는다.
// 문단 번호는 그 스크립트의 주석과 같다. 워드에서 실제로 어떻게 보이는지는 tools/check-docx-word.ps1 로 본다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import JSZip from 'jszip';
import { detectFormat } from '../formats/detect.ts';
import { applyDocxEdits, readParagraph, type DocxEdit } from './docx-edit.ts';
import { paraMark, paraOfMark, scanParagraphs, tagParagraphs } from './docx-xml.ts';

const read = (name: string) => new Uint8Array(readFileSync(new URL(`./testdata/${name}.docx`, import.meta.url)));
const form = read('docx-form');
const locked = read('docx-locked');

const PARA = {
  title: 0, name: 1, emptyCell: 2, mixed: 3, split: 4, nestedText: 6, nestedEmpty: 7, afterNested: 8,
  note: 9, tabbed: 10, bare: 11, special: 12, trackedMark: 28, closing: 29,
} as const;

async function part(bytes: Uint8Array, path: string): Promise<string> {
  const file = (await JSZip.loadAsync(bytes)).file(path);
  assert.ok(file, `${path} 없음`);
  return file.async('string');
}
const documentXml = (bytes: Uint8Array) => part(bytes, 'word/document.xml');

// 시험 문서의 본문이나 설정만 바꾼 문서
async function variant(change: { body?: string; settings?: string; rootAttrs?: string }): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(form);
  if (change.body !== undefined) {
    const xml = await documentXml(form);
    const open = /<w:document [^>]*>/.exec(xml)?.[0] ?? '';
    zip.file('word/document.xml', `${open.replace(/>$/, `${change.rootAttrs ?? ''}>`)}<w:body>${change.body}</w:body></w:document>`);
  }
  if (change.settings !== undefined) {
    const xml = await part(form, 'word/settings.xml');
    zip.file('word/settings.xml', xml.replace(/(<w:settings [^>]*>)/, `$1${change.settings}`));
  }
  return zip.generateAsync({ type: 'uint8array' });
}

// 글자면 글자를, 막힌 문단이면 이유를 준다
async function look(bytes: Uint8Array, para: number): Promise<{ text: string } | { blocked: string }> {
  const target = await readParagraph(bytes, { para });
  assert.ok(target, `문단 ${para} 없음`);
  return target.para.editable ? { text: target.para.text } : { blocked: target.para.reason };
}

async function edit(bytes: Uint8Array, ...edits: [para: number, text: string][]): Promise<Uint8Array> {
  return (await applyDocxEdits(bytes, edits.map(([para, text]): DocxEdit => ({ at: { para }, text })))).bytes;
}

// 문단 안 글자마다의 서식(<w:rPr> 안의 XML). 엔진과 따로 정규식으로 읽는다
async function formats(bytes: Uint8Array, para: number): Promise<[char: string, rPr: string][]> {
  const xml = await documentXml(bytes);
  const { openEnd, closeStart } = scanParagraphs(xml)[para];
  return [...xml.slice(openEnd, closeStart).matchAll(/<w:r>(?:<w:rPr>(.*?)<\/w:rPr>)?(.*?)<\/w:r>/g)].flatMap(([, rPr = '', content]) =>
    [...content.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].flatMap(([, text]) => [...text].map((c): [string, string] => [c, rPr])));
}

const size = (halfPoints: number) => `<w:sz w:val="${halfPoints}"/><w:szCs w:val="${halfPoints}"/>`;

test('문단 번호마다 글자나 막는 이유를 준다', async () => {
  const expected: (string | null)[] = [
    '물품 신청서', '성 명', '', '1지망(지역)', '서울특별시 종로구', '비 고', '안쪽 칸', '', '', '□ 기타 사항(간략히 작성)',
    '품명\t수량\n단가', '', 'A&B <상사> "견적"', null, null, null, null, null, null, null,
    null, null, null, null, null, null, null, null, '', '위와 같이 신청합니다.',
  ];
  for (const [para, text] of expected.entries()) {
    assert.deepEqual(await look(form, para), text === null ? { blocked: 'object' } : { text }, `문단 ${para}`);
  }
  assert.equal(await readParagraph(form, { para: expected.length }), null);
});

test('막는 문단은 적용할 때도 거부한다', async () => {
  const blocked = {
    쪽나눔: 13, 글상자품은문단: 14, 글상자Choice: 15, 글상자Fallback: 16, 링크: 17, 필드: 18, 목차시작: 19, 목차가운데: 20, 목차끝: 21,
    변경추적: 22, 입력상자: 23, 문단안입력상자: 24, 그림: 25, 각주: 26, 수식: 27,
  };
  for (const [name, para] of Object.entries(blocked)) await assert.rejects(edit(form, [para, '바꿈']), name);
  await assert.rejects(edit(form, [999, '바꿈']));
});

test('서식이 섞인 문단은 가운데만 바꾸고, 새 글자는 처음 지운 글자의 서식을 따른다', async () => {
  const bold13 = `<w:b/>${size(26)}`;
  const plain11 = size(22);
  const after = await edit(form, [PARA.mixed, '1지망(서울특별시)']);
  assert.deepEqual(await formats(after, PARA.mixed), [
    ...[...'1지망'].map((c) => [c, bold13]), ...[...'(서울특별시)'].map((c) => [c, plain11]),
  ]);
  // 두 서식에 걸쳐 바꾸면 앞쪽 서식이 된다
  assert.deepEqual(await formats(await edit(form, [PARA.mixed, '1지역)']), PARA.mixed), [
    ['1', bold13], ['지', bold13], ['역', plain11], [')', plain11],
  ]);
});

test('지운 글자 없이 넣으면 바로 앞 글자의 서식을, 맨 앞이면 첫 글자의 서식을 따른다', async () => {
  const bold13 = `<w:b/>${size(26)}`;
  assert.deepEqual((await formats(await edit(form, [PARA.mixed, '1지망제(지역)']), PARA.mixed))[3], ['제', bold13]);
  assert.deepEqual((await formats(await edit(form, [PARA.mixed, '제1지망(지역)']), PARA.mixed))[0], ['제', bold13]);
  assert.deepEqual((await formats(await edit(form, [PARA.mixed, '1지망(지역)끝']), PARA.mixed)).at(-1), ['끝', size(22)]);
});

test('여러 run 으로 쪼개진 글도 한 문단으로 고치고, 사이에 낀 책갈피와 맞춤법 표시는 남는다', async () => {
  const after = await edit(form, [PARA.split, '서울시 중구']);
  assert.deepEqual(await look(after, PARA.split), { text: '서울시 중구' });
  const xml = await documentXml(after);
  const { start, end } = scanParagraphs(xml)[PARA.split];
  for (const tag of ['<w:proofErr w:type="spellStart"/>', '<w:bookmarkStart w:id="2" w:name="구"/>', '<w:bookmarkEnd w:id="2"/>', '<w:lastRenderedPageBreak/>']) {
    assert.ok(xml.slice(start, end).includes(tag), tag);
  }
});

test('빈 문단에 넣은 글자는 문단 표시 서식을 받고, 변경 추적 표시는 따라오지 않는다', async () => {
  const after = await edit(
    form, [PARA.emptyCell, '홍길동'], [PARA.bare, '새 글'], [PARA.nestedEmpty, '안쪽'], [PARA.afterNested, '아래'], [PARA.trackedMark, '추적'],
  );
  assert.deepEqual(await formats(after, PARA.emptyCell), [...'홍길동'].map((c) => [c, `<w:b/>${size(24)}`]));
  assert.deepEqual(await formats(after, PARA.trackedMark), [...'추적'].map((c) => [c, '<w:b/><w:color w:val="1F4E79"/>']));
  assert.deepEqual(await look(after, PARA.bare), { text: '새 글' });
  assert.deepEqual(await look(after, PARA.nestedEmpty), { text: '안쪽' });
  assert.deepEqual(await look(after, PARA.afterNested), { text: '아래' });
  // 문단 표시에 붙은 변경 추적 자체는 원본대로 남는다
  assert.equal((await documentXml(after)).split('<w:ins w:id="22"').length, 2);
});

test('글자를 모두 지운 문단은 빈 문단으로 남고 다시 채울 수 있다', async () => {
  const cleared = await edit(form, [PARA.name, '']);
  assert.deepEqual(await look(cleared, PARA.name), { text: '' });
  assert.deepEqual(await look(await edit(cleared, [PARA.name, '이름']), PARA.name), { text: '이름' });
});

test('탭과 줄 나눔은 \\t, \\n 으로 오가고 문단 수는 그대로다', async () => {
  const after = await edit(form, [PARA.tabbed, '품명\t수량\t비고\n단가\n합계'], [PARA.note, '첫 줄\r\n둘째 줄']);
  const xml = await documentXml(after);
  assert.deepEqual(await look(after, PARA.tabbed), { text: '품명\t수량\t비고\n단가\n합계' });
  assert.deepEqual(await look(after, PARA.note), { text: '첫 줄\n둘째 줄' });
  const { openEnd, closeStart } = scanParagraphs(xml)[PARA.tabbed];
  const content = xml.slice(openEnd, closeStart).replace(/<w:pPr>.*?<\/w:pPr>/, '');
  assert.equal(content.match(/<w:tab\/>/g)?.length, 2);
  assert.equal(content.match(/<w:br\/>/g)?.length, 2);
  assert.deepEqual(await look(await edit(form, [PARA.tabbed, '품명수량단가']), PARA.tabbed), { text: '품명수량단가' });
});

test('줄 나눔 옆에 글자를 넣어도 그 줄 나눔의 속성은 남는다', async () => {
  const br = '<w:br w:type="textWrapping" w:clear="all"/>';
  const doc = await variant({ body: `<w:p><w:r>${br}<w:t>가</w:t></w:r></w:p><w:p><w:r><w:t>나</w:t>${br}</w:r></w:p>` });
  const after = await edit(doc, [0, '앞\n가'], [1, '나\n뒤']);
  assert.deepEqual([await look(after, 0), await look(after, 1)], [{ text: '앞\n가' }, { text: '나\n뒤' }]);
  assert.equal((await documentXml(after)).split(br).length, 3);
});

test('XML 에 특별한 글자는 바꿔 쓰고, 넣을 수 없는 제어 문자는 버린다', async () => {
  const after = await edit(form, [PARA.special, 'A&B <상사> "계약" \u0001\u{1F600}]]>'], [PARA.note, '  앞뒤 공백  ']);
  assert.deepEqual(await look(after, PARA.special), { text: 'A&B <상사> "계약" \u{1F600}]]>' });
  assert.deepEqual(await look(after, PARA.note), { text: '  앞뒤 공백  ' });
});

test('고친 문단 밖의 XML 과 다른 zip 항목은 그대로다', async () => {
  const [before, after] = [await documentXml(form), await documentXml(await edit(form, [PARA.note, '□ 없음']))];
  const [from, to] = [scanParagraphs(before)[PARA.note], scanParagraphs(after)[PARA.note]];
  assert.equal(after.slice(0, to.start), before.slice(0, from.start));
  assert.equal(after.slice(to.end), before.slice(from.end));

  const [a, b] = [await JSZip.loadAsync(form), await JSZip.loadAsync(await edit(form, [PARA.note, '□ 없음'], [PARA.bare, '글']))];
  assert.deepEqual(Object.keys(b.files), Object.keys(a.files));
  // 고친 항목도 날짜는 원본대로 둔다. 지금 시각을 적으면 같은 edits 에서 다른 바이트가 나온다
  assert.deepEqual(b.files['word/document.xml'].date, a.files['word/document.xml'].date);
  for (const path of Object.keys(a.files).filter((p) => p !== 'word/document.xml')) {
    assert.deepEqual(await b.files[path].async('uint8array'), await a.files[path].async('uint8array'), path);
  }
});

test('같은 문단은 마지막 글자만 남고, 같은 edits 를 두 번 적용하면 같은 바이트다', async () => {
  const edits: DocxEdit[] = [
    { at: { para: PARA.note }, text: '첫째' }, { at: { para: PARA.closing }, text: '끝' }, { at: { para: PARA.note }, text: '둘째' },
  ];
  const [a, b] = [await applyDocxEdits(form, edits), await applyDocxEdits(form, edits)];
  assert.deepEqual(a.bytes, b.bytes);
  assert.deepEqual(a.changed, [{ para: PARA.note }, { para: PARA.closing }]);
  assert.deepEqual(await look(a.bytes, PARA.note), { text: '둘째' });
  assert.deepEqual(await look(a.bytes, PARA.closing), { text: '끝' });
  assert.deepEqual(await applyDocxEdits(form, []), { bytes: form, changed: [] });
});

test('잠긴 문서는 읽을 때도 적용할 때도 막는다', async () => {
  assert.deepEqual(await look(locked, PARA.note), { blocked: 'read-only' });
  await assert.rejects(edit(locked, [PARA.note, '바꿈']));
  const settings: [xml: string, isLocked: boolean][] = [
    ['<w:documentProtection w:edit="forms" w:enforcement="true"/>', true],
    ['<w:documentProtection w:edit="readOnly" w:enforcement="on" w:hash="AA=="/>', true],
    ['<w:documentProtection w:edit="readOnly" w:enforcement="0"/>', false],
    ['<w:documentProtection w:edit="readOnly"/>', false],
    ['<w:writeProtection w:cryptAlgorithmSid="4" w:hash="AA==" w:salt="AA=="/>', true],
    ['<w:writeProtection w:algorithmName="SHA-512" w:hashValue="AA==" w:saltValue="AA=="/>', true],
    ['<w:writeProtection w:recommended="1"/>', false],
  ];
  for (const [xml, isLocked] of settings) {
    const doc = await variant({ settings: xml });
    assert.deepEqual(await look(doc, PARA.title), isLocked ? { blocked: 'read-only' } : { text: '물품 신청서' }, xml);
    if (isLocked) await assert.rejects(edit(doc, [PARA.title, '바꿈']), xml);
  }
});

test('본문 파일 이름이 document.xml 이 아니어도 관계 파일을 따라 찾는다', async () => {
  const zip = await JSZip.loadAsync(form);
  for (const [from, to] of [['word/document.xml', 'word/document2.xml'], ['word/_rels/document.xml.rels', 'word/_rels/document2.xml.rels']]) {
    zip.file(to, await part(form, from));
    zip.remove(from);
  }
  for (const path of ['_rels/.rels', '[Content_Types].xml']) zip.file(path, (await part(form, path)).replace('word/document.xml', 'word/document2.xml'));
  const renamed = await zip.generateAsync({ type: 'uint8array' });
  assert.equal(detectFormat(renamed), 'docx');
  const after = await edit(renamed, [PARA.note, '바꿈']);
  assert.match(await part(after, 'word/document2.xml'), /바꿈/);
  assert.deepEqual(await look(after, PARA.note), { text: '바꿈' });
});

test('공백은 워드가 보여 주는 대로 읽고, 고쳐도 없던 공백이 생기지 않는다', async () => {
  const body = '<w:p><w:r><w:t>\n  가  나\t</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t xml:space="preserve"> 가\n나 </w:t></w:r></w:p>';
  const doc = await variant({ body });
  assert.deepEqual(await look(doc, 0), { text: '가  나' });
  assert.deepEqual(await look(doc, 1), { text: ' 가 나 ' });
  const after = await edit(doc, [0, '가  나다']);
  assert.deepEqual(await formats(after, 0), [...'가  나다'].map((c) => [c, '']));
  // 위 요소가 정한 xml:space 도 물려받는다
  assert.deepEqual(await look(await variant({ body, rootAttrs: ' xml:space="preserve"' }), 0), { text: '   가  나\t' });
});

test('주석, 속성 안의 >, 빈 태그, = 둘레 공백에 속지 않는다', async () => {
  const body = '<!-- <w:p> --><w:p w:rsidR="a>b"/><?pi <w:p> ?>'
    + '<w:p\n w:rsidR=\'"/>\' ><w:r><w:t>둘</w:t></w:r></w:p >'
    + '<w:p><w:r><w:t>셋</w:t><w:br w:type = "page"/></w:r></w:p>'
    + '<w:p><w:r><w:t>넷<!-- 주석 --></w:t></w:r></w:p>'
    + '<w:p><w:r><w:t><![CDATA[<w:p>]]></w:t></w:r></w:p>'
    + '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="1"/></w:tabs></w:pPr></w:p>';
  const doc = await variant({ body });
  const seen = await Promise.all([0, 1, 2, 3, 4, 5].map((para) => look(doc, para)));
  assert.deepEqual(seen, [
    { text: '' }, { text: '둘' }, { blocked: 'object' }, { blocked: 'object' }, { blocked: 'object' }, { text: '' },
  ]);
  assert.equal(await readParagraph(doc, { para: 6 }), null);
  const after = await edit(doc, [0, '하나'], [5, '여섯']);
  assert.match(await documentXml(after), /<w:p w:rsidR="a>b"><w:r><w:t xml:space="preserve">하나<\/w:t><\/w:r><\/w:p>/);
});

test('짝이 맞지 않는 XML 은 고치지 않고 오류를 낸다', async () => {
  await assert.rejects(readParagraph(await variant({ body: '<w:p><w:r></w:p>' }), { para: 0 }));
  await assert.rejects(edit(await variant({ body: '<w:p><w:r><w:t>글</w:t></w:r></w:p><w:p' }), [0, '바꿈']));
});

test('화면용 사본은 문단마다 맨 앞에 번호 책갈피가 있고 나머지는 같다', async () => {
  const xml = await documentXml(form);
  const tagged = tagParagraphs(xml);
  const marks = [...tagged.matchAll(/<w:p(?:\s[^>]*)?><w:bookmarkStart w:id="0" w:name="(dv-p-\d+)"\/>/g)].map((m) => paraOfMark(m[1]));
  assert.deepEqual(marks, scanParagraphs(xml).map((_, i) => i));
  assert.equal(tagged.replace(/<w:bookmarkStart w:id="0" w:name="dv-p-\d+"\/>/g, '').replaceAll('<w:p></w:p>', '<w:p/>'), xml.replaceAll('<w:p></w:p>', '<w:p/>'));
});

test('화면 클래스에서 문단 번호를 읽는다', () => {
  assert.equal(paraOfMark(`first-row ${paraMark(12)} docx_a`), 12);
  assert.equal(paraOfMark('docx_dv-p-3'), null);
  assert.equal(paraOfMark(''), null);
});
