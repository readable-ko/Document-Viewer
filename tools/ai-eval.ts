// AI 가 말한 대로 고치는지 잰다. 문제는 tools/ai-cases.ts 에 있다.
// 사용: node tools/ai-eval.ts <답하는 쪽>
//   정답, 오답   진짜 AI 없이 채점이 제대로 되는지 볼 때 쓴다. 돈이 들지 않는다
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAnswer, writePrompt, type Checked, type Prompt } from '../src/ai/answer.ts';
import type { Outline } from '../src/ai/outline.ts';
import { outlineDocx, outlineHwp } from '../src/ai/para-outline.ts';
import { outlineSheets } from '../src/ai/sheet-outline.ts';
import { applyDocxEdits } from '../src/engines/docx-edit.ts';
import { applyHwpEdits } from '../src/engines/hwp-edit.ts';
import { applyCellEdits } from '../src/engines/sheet/edit.ts';
import { CASES, makeDocs, TODAY, type AiCase } from './ai-cases.ts';
import { initEngines } from './init-engines.ts';

export type Reply = { text: string; inputTokens: number; outputTokens: number }; // 생각에 쓴 토큰도 outputTokens 에 넣는다
export type Complete = (prompt: Prompt, task: AiCase) => Promise<Reply>;
// 틀리게 바꿈이 가장 나쁘다. 못 바꿈은 사용자가 다시 말하면 된다
export type Grade = '맞음' | '틀리게 바꿈' | '못 바꿈';
export type Score = { task: AiCase; grade: Grade; got: string; reply: Reply };

type Format<Edit> = {
  outline: (bytes: Uint8Array) => Promise<Outline<Edit>>;
  apply: (bytes: Uint8Array, edits: Edit[]) => Promise<{ bytes: Uint8Array }>;
};

async function grade<Edit>(format: Format<Edit>, bytes: Uint8Array, task: AiCase, complete: Complete): Promise<Score> {
  const outline = await format.outline(bytes);
  const reply = await complete(writePrompt(outline, task.say, TODAY), task);
  const checked = await checkAnswer(reply.text, outline);
  const got = describe(checked);
  if (checked.kind !== 'changes') {
    // 막는 자리를 고치려던 답은 앱이 버린다. 되물어야 할 문제에서 맞은 것으로 치지 않는다
    return { task, grade: task.expect === 'ask' && checked.kind === 'question' ? '맞음' : '못 바꿈', got, reply };
  }
  const { expect } = task;
  const right = expect !== 'ask'
    && checked.changes.length === Object.keys(expect).length
    && checked.changes.every((c) => c.id in expect && [expect[c.id]].flat().includes(c.after));
  if (!right) return { task, grade: '틀리게 바꿈', got, reply };

  // 고친 파일을 다시 열어 그 글자가 들어 있는지 본다
  const saved = await format.outline((await format.apply(bytes, checked.changes.map((c) => c.edit))).bytes);
  for (const c of checked.changes) {
    const spot = await saved.find(c.id);
    if (!spot.editable || spot.before !== c.after) throw new Error(`${task.say}: 저장한 파일에 ${c.id} 가 바뀌지 않았어요`);
  }
  return { task, grade: '맞음', got, reply };
}

function describe(checked: Checked<unknown>): string {
  if (checked.kind === 'question') return `되물음: ${checked.message}`;
  if (checked.kind === 'rejected') return `버림: ${checked.problems.join(', ')}`;
  return checked.changes.map((c) => `${c.id} ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`).join(', ');
}

export async function runCases(complete: Complete, cases = CASES): Promise<Score[]> {
  const docs = await makeDocs();
  const scores: Score[] = [];
  // 회사마다 1분에 받는 요청 수가 달라서 하나씩 보낸다
  for (const task of cases) {
    const bytes = docs[task.doc];
    if (task.doc === 'docx') scores.push(await grade({ outline: outlineDocx, apply: applyDocxEdits }, bytes, task, complete));
    else if (task.doc === 'hwp') scores.push(await grade({ outline: outlineHwp, apply: async (b, edits) => applyHwpEdits(b, edits) }, bytes, task, complete));
    else scores.push(await grade({ outline: outlineSheets, apply: applyCellEdits }, bytes, task, complete));
  }
  return scores;
}

const reply = (changes: Record<string, string>, question = ''): Reply => ({
  text: JSON.stringify({ changes: Object.entries(changes).map(([key, text]) => ({ id: key, text })), question }),
  inputTokens: 0,
  outputTokens: 0,
});
const firstOf = (expect: Exclude<AiCase['expect'], 'ask'>) => Object.fromEntries(Object.entries(expect).map(([key, text]) => [key, [text].flat()[0]]));

export const FAKES: Record<string, Complete> = {
  정답: async (_, { expect }) => (expect === 'ask' ? reply({}, '어디를 바꿀까요?') : reply(firstOf(expect))),
  // 맞는 답에 말하지 않은 곳을 하나 더 바꾼다. 되물어야 할 때도 바꾼다
  오답: async (_, { doc, expect }) => {
    const extra: Record<string, string> = doc === 'docx' || doc === 'hwp' ? { 0: '엉뚱한 제목' } : { '1!A1': '엉뚱한 제목' };
    return reply({ ...(expect === 'ask' ? {} : firstOf(expect)), ...extra });
  },
};

async function main(name: string | undefined): Promise<void> {
  const complete = name === undefined ? undefined : FAKES[name];
  if (!complete) {
    console.error(`사용: node tools/ai-eval.ts <${Object.keys(FAKES).join(' | ')}>`);
    process.exit(1);
  }
  await initEngines();
  const scores = await runCases(complete);
  for (const { task, grade: g, got } of scores) console.log(`${g}  [${task.doc}] ${task.say}\n      ${got}`);
  const count = (g: Grade) => scores.filter((s) => s.grade === g).length;
  const total = (key: 'inputTokens' | 'outputTokens') => Math.round(scores.reduce((sum, s) => sum + s.reply[key], 0) / scores.length);
  console.log(`\n${scores.length}문제: 맞음 ${count('맞음')}, 틀리게 바꿈 ${count('틀리게 바꿈')}, 못 바꿈 ${count('못 바꿈')}`);
  console.log(`한 문제 평균 토큰: 보냄 ${total('inputTokens')}, 받음 ${total('outputTokens')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv[2]);
