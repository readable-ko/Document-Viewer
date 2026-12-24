// .xls 를 앱의 변환기로 xlsx 로 바꾸고, 설치된 Excel 이 두 파일을 똑같이 읽는지 본다.
//   node tools/check-xls.ts                 samples.local.json 의 .xls. 거래처 문서라서 다른 곳의 수만 적는다
//   node tools/check-xls.ts --show 가짜.xls   다른 곳을 하나씩 적는다. 가짜 문서에만 쓴다
// --pdf 를 주면 원본과 사본을 PDF 로도 내보내고 폴더를 남긴다. 눈으로 비교한 뒤 지운다
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { asXlsx } from '../src/engines/sheet/xls-to-xlsx.ts';

type Node = { name: string; attrs: Record<string, string>; children: Node[]; text: string };

function parseXml(xml: string): Node {
  const root: Node = { name: '', attrs: {}, children: [], text: '' };
  const stack = [root];
  for (const m of xml.matchAll(/<(\/?)([\w:-]+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>|<[?!][^>]*>|([^<]+)/g)) {
    const [, close, name, attrs, single, text] = m;
    const top = stack[stack.length - 1];
    if (text !== undefined) top.text += text;
    else if (close) stack.pop();
    else if (name) {
      const node: Node = { name: name.replace(/^\w+:/, ''), attrs: {}, children: [], text: '' };
      for (const a of attrs.matchAll(/([\w:-]+)="([^"]*)"/g)) node.attrs[a[1].replace(/^\w+:/, '')] = a[2];
      top.children.push(node);
      if (!single) stack.push(node);
    }
  }
  return root;
}
const all = (node: Node, name: string): Node[] => node.children.flatMap((c) => (c.name === name ? [c] : all(c, name)));
const child = (node: Node | undefined, name: string) => node?.children.find((c) => c.name === name);
const flat = (node: Node): string => node.text.trim() + node.children.map((c) => `${c.name}${JSON.stringify(c.attrs)}${flat(c)}`).sort().join(';');

const width = (v: string | undefined) => (v ? String(Math.round(Number(v))) : undefined);

// "무엇|어디" -> 값. 두 파일의 이 표를 견준다. 칸이 없으면 줄, 열, 표준 서식을 차례로 따르므로 그 서식도 돌려준다
type Facts = { map: Map<string, string>; fallback: (key: string) => string | undefined };
function facts(xml: string): Facts {
  const root = parseXml(xml);
  const styles = new Map(all(root, 'Style').map((s) => [s.attrs.ID, s]));
  const styleOf = (id = 'Default'): Record<string, string> => {
    const style = styles.get(id);
    if (!style) return {};
    const own: Record<string, string> = style.attrs.Parent ? styleOf(style.attrs.Parent) : id === 'Default' ? {} : styleOf();
    for (const part of style.children) {
      if (part.name === 'Borders') own.테두리 = flat(part);
      else for (const [k, v] of Object.entries(part.attrs)) own[`${part.name} ${k}`] = v;
    }
    return own;
  };
  const out = new Map<string, string>();
  const cells = new Set<string>();
  const put = (where: string, what: string, value: string | undefined) => value !== undefined && value !== '' && out.set(`${what}|${where}`, value);
  for (const n of all(root, 'NamedRange')) if (!n.attrs.Name.includes('FilterDatabase')) put(n.attrs.Name, '이름', n.attrs.RefersTo);
  for (const sheet of all(root, 'Worksheet')) {
    const name = sheet.attrs.Name;
    const table = child(sheet, 'Table');
    put(name, '기본 열 폭', width(table?.attrs.DefaultColumnWidth));
    put(name, '기본 줄 높이', table?.attrs.DefaultRowHeight);
    let c = 0;
    for (const col of table?.children.filter((x) => x.name === 'Column') ?? []) {
      c = Number(col.attrs.Index ?? c + 1);
      for (const end = c + Number(col.attrs.Span ?? 0); c <= end; c++) {
        put(`${name} 열${c}`, '열 폭', width(col.attrs.Width));
        put(`${name} 열${c}`, '숨김', col.attrs.Hidden);
        for (const [k, v] of Object.entries(styleOf(col.attrs.StyleID))) put(`${name} 열${c}`, k, v);
      }
      c--;
    }
    let r = 0;
    for (const row of table?.children.filter((x) => x.name === 'Row') ?? []) {
      r = Number(row.attrs.Index ?? r + 1);
      for (const end = r + Number(row.attrs.Span ?? 0); r <= end; r++) {
        put(`${name} 줄${r}`, '줄 높이', row.attrs.Height);
        put(`${name} 줄${r}`, '숨김', row.attrs.Hidden);
        for (const [k, v] of Object.entries(styleOf(row.attrs.StyleID))) put(`${name} 줄${r}`, k, v);
        let k = 0;
        for (const cell of row.children.filter((x) => x.name === 'Cell')) {
          k = Number(cell.attrs.Index ?? k + 1);
          const at = `${name} R${r}C${k}`;
          cells.add(at);
          put(at, '수식', cell.attrs.Formula ?? cell.attrs.ArrayRange);
          put(at, '병합', cell.attrs.MergeAcross || cell.attrs.MergeDown ? `${cell.attrs.MergeAcross ?? 0},${cell.attrs.MergeDown ?? 0}` : undefined);
          const data = child(cell, 'Data');
          put(at, '값', data && `${data.attrs.Type} ${data.text}${data.children.map(flat).join('')}`);
          for (const [prop, v] of Object.entries(styleOf(cell.attrs.StyleID))) put(at, prop, v);
          k += Number(cell.attrs.MergeAcross ?? 0);
        }
      }
      r--;
    }
    const options = child(sheet, 'WorksheetOptions');
    for (const o of options?.children ?? []) {
      if (o.name === 'PageSetup' || o.name === 'Print') for (const part of o.children) put(name, `인쇄 ${part.name}`, flat(part) + JSON.stringify(part.attrs));
      else if (!['Panes', 'Selected', 'Unsynced', 'TopRowVisible', 'LeftColumnVisible'].includes(o.name)) put(name, `화면 ${o.name}`, o.text || '있음');
    }
    const breaks = child(sheet, 'PageBreaks');
    if (breaks) put(name, '쪽 나눔', flat(breaks));
  }
  const normal = styleOf();
  const widths = new Map(all(root, 'Worksheet').map((s) => [s.attrs.Name, width(child(s, 'Table')?.attrs.DefaultColumnWidth ?? '54')]));
  const heights = new Map(all(root, 'Worksheet').map((s) => [s.attrs.Name, child(s, 'Table')?.attrs.DefaultRowHeight]));
  const fallback = (key: string) => {
    const [what, where] = key.split('|');
    const [, sheet, r, c] = /^(.*) R(\d+)C(\d+)$/.exec(where) ?? [];
    if (['수식', '값', '병합', '숨김'].includes(what)) return undefined;
    if (what === '열 폭') return widths.get(where.replace(/ 열\d+$/, ''));
    if (what === '줄 높이') return heights.get(where.replace(/ 줄\d+$/, ''));
    if (!sheet) return / [줄열]\d+$/.test(where) ? normal[what] : undefined;
    if (cells.has(where)) return undefined;
    return out.get(`${what}|${sheet} 줄${r}`) ?? out.get(`${what}|${sheet} 열${c}`) ?? normal[what];
  };
  return { map: out, fallback };
}

const args = process.argv.slice(2);
const show = args.includes('--show');
const pdf = args.includes('--pdf');
let files = args.filter((a) => !a.startsWith('--'));
if (files.length === 0) {
  const config = JSON.parse(readFileSync(new URL('../samples.local.json', import.meta.url), 'utf8')) as { dir: string; files: string[] };
  files = config.files.filter((f) => /\.xls$/i.test(f)).map((f) => join(config.dir, f));
}

const work = mkdtempSync(join(tmpdir(), 'check-xls-'));
try {
  const jobs: string[] = [];
  for (const [i, file] of files.entries()) {
    const { bytes, lost } = await asXlsx(new Uint8Array(readFileSync(file)));
    writeFileSync(join(work, `${i}.xlsx`), bytes);
    console.log(`문서 ${i + 1}: 옮기지 못한 것`, lost.length ? lost.join(', ') : '없음');
    jobs.push(`${resolve(file)}|${join(work, `${i}-원본.xml`)}`, `${join(work, `${i}.xlsx`)}|${join(work, `${i}-사본.xml`)}`);
  }
  writeFileSync(join(work, 'list.txt'), `\ufeff${jobs.join('\r\n')}`);
  const script = resolve(import.meta.dirname, 'dump-excel.ps1');
  const said = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-List', join(work, 'list.txt'), ...(pdf ? ['-Pdf'] : [])], { encoding: 'utf8' });
  console.log('Excel 로 열기(원본, 사본 순서):', said.trim().split(/\r?\n/).join(' / '));
  for (const i of files.keys()) {
    const [before, after] = ['원본', '사본'].map((k) => facts(readFileSync(join(work, `${i}-${k}.xml`), 'utf8')));
    const differ = new Map<string, string[]>();
    for (const key of new Set([...before.map.keys(), ...after.map.keys()])) {
      const [was, now] = [before, after].map((f) => f.map.get(key) ?? f.fallback(key));
      if (was === now) continue;
      const [what, where] = key.split('|');
      differ.set(what, [...(differ.get(what) ?? []), `${where}: ${was ?? '없음'} -> ${now ?? '없음'}`]);
    }
    console.log(`문서 ${i + 1}: 견준 것 ${before.map.size}, 다른 것 ${[...differ.values()].reduce((n, d) => n + d.length, 0)}`);
    for (const [what, where] of differ) {
      console.log(`  ${what} ${where.length}`);
      if (show) for (const line of where.slice(0, 6)) console.log(`    ${line.slice(0, 260)}`);
    }
  }
} finally {
  if (pdf) console.log('PDF:', work);
  else rmSync(work, { recursive: true });
}
