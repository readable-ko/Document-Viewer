// 브라우저에는 안드로이드 쪽이 없다. 화면 테스트가 이 주소에 가짜 답을 준다
export async function callFakeNative<T>(plugin: string, method: string, options: object, missing: string): Promise<T> {
  const res = await fetch(`/__native/${plugin}/${method}`, { method: 'POST', body: JSON.stringify(options) });
  if (!res.ok) throw new Error(missing);
  return (await res.json()) as T;
}
