// AI 회사의 키를 저장소 바깥(사용자 폴더)에 둔다. 저장소는 공개라서 이 폴더 안에는 두지 않는다.
//   node tools/ai-keys.ts <haiku | luna | solar>          키를 물어보고 저장한다. 적는 글자는 보이지 않는다
//   node tools/ai-keys.ts <haiku | luna | solar> 지우기   저장한 키를 지운다
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const AI_NAMES = ['haiku', 'luna', 'solar'] as const;
export type AiName = (typeof AI_NAMES)[number];
export const isAiName = (name: string | undefined): name is AiName => AI_NAMES.some((n) => n === name);

const FILE = join(homedir(), '.doc-viewer', 'ai-keys.json');

function readKeys(): Partial<Record<AiName, string>> {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Record<AiName, string>>;
  } catch (e) {
    if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return {};
    throw new Error(`${FILE} 을 읽지 못했어요`);
  }
}

export const readKey = (name: AiName): string | undefined => readKeys()[name];

function saveKey(name: AiName, key: string | undefined): void {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify({ ...readKeys(), [name]: key }), { mode: 0o600 });
}

// 붙여 넣은 글자를 화면에 보이지 않게 받는다
function askHidden(question: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Error('터미널에서 직접 실행해 주세요');
  stdout.write(question);
  stdin.setRawMode(true).setEncoding('utf8').resume();
  return new Promise((done, stop) => {
    let typed = '';
    stdin.on('data', (chunk: string) => {
      for (const c of chunk) {
        if (c === '\u0003') stop(new Error('그만뒀어요'));
        else if (c === '\r' || c === '\n') done(typed);
        else if (c === '\b' || c === '\u007f') typed = typed.slice(0, -1);
        else typed += c;
      }
    });
  });
}

async function main(name: string | undefined, action: string | undefined): Promise<void> {
  if (!isAiName(name) || (action !== undefined && action !== '지우기')) throw new Error(`사용: node tools/ai-keys.ts <${AI_NAMES.join(' | ')}> [지우기]`);
  if (action) {
    saveKey(name, undefined);
    console.log(`${name} 키를 지웠어요`);
    return;
  }
  // 터미널이 붙여넣기 앞뒤에 넣는 표시(ESC[200~)와 빈칸을 뺀다
  const key = (await askHidden(`${name} 키를 붙여 넣고 Enter 를 누르세요(화면에는 안 보여요): `)).replace(/\u001b\[20[01]~/g, '').trim();
  if (!/^[\x21-\x7e]{20,}$/.test(key)) throw new Error('\n키가 아닌 것 같아요. 다시 해 주세요');
  saveKey(name, key);
  console.log(`\n저장했어요(${key.length}글자). ${FILE}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv[2], process.argv[3]).then(
    () => process.exit(0),
    (e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
