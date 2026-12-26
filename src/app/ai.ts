import { registerPlugin } from '@capacitor/core';
import type { Prompt } from '../ai/answer.ts';
import { COMPANIES, field, type Company } from '../ai/companies.ts';

// AI 부르기, 키 보관, 말 받아쓰기. 안드로이드 쪽은 AiPlugin.java 다.
// 키는 넣기만 하고 다시 읽을 수 없다. 화면은 어느 회사의 키가 있는지만 안다.

type Reply = { status: number; body: string };
type AiPlugin = {
  status(): Promise<{ company?: Company }>; // 키가 없으면 비어 있다
  saveKey(options: { key: string }): Promise<void>;
  checkKey(options: { key?: string }): Promise<{ company?: undefined } | ({ company: Company } & Partial<Reply>)>; // 키가 아니면 비어 있고, 연결하지 못했으면 company 만 있다
  copiedKey(): Promise<{ key?: string }>;
  ask(options: { company: Company; body: string }): Promise<Reply>; // 들어 있는 키가 company 의 것이 아니면 보내지 않고 거절한다
  listen(options: { prompt: string }): Promise<{ text?: string }>;
};

// 브라우저에는 안드로이드가 없다. 화면 테스트가 이 주소에 가짜 답을 준다
const browser = async <T>(method: string, options: object): Promise<T> => {
  const res = await fetch(`/__native/ai/${method}`, { method: 'POST', body: JSON.stringify(options) });
  if (!res.ok) throw new Error('이 브라우저에서는 AI를 쓸 수 없어요');
  return (await res.json()) as T;
};
const Ai = registerPlugin<AiPlugin>('Ai', {
  web: {
    status: () => browser('status', {}),
    saveKey: (options: object) => browser('saveKey', options),
    checkKey: (options: object) => browser('checkKey', options),
    copiedKey: () => browser('copiedKey', {}),
    ask: (options: object) => browser('ask', options),
    listen: (options: object) => browser('listen', options),
  },
});

// 부탁을 보내기 전에 갖출 것. 키를 넣고, 그 키의 회사로 글을 보내는 데 동의해야 ready 다
export type AiSetup = { kind: 'key' } | { kind: 'consent'; company: Company } | { kind: 'ready'; company: Company };
export async function aiSetup(): Promise<AiSetup> {
  const { company } = await Ai.status().catch((): { company?: Company } => ({}));
  if (!company) return { kind: 'key' };
  return { kind: hasAgreed(company) ? 'ready' : 'consent', company };
}

export const saveAiKey = (key: string): Promise<void> => Ai.saveKey({ key });

// 복사해 둔 글이 AI 키면 그 키다. 키가 아닌 글은 안드로이드 쪽이 화면으로 넘기지 않는다
export const copiedKey = async (): Promise<string | undefined> => (await Ai.copiedKey()).key;

// unsure 는 키가 틀렸다고는 할 수 없는 때다. 연결이 안 되거나, 붐비거나, 권한이나 돈이 모자란 키다
export type KeyCheck =
  | { kind: 'notKey' }
  | { kind: 'right'; company: Company }
  | { kind: 'wrong' | 'unsure'; company: Company; why: string };

// 키로 빈 부탁을 보내 본다. 돈은 들지 않는다. key 를 비우면 들어 있는 키를 확인한다.
// 키가 맞으면 부탁이 비었다는 400 이 온다. 문서에 적힌 약속은 아니라서, 키가 틀렸다는 글이 올 때만 wrong 이다
export async function checkAiKey(key?: string): Promise<KeyCheck> {
  const reply = await Ai.checkKey({ key });
  if (!reply.company) return { kind: 'notKey' };
  const { company, status, body = '' } = reply;
  if (status === undefined) return { kind: 'unsure', company, why: OFFLINE };
  if (status === 400 && !knownFailure(company, status, body)) return { kind: 'right', company };
  const error = failure(company, status, body);
  return { kind: error instanceof AiKeyError && error.badKey ? 'wrong' : 'unsure', company, why: error.message };
}

// 말을 글자로 받는다. 그만두었으면 빈 글자다
export const listen = async (): Promise<string> => (await Ai.listen({ prompt: '무엇을 바꿀까요?' })).text?.trim() ?? '';

const OFFLINE = 'AI에 연결하지 못했어요. 인터넷이 되는지 확인해 주세요.';

// AI 설정에서 풀 수 있는 오류. badKey 는 키 자체를 못 쓴다는 뜻이다. 권한이 모자란 키는 회사 홈페이지에서 권한을 고쳐 쓸 수 있다
export class AiKeyError extends Error {
  readonly badKey: boolean;
  constructor(message: string, badKey: boolean) {
    super(message);
    this.badKey = badKey;
  }
}

export async function askAi(prompt: Prompt): Promise<string> {
  const setup = await aiSetup();
  if (setup.kind === 'key') throw new AiKeyError('AI 키가 없어요. 키를 넣어 주세요.', true);
  const { name, request, answer } = COMPANIES[setup.company];
  // 화면이 먼저 묻지만, 동의하지 않은 회사로 글이 나가지 않게 보내는 자리에서도 막는다
  if (setup.kind === 'consent') throw new Error(`문서의 글을 ${name}로 보내려면 먼저 동의해 주세요.`);
  let reply: Reply;
  try {
    reply = await Ai.ask({ company: setup.company, body: JSON.stringify(request(prompt)) });
  } catch {
    throw new Error(OFFLINE);
  }
  if (reply.status === 200) return answer(parse(reply.body));
  throw failure(setup.company, reply.status, reply.body);
}

export function failure(company: Company, status: number, body: string): Error {
  const known = knownFailure(company, status, body);
  if (known) return known;
  const { name } = COMPANIES[company];
  // 우리말로 옮겨 두지 않은 까닭은 받은 글을 보여 준다. 서버가 키를 그대로 되돌려 주기도 해서 지운다
  const text = field(field(parse(body), 'error'), 'message');
  const said = typeof text === 'string' && text ? ` ${name}가 보낸 말: ${text.replace(/(sk-|up_)\S+/g, '(키)').slice(0, 200)}` : '';
  if (status === 401 || status === 403) return new AiKeyError(`${name}가 이 키를 받지 않았어요.${said || ' 키를 다시 넣어 주세요.'}`, false);
  return new Error(`AI가 부탁을 받지 못했어요. (${status})${said}`);
}

// 까닭을 아는 오류. 회사마다 번호와 코드가 달라서 받은 글에서 찾는다
function knownFailure(company: Company, status: number, body: string): Error | null {
  const { name } = COMPANIES[company];
  if (status === 402 || /insufficient_quota|credit_balance_exhausted|billing_error|credit balance is too low|api_key_is_not_allowed/i.test(body)) {
    return new Error(`${name}에 넣어 둔 돈이 없어요. ${name}에서 충전${company === 'upstage' ? '하거나 카드를 등록' : ''}해 주세요.`);
  }
  if (/usage_limit_exceeded|enforced_spend_limit_reached|reached your specified (workspace )?API usage limits/i.test(body)) {
    return new Error(`${name}에 정해 둔 한 달 한도를 다 썼어요. ${name}에서 한도를 올리거나 다음 달에 다시 해 주세요.`);
  }
  if (/not scoped to a workspace/i.test(body)) {
    return new AiKeyError(`이 앱에서 쓸 수 없는 키예요. ${name}에서 키를 새로 만들 때 Scope를 Organization 말고 다른 것으로 골라 주세요.`, true);
  }
  if (status === 401 || status === 403) {
    if (/expired/i.test(body)) return new AiKeyError(`기한이 끝난 키예요. ${name}에서 새 키를 만들어 넣어 주세요.`, true);
    if (/missing.scope|insufficient permissions/i.test(body)) {
      return new AiKeyError(`이 키에는 AI에게 부탁할 권한이 없어요. ${name}의 키 설정에서 권한을 All로 바꿔 주세요.`, false);
    }
    if (/permission_error/.test(body)) return new AiKeyError(`이 키에는 AI에게 부탁할 권한이 없어요. ${name}의 키 설정을 확인해 주세요.`, false);
    if (/invalid_api_key/.test(body) || (company === 'claude' && /authentication_error/.test(body))) {
      return new AiKeyError(`${name}가 모르는 키예요. 잘못 적었거나, 지웠거나 기한이 끝난 키일 수 있어요.`, true);
    }
  }
  if (status === 429) return new Error('지금은 AI에게 부탁이 많아요. 조금 뒤에 다시 해 주세요.');
  if (status >= 500) return new Error('AI 서버가 잠시 멈췄어요. 조금 뒤에 다시 해 주세요.');
  return null;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// 문서의 글이 어디로 가는지 알리고 받은 동의. 받는 곳이 달라지므로 회사마다 받는다. 알리는 내용이 바뀌면 숫자를 올려 다시 묻는다.
// OpenAI 의 이름은 OpenAI 만 있던 1.8까지 쓰던 것이다. 이미 동의한 사람에게 다시 묻지 않으려고 그대로 둔다
const AGREED: Record<Company, string> = { openai: 'ai-agreed-2', claude: 'ai-agreed-claude-1', upstage: 'ai-agreed-upstage-1' };
export const hasAgreed = (company: Company): boolean => localStorage.getItem(AGREED[company]) !== null;
export const agree = (company: Company): void => localStorage.setItem(AGREED[company], new Date().toISOString());

// 휴대폰 날짜로 "2026-12-24"
export function localToday(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
