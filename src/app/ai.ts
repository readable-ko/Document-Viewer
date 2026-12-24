import { registerPlugin } from '@capacitor/core';
import type { Prompt } from '../ai/answer.ts';
import { completionText, field, lunaRequest } from '../ai/luna.ts';

// AI 부르기, 키 보관, 말 받아쓰기. 안드로이드 쪽은 AiPlugin.java 다.
// 키는 넣기만 하고 다시 읽을 수 없다. 화면은 키가 있는지만 안다.

type AiPlugin = {
  status(): Promise<{ hasKey: boolean }>;
  saveKey(options: { key: string }): Promise<void>;
  checkKey(options: { key?: string }): Promise<{ status: number; body: string }>;
  copiedKey(): Promise<{ key?: string }>;
  ask(options: { body: string }): Promise<{ status: number; body: string }>;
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

export const hasAiKey = async (): Promise<boolean> => (await Ai.status()).hasKey;
export const saveAiKey = (key: string): Promise<void> => Ai.saveKey({ key });

// 복사해 둔 글이 OpenAI 키면 그 키다. 키가 아닌 글은 안드로이드 쪽이 화면으로 넘기지 않는다
export const copiedKey = async (): Promise<string | undefined> => (await Ai.copiedKey()).key;

// unsure 는 키가 틀렸다고는 할 수 없는 때다. 연결이 안 되거나, 붐비거나, 권한이 모자란 키다
export type KeyCheck = { kind: 'right' } | { kind: 'wrong' | 'unsure'; why: string };

// 키로 빈 부탁을 보내 본다. 돈은 들지 않는다. key 를 비우면 들어 있는 키를 확인한다.
// 키가 맞으면 부탁이 비었다는 400 이 온다. 문서에 적힌 약속은 아니라서, 키가 틀렸다는 글이 올 때만 wrong 이다
export async function checkAiKey(key?: string): Promise<KeyCheck> {
  let reply: { status: number; body: string };
  try {
    reply = await Ai.checkKey({ key });
  } catch {
    return { kind: 'unsure', why: OFFLINE };
  }
  if (reply.status === 400) return { kind: 'right' };
  const error = failure(reply.status, reply.body);
  return { kind: error instanceof AiKeyError && error.badKey ? 'wrong' : 'unsure', why: error.message };
}

// 말을 글자로 받는다. 그만두었으면 빈 글자다
export const listen = async (): Promise<string> => (await Ai.listen({ prompt: '무엇을 바꿀까요?' })).text?.trim() ?? '';

const OFFLINE = 'AI에 연결하지 못했어요. 인터넷이 되는지 확인해 주세요.';

// AI 설정에서 풀 수 있는 오류. badKey 는 키 자체를 못 쓴다는 뜻이다. 권한이 모자란 키는 OpenAI 에서 권한을 고쳐 쓸 수 있다
export class AiKeyError extends Error {
  readonly badKey: boolean;
  constructor(message: string, badKey: boolean) {
    super(message);
    this.badKey = badKey;
  }
}

export async function askAi(prompt: Prompt): Promise<string> {
  let reply: { status: number; body: string };
  try {
    reply = await Ai.ask({ body: JSON.stringify(lunaRequest(prompt)) });
  } catch {
    throw new Error(OFFLINE);
  }
  if (reply.status === 200) return completionText(parse(reply.body));
  throw failure(reply.status, reply.body);
}

export function failure(status: number, body: string): Error {
  const error = field(parse(body), 'error');
  const code = field(error, 'code');
  const text = field(error, 'message');
  const message = typeof text === 'string' ? text : '';
  // 우리말로 옮겨 둔 까닭이 아니면 받은 글을 보여 준다. 서버가 키를 그대로 되돌려 주기도 해서 지운다
  const said = message ? ` OpenAI가 보낸 말: ${message.replace(/sk-\S+/g, '(키)').slice(0, 200)}` : '';
  if (status === 401 || status === 403) {
    if (/expired/i.test(`${String(code)} ${message}`)) return new AiKeyError('기한이 끝난 키예요. OpenAI에서 새 키를 만들어 넣어 주세요.', true);
    if (code === 'invalid_api_key') return new AiKeyError('OpenAI가 모르는 키예요. 잘못 적었거나, 지웠거나 기한이 끝난 키일 수 있어요.', true);
    if (/missing.scope|insufficient permissions/i.test(`${String(code)} ${message}`)) {
      return new AiKeyError('이 키에는 AI에게 부탁할 권한이 없어요. OpenAI의 키 설정에서 권한을 All로 바꿔 주세요.', false);
    }
    return new AiKeyError(said ? `OpenAI가 이 키를 받지 않았어요.${said}` : 'OpenAI가 이 키를 받지 않았어요. 키를 다시 넣어 주세요.', false);
  }
  if (status === 429) {
    return new Error(/insufficient_quota|credit_balance_exhausted/.test(body)
      ? 'AI에 넣어 둔 돈을 다 썼어요. OpenAI 에서 충전해 주세요.'
      : '지금은 AI에게 부탁이 많아요. 조금 뒤에 다시 해 주세요.');
  }
  if (status >= 500) return new Error('AI 서버가 잠시 멈췄어요. 조금 뒤에 다시 해 주세요.');
  return new Error(`AI가 부탁을 받지 못했어요. (${status})${said}`);
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// 문서의 글이 어디로 가는지 알리고 받은 동의. 알리는 내용이 바뀌면 숫자를 올려 다시 묻는다
const AGREED = 'ai-agreed-2';
export const hasAgreed = (): boolean => localStorage.getItem(AGREED) !== null;
export const agree = (): void => localStorage.setItem(AGREED, new Date().toISOString());

// 휴대폰 날짜로 "2026-12-24"
export function localToday(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
