// 실제 샘플 xlsx 로 칸 고치기를 확인한다. samples.local.json 의 xlsx 마다
// 수식이 참조하는 숫자 칸 하나를 골라 값을 바꾸고, 바뀐 파트와 다시 계산된 칸 수, 다시 읽기 성공 여부만 출력한다.
// 거래처 문서라서 셀 값, 글자, 파일 이름은 출력하지 않는다. 샘플은 번호로만 말한다.
// 사용: node tools/check-xlsx-edit.mjs [--out <폴더>]   (--out 을 주면 고친 파일을 sample-<번호>.xlsx 로 쓴다)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { initSync } from '@ironcalc/wasm';
import { applyCellEdits } from '../src/engines/sheet/edit.ts';

initSync({ module: readFileSync(new URL('../node_modules/@ironcalc/wasm/wasm_bg.wasm', import.meta.url)) });

const outIndex = process.argv.indexOf('--out');
const outDir = outIndex > 0 ? process.argv[outIndex + 1] : undefined;
if (outDir) mkdirSync(outDir, { recursive: true });

const config = JSON.parse(readFileSync(new URL('../samples.local.json', import.meta.url), 'utf8'));

// 같은 시트의 수식이 참조하는 숫자 칸(수식 아님) 하나
function pickInput(wb) {
  for (const ws of wb.worksheets) {
    let found;
    ws.eachRow((row) => row.eachCell((cell) => {
      if (found || cell.type !== ExcelJS.ValueType.Formula || !cell.formula) return;
      for (const m of cell.formula.matchAll(/(^|[^!A-Za-z0-9_$.'])\$?([A-Z]{1,3})\$?(\d+)(?![\d(!])/g)) {
        const target = ws.findCell(`${m[2]}${m[3]}`);
        if (target && target.type === ExcelJS.ValueType.Number) {
          found = { sheet: ws.name, cell: target.address, value: target.value };
          return;
        }
      }
    }));
    if (found) return found;
  }
  return undefined;
}

async function unzip(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const out = new Map();
  for (const [path, file] of Object.entries(zip.files)) if (!file.dir) out.set(path, await file.async('uint8array'));
  return out;
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

for (const [i, name] of config.files.entries()) {
  if (!name.toLowerCase().endsWith('.xlsx')) continue;
  try {
    const original = new Uint8Array(readFileSync(join(config.dir, name)));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(original.slice().buffer);
    const input = pickInput(wb);
    if (!input) {
      console.log(JSON.stringify({ sample: i, skipped: '수식이 참조하는 숫자 칸 없음' }));
      continue;
    }
    const started = performance.now();
    const result = await applyCellEdits(original, [
      { at: { sheet: input.sheet, cell: input.cell }, input: { kind: 'number', value: input.value * 2 + 1 } },
    ]);
    const ms = Math.round(performance.now() - started);
    // 같은 값을 다시 넣으면 다시 계산된 칸이 0 이어야 한다. 아니면 계산기가 엑셀 저장값과 다르게 계산한 칸이다
    const noop = await applyCellEdits(original, [
      { at: { sheet: input.sheet, cell: input.cell }, input: { kind: 'number', value: input.value } },
    ]);
    const before = await unzip(original);
    const after = await unzip(result.bytes);
    const changedParts = [...before.keys()].filter((p) => !after.has(p) || !same(before.get(p), after.get(p)));

    let exceljsOk = false;
    let editedValueOk = false;
    try {
      const back = new ExcelJS.Workbook();
      await back.xlsx.load(result.bytes.slice().buffer);
      exceljsOk = true;
      editedValueOk = back.getWorksheet(input.sheet).getCell(input.cell).value === input.value * 2 + 1;
    } catch {
      exceljsOk = false;
    }
    let sheetjsOk = false;
    try {
      const back = XLSX.read(result.bytes);
      sheetjsOk = back.SheetNames.length === wb.worksheets.length;
    } catch {
      sheetjsOk = false;
    }
    if (outDir) writeFileSync(join(outDir, `sample-${i}.xlsx`), result.bytes);
    console.log(JSON.stringify({
      sample: i,
      parts: before.size,
      // 폴더 항목까지 포함한 zip 항목 목록이 같은지
      sameEntries: Object.keys((await JSZip.loadAsync(result.bytes)).files).join() === Object.keys((await JSZip.loadAsync(original)).files).join(),
      changedParts,
      changed: result.changed.length,
      recalculated: result.recalculated.length,
      kept: result.kept.length,
      stale: result.stale.length,
      noopRecalculated: noop.recalculated.length,
      exceljsOk,
      editedValueOk,
      sheetjsOk,
      ms,
    }));
  } catch (e) {
    // 오류 문구나 경로에 파일 이름이 들어갈 수 있어서 오류 종류만 적는다
    console.log(JSON.stringify({ sample: i, error: e?.constructor?.name ?? 'unknown' }));
  }
}
