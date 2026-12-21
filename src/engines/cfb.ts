// SheetJS에 들어 있는 CFB(OLE 컨테이너) 읽기. .xls 와 .hwp 가 이 컨테이너를 쓴다.
// 타입 선언이 없어 필요한 모양만 적는다.
import * as XLSX from 'xlsx';

type CfbEntry = { name: string; content: Uint8Array | number[] };
type CfbApi = {
  read: (data: Uint8Array, opts: { type: 'array' }) => unknown;
  find: (cfb: unknown, path: string) => CfbEntry | null;
};
const CFB = XLSX.CFB as CfbApi;

// 이름 후보 가운데 처음 찾은 스트림의 바이트. 없으면 null
export function readCfbStream(bytes: Uint8Array, ...names: string[]): Uint8Array | null {
  const cfb = CFB.read(bytes, { type: 'array' });
  for (const name of names) {
    const entry = CFB.find(cfb, name);
    // 환경에 따라 CFB가 일반 배열을 돌려줄 수 있어 Uint8Array로 맞춘다
    if (entry) return entry.content instanceof Uint8Array ? entry.content : Uint8Array.from(entry.content);
  }
  return null;
}
