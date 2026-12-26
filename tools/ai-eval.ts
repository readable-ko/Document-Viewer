// AI 가 말한 대로 고치는지 잰다. 문제는 tools/ai-cases.ts 에 있다.
// 사용: node tools/ai-eval.ts <답하는 쪽> [생각하는 정도] [번 수]
//   haiku, luna, solar   진짜 AI. 키는 tools/ai-keys.ts 로 넣는다. 한 번에 몇십 원 안쪽이 든다
//   ai-eval.ts luna low 3 노무비   말에 그 글자가 든 문제나 그 이름의 문서만 푼다
//   정답, 오답           진짜 AI 없이 채점이 제대로 되는지 볼 때 쓴다. 돈이 들지 않는다
// 결과는 .screen/ai/ 에도 남긴다.
import { mkdirSync, writeFileSync } from 'node:fs';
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
import { AI_NAMES, isAiName, readKey } from './ai-keys.ts';
import { connect, EFFORTS, MODELS } from './ai-providers.ts';
import { initEngines } from './init-engines.ts';

export type Reply = { text: string; inputTokens: number; outputTokens: number }; // 생각에 쓴 토큰도 outputTokens 에 넣는다
export type Complete = (prompt: Prompt, task: AiCase) => Promise<Reply>;
// 틀리게 바꿈이 가장 나쁘다. 못 바꿈은 사용자가 다시 말하면 된다
export type Grade = '맞음' | '틀리게 바꿈' | '못 바꿈';
export type Score = { task: AiCase; grade: Grade; got: string; reply: Reply; seconds: number; warned: boolean }; // warned 는 앱이 빠졌을 수 있는 칸을 알려 줄 답인지

type Format<Edit> = {
  outline: (bytes: Uint8Array) => Promise<Outline<Edit>>;
  apply: (bytes: Uint8Array, edits: Edit[]) => Promise<{ bytes: Uint8Array }>;
};

async function grade<Edit>(format: Format<Edit>, bytes: Uint8Array, task: AiCase, complete: Complete): Promise<Score> {
  const outline = await format.outline(bytes);
  const start = performance.now();
  const reply = await complete(writePrompt(outline, task.say, TODAY), task);
  const seconds = (performance.now() - start) / 1000;
  const checked = await checkAnswer(reply.text, outline);
  // 읽지 못한 답은 무엇이 왔는지 봐야 까닭을 안다
  const got = describe(checked) + (checked.kind === 'rejected' ? ` | 답: ${reply.text.slice(0, 200)}` : '');
  const warned = checked.kind === 'changes' && checked.leftOut.length + checked.sameName.length > 0;
  if (checked.kind !== 'changes') {
    // 막는 자리를 고치려던 답은 앱이 버린다. 되물어야 할 문제에서 맞은 것으로 치지 않는다
    return { task, grade: task.expect === 'ask' && checked.kind === 'question' ? '맞음' : '못 바꿈', got, reply, seconds, warned };
  }
  const { expect } = task;
  const right = expect !== 'ask'
    && checked.changes.length === Object.keys(expect).length
    && checked.changes.every((c) => c.id in expect && [expect[c.id]].flat().includes(c.after));
  if (!right) return { task, grade: '틀리게 바꿈', got, reply, seconds, warned };

  // 고친 파일을 다시 열어 그 글자가 들어 있는지 본다
  const saved = await format.outline((await format.apply(bytes, checked.changes.map((c) => c.edit))).bytes);
  for (const c of checked.changes) {
    const spot = await saved.find(c.id);
    if (!spot.editable || spot.before !== c.after) throw new Error(`${task.say}: 저장한 파일에 ${c.id} 가 바뀌지 않았어요`);
  }
  return { task, grade: '맞음', got, reply, seconds, warned };
}

function describe(checked: Checked<unknown>): string {
  if (checked.kind === 'question') return `되물음: ${checked.message}`;
  if (checked.kind === 'rejected') return `버림: ${checked.problems.map((p) => `${p.id}: ${p.reason}`).join(', ')}`;
  const changes = checked.changes.map((c) => `${c.id} ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`).join(', ');
  const list = (title: string, spots: { id: string }[]) => (spots.length > 0 ? ` | ${title}: ${spots.map((x) => x.id).join(', ')}` : '');
  return changes + list('앱이 찾은 빠진 칸', checked.leftOut) + list('앱이 알린 이름만 같은 칸', checked.sameName);
}

const AT_ONCE = 4;

export async function runCases(complete: Complete, cases = CASES): Promise<Score[]> {
  const docs = await makeDocs();
  const solve = (task: AiCase): Promise<Score> => {
    const bytes = docs[task.doc];
    if (task.doc === 'docx') return grade({ outline: outlineDocx, apply: applyDocxEdits }, bytes, task, complete);
    if (task.doc === 'hwp') return grade({ outline: outlineHwp, apply: async (b, edits) => applyHwpEdits(b, edits) }, bytes, task, complete);
    return grade({ outline: outlineSheets, apply: applyCellEdits }, bytes, task, complete);
  };
  const scores: Score[] = [];
  // 회사마다 1분에 받는 요청 수가 있어서 조금씩만 함께 보낸다
  for (let i = 0; i < cases.length; i += AT_ONCE) scores.push(...(await Promise.all(cases.slice(i, i + AT_ONCE).map(solve))));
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
    const extra: Record<string, string> = { [{ quote: '1!A1', trap: '1!A1', works: 'A1', labor: '2!A1', vat: 'A1', rates: 'A1', docx: '0', hwp: '0' }[doc]]: '엉뚱한 제목' };
    return reply({ ...(expect === 'ask' ? {} : firstOf(expect)), ...extra });
  },
};

const usage = `사용: node tools/ai-eval.ts <${[...AI_NAMES, ...Object.keys(FAKES)].join(' | ')}> [${EFFORTS.join(' | ')}] [번 수] [고를 문제]`;

async function main(name = '', effortArg = 'low', timesArg = '1', only = ''): Promise<void> {
  const effort = EFFORTS.find((e) => e === effortArg);
  const times = Number(timesArg);
  if (!effort || !Number.isInteger(times) || times < 1 || times > 10) throw new Error(usage);

  let complete = FAKES[name];
  if (isAiName(name)) {
    const key = readKey(name);
    if (!key) throw new Error(`${name} 키가 없어요. 터미널에서 node tools/ai-keys.ts ${name} 로 넣어 주세요`);
    complete = connect(name, key, effort);
  }
  if (!complete) throw new Error(usage);

  const cases = CASES.filter((c) => c.doc === only || c.say.includes(only));
  if (cases.length === 0) throw new Error(`"${only}" 에 맞는 문제가 없어요`);

  await initEngines();
  const scores: Score[] = [];
  for (let i = 0; i < times; i++) scores.push(...(await runCases(complete, cases)));
  for (const { task, grade: g, got } of scores) console.log(`${g}  [${task.doc}] ${task.say}\n      ${got}`);

  const count = (g: Grade) => scores.filter((s) => s.grade === g).length;
  const sum = (key: 'inputTokens' | 'outputTokens') => scores.reduce((total, s) => total + s.reply[key], 0);
  const waits = scores.map((s) => s.seconds).sort((a, b) => a - b);
  const right = count('맞음');
  console.log(`\n${name} ${effort}, ${scores.length}문제: 맞음 ${right}, 틀리게 바꿈 ${count('틀리게 바꿈')}(앱이 빠진 칸을 찾은 것 ${scores.filter((s) => s.grade === '틀리게 바꿈' && s.warned).length}), 못 바꿈 ${count('못 바꿈')}`);
  console.log(`한 문제 평균 토큰: 보냄 ${Math.round(sum('inputTokens') / scores.length)}, 받음 ${Math.round(sum('outputTokens') / scores.length)}`);
  console.log(`기다린 시간: 가운데 ${waits[waits.length >> 1].toFixed(1)}초, 가장 긴 것 ${waits[waits.length - 1].toFixed(1)}초`);
  if (isAiName(name)) {
    // 되풀이해 보낸 글의 할인은 빼고 센다. 실제로는 이보다 조금 싸다
    const { price } = MODELS[name];
    const cost = (sum('inputTokens') * price.input + sum('outputTokens') * price.output) / 1e6;
    console.log(`든 값: $${cost.toFixed(4)}, 맞은 문제 1,000개에 $${right ? ((cost / right) * 1000).toFixed(2) : '-'}`);
    mkdirSync('.screen/ai', { recursive: true });
    writeFileSync(`.screen/ai/${name}-${effort}${only && `-${only}`}.json`, JSON.stringify({ name, model: MODELS[name].model, effort, cost, scores }, null, 2));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(...process.argv.slice(2)).catch((e: unknown) => {
    // 오류 글에 키가 섞여 나오지 않게 가린다
    let message = e instanceof Error ? e.message : String(e);
    for (const key of AI_NAMES.flatMap((n) => readKey(n) ?? [])) message = message.replaceAll(key, '(키)');
    console.error(message);
    process.exitCode = 1;
  });
}
