import { registerPlugin } from '@capacitor/core';
import type { Prompt } from '../ai/answer.ts';
import { completionText, lunaRequest } from '../ai/luna.ts';

// AI 부르기, 키 보관, 말 받아쓰기. 안드로이드 쪽은 AiPlugin.java 다.
// 키는 넣기만 하고 다시 읽을 수 없다. 화면은 키가 있는지만 안다.

type AiPlugin = {
  status(): Promise<{ hasKey: boolean }>;
  saveKey(options: { key: string }): Promise<void>;
  checkKey(options: { key?: string }): Promise<{ status: number }>;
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
    ask: (options: object) => browser('ask', options),
    listen: (options: object) => browser('listen', options),
  },
});

export const hasAiKey = async (): Promise<boolean> => (await Ai.status()).hasKey;
export const saveAiKey = (key: string): Promise<void> => Ai.saveKey({ key });

export type KeyCheck = 'right' | 'wrong' | 'unknown';

// 키로 빈 부탁을 보내 본다. 돈은 들지 않는다. key 를 비우면 들어 있는 키를 확인한다.
// 맞는 키면 부탁이 비었다는 400, 틀린 키면 401 이 온다. 문서에 적힌 약속은 아니라서 나머지는 모두 "모름"이다
export async function checkAiKey(key?: string): Promise<KeyCheck> {
  const status = await Ai.checkKey({ key }).then((reply) => reply.status, () => 0);
  if (status === 401) return 'wrong';
  return status === 400 ? 'right' : 'unknown';
}

// 말을 글자로 받는다. 그만두었으면 빈 글자다
export const listen = async (): Promise<string> => (await Ai.listen({ prompt: '무엇을 바꿀까요?' })).text?.trim() ?? '';

// 키를 다시 넣어야 풀리는 오류
export class AiKeyError extends Error {}

export async function askAi(prompt: Prompt): Promise<string> {
  let reply: { status: number; body: string };
  try {
    reply = await Ai.ask({ body: JSON.stringify(lunaRequest(prompt)) });
  } catch {
    throw new Error('AI에 연결하지 못했어요. 인터넷이 되는지 확인해 주세요.');
  }
  if (reply.status === 200) return completionText(parse(reply.body));
  throw failure(reply.status, reply.body);
}

// 서버가 준 오류 글에는 키의 일부가 들어 있기도 해서 화면에 옮기지 않는다
export function failure(status: number, body: string): Error {
  if (status === 401 || status === 403) return new AiKeyError('AI 키가 맞지 않거나 기한이 끝났어요. 키를 다시 넣어 주세요.');
  if (status === 429) {
    return new Error(/insufficient_quota|credit_balance_exhausted/.test(body)
      ? 'AI에 넣어 둔 돈을 다 썼어요. OpenAI 에서 충전해 주세요.'
      : '지금은 AI에게 부탁이 많아요. 조금 뒤에 다시 해 주세요.');
  }
  if (status >= 500) return new Error('AI 서버가 잠시 멈췄어요. 조금 뒤에 다시 해 주세요.');
  return new Error(`AI가 부탁을 받지 못했어요. (${status})`);
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// 문서의 글이 어디로 가는지 알리고 받은 동의. 알리는 내용이 바뀌면 숫자를 올려 다시 묻는다
const AGREED = 'ai-agreed-1';
export const hasAgreed = (): boolean => localStorage.getItem(AGREED) !== null;
export const agree = (): void => localStorage.setItem(AGREED, new Date().toISOString());

// 휴대폰 날짜로 "2026-12-24"
export function localToday(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
