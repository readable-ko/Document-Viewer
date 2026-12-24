// 서식이 있는 가짜 .xls(BIFF8)를 레코드부터 만든다. Office 로 만든 파일은 만든 사람 이름이 들어가서 저장소에 두지 않고,
// SheetJS 는 쓸 때 서식을 버려서 쓸 수 없다. Excel 도 이 파일을 연다(tools/check-xls.ts 로 확인).
import * as XLSX from 'xlsx';

type Cfb = { utils: { cfb_new: () => unknown; cfb_add: (cfb: unknown, path: string, content: Uint8Array) => void }; write: (cfb: unknown, opts: { type: 'array' }) => Uint8Array };

const u8 = (...n: number[]) => n;
const u16 = (...n: number[]) => n.flatMap((x) => [x & 0xff, (x >> 8) & 0xff]);
const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
const f64 = (n: number) => [...new Uint8Array(new Float64Array([n]).buffer)];
const wide = (text: string) => u16(...[...text].map((c) => c.charCodeAt(0)));
const record = (type: number, ...data: number[]) => [...u16(type, data.length), ...data];

const font = (pt: number, { bold = false, color = 0x7fff } = {}) =>
  record(0x31, ...u16(pt * 20, bold ? 1 : 0, color, bold ? 700 : 400, 0), ...u8(0, 0, 129, 0, 5, 1), ...wide('맑은 고딕'));

type Look = { font?: number; format?: number; h?: number; box?: number; fill?: number; style?: boolean };
// box 는 네 변의 선 종류, fill 은 색 번호다
const xf = ({ font: f = 0, format = 0, h = 0, box = 0, fill = 0, style = false }: Look) => record(0xe0,
  ...u16(f, format, style ? 0xfff5 : 1), ...u8(h | (1 << 4), 0, 0, style ? 0 : 0xfc),
  ...u32(box * 0x1111 + (box ? 8 * 0x10000 + 8 * 0x800000 : 0)), ...u32((box ? 8 + 8 * 128 : 0) + (fill ? 0x4000000 : 0)), ...u16(fill ? fill | (65 << 7) : 64 | (65 << 7)));

// 칸에 쓰는 서식 번호. 앞의 15개는 엑셀이 스타일로 정해 둔 자리다
const LOOK = { plain: 15, title: 16, head: 17, text: 18, money: 19, korean: 20 };

export const XLS_PRICE = 241000;
// 을지의 줄. 이름, 일수, 단가
export const XLS_ROWS: [string, number, number][] = [
  [' ① 플)제관공', 4, XLS_PRICE], [' ② 비계공', 2, 279000], [' ③ 플)제관공', 8, XLS_PRICE], [' ④ 특별인부', 3, 214000],
];
export const XLS_TOTAL = XLS_ROWS.reduce((sum, [, days, price]) => sum + days * price, 0);

export type XlsOptions = {
  picture?: boolean; // 그림이 하나 있다고 적는다. 그림 자체는 없다
  filtered?: boolean; // 필터로 줄을 숨긴 문서로 적는다
};

// 갑지(합계)와 을지(내역). 갑지 B3 이 을지의 합계를 끌어온다
export function makeXls({ picture = false, filtered = false }: XlsOptions = {}): Uint8Array {
  const strings: { text: string; runs?: number[] }[] = [];
  const string = (text: string, runs?: number[]) => strings.push({ text, runs }) - 1;
  const text = (r: number, c: number, look: number, value: string, runs?: number[]) =>
    record(0xfd, ...u16(r, c, look), ...u32(string(value, runs)));
  const blank = (r: number, c: number, look: number) => record(0x201, ...u16(r, c, look));
  const number = (r: number, c: number, look: number, value: number) => record(0x203, ...u16(r, c, look), ...f64(value));
  const formula = (r: number, c: number, look: number, value: number, tokens: number[]) =>
    record(0x06, ...u16(r, c, look), ...f64(value), ...u16(0), ...u32(0), ...u16(tokens.length), ...tokens);
  const relative = (c: number) => c | 0xc000;
  const row = (r: number, pt: number, cols: number) => record(0x208, ...u16(r, 0, cols, pt * 20, 0, 0), ...u32(0x140));
  const col = (c: number, chars: number, to = c) => record(0x7d, ...u16(c, to, chars * 256, LOOK.plain, 0, 0));
  const sheetBof = record(0x809, ...u16(0x600, 0x10, 0x0dbb, 0x07cc), ...u32(0), ...u32(0x600));
  const view = (selected: boolean) => record(0x23e, ...u16(selected ? 0x6b6 : 0xb6, 0, 0, 64, 0, 0, 0), ...u32(0));
  const a4 = record(0xa1, ...u16(9, 80, 1, 1, 1, 2, 600, 600), ...f64(0.3), ...f64(0.3), ...u16(1));
  const end = record(0x0a);

  const last = XLS_ROWS.length + 1; // 합계 줄. 0부터 센다
  const front = [
    ...sheetBof, ...a4, ...col(0, 14), ...col(1, 40), ...col(2, 14), ...col(3, 9, 255), ...record(0x200, ...u32(0), ...u32(4), ...u16(0, 3, 0)),
    ...row(0, 36, 3), ...row(1, 18, 3), ...row(2, 18, 3), ...row(3, 18, 3),
    ...text(0, 0, LOOK.title, '견 적 서'), ...blank(0, 1, LOOK.title), ...blank(0, 2, LOOK.title),
    ...text(1, 0, LOOK.text, '공사명'), ...text(1, 1, LOOK.text, '가나산업 2창고 증축', [0, 6, 5, 5]),
    ...text(2, 0, LOOK.text, '노무비'), ...formula(2, 1, LOOK.money, XLS_TOTAL, [0x5a, ...u16(0, last, relative(3))]),
    ...text(3, 0, LOOK.text, '금액'), ...formula(3, 1, LOOK.korean, XLS_TOTAL, [0x44, ...u16(2, relative(1))]),
    ...(picture ? record(0x5d, ...u16(0x15, 18, 8, 1, 0x6011), ...Array(12).fill(0), ...u32(0)) : []),
    ...view(true), ...record(0xe5, ...u16(1, 0, 0, 0, 2)), ...end,
  ];
  const back = [
    ...sheetBof, ...(filtered ? record(0x9b) : []), ...a4, ...col(0, 24), ...col(1, 8), ...col(2, 14), ...col(3, 16),
    ...record(0x200, ...u32(0), ...u32(last + 1), ...u16(0, 4, 0)), ...Array.from({ length: last + 1 }, (_, r) => row(r, 20, 4)).flat(),
    ...['품 명', '일수', '단 가', '금 액'].flatMap((name, c) => text(0, c, LOOK.head, name)),
    ...XLS_ROWS.flatMap(([name, days, price], i) => [
      ...text(i + 1, 0, LOOK.text, name), ...number(i + 1, 1, LOOK.money, days), ...number(i + 1, 2, LOOK.money, price),
      ...formula(i + 1, 3, LOOK.money, days * price, [0x44, ...u16(i + 1, relative(1)), 0x44, ...u16(i + 1, relative(2)), 0x05]),
    ]),
    ...text(last, 0, LOOK.text, '합 계'), ...blank(last, 1, LOOK.text), ...blank(last, 2, LOOK.text),
    ...formula(last, 3, LOOK.money, XLS_TOTAL, [0x25, ...u16(1, last - 1, relative(3), relative(3)), 0x42, 1, ...u16(4)]),
    ...view(false), ...end,
  ];

  const names = ['갑지', '을지'];
  // 시트가 시작하는 자리를 알아야 해서 길이를 먼저 잰다
  const globals = (at: number[]) => {
    const printArea = [0x3b, ...u16(1, 0, last, 0, 3)];
    const korean = '[DBNum4]"일금 "General"원정"';
    const items = strings.flatMap(({ text: t, runs }) =>
      [...u16(t.length), runs ? 9 : 1, ...(runs ? u16(runs.length / 2) : []), ...wide(t), ...(runs ? u16(...runs) : [])]);
    return [
      ...record(0x809, ...u16(0x600, 5, 0x0dbb, 0x07cc), ...u32(0), ...u32(0x600)), ...record(0x42, ...u16(1200)),
      ...record(0x3d, ...u16(0, 0, 20000, 12000, 0x38, 0, 0, 1, 600)),
      // 글꼴 번호는 4를 건너뛴다. 0~3 은 본문, 5 는 굵은 큰 글자, 6 은 빨간 글자, 7 은 굵은 글자
      ...font(10), ...font(10), ...font(10), ...font(10), ...font(20, { bold: true }), ...font(14, { color: 10 }), ...font(10, { bold: true }),
      ...record(0x41e, ...u16(180, korean.length), 1, ...wide(korean)),
      ...Array.from({ length: 15 }, () => xf({ style: true })).flat(), ...xf({}), ...xf({ font: 5, h: 2 }), ...xf({ font: 7, h: 2, box: 2, fill: 13 }),
      ...xf({ box: 1 }), ...xf({ format: 3, box: 1 }), ...xf({ format: 180, h: 3, box: 1 }),
      ...record(0x293, ...u16(0x8000), 0, 0xff),
      ...names.flatMap((name, i) => record(0x85, ...u32(at[i]), 0, 0, name.length, 1, ...wide(name))),
      ...record(0x1ae, ...u16(names.length, 0x0401)), ...record(0x17, ...u16(2, 0, 1, 1, 0, 1, 1)),
      ...record(0x18, ...u16(0x20), 0, 1, ...u16(printArea.length, 0, 2), 0, 0, 0, 0, 0, 6, ...printArea),
      ...record(0xfc, ...u32(strings.length), ...u32(strings.length), ...items), ...end,
    ];
  };
  const size = globals([0, 0]).length;
  const book = Uint8Array.from([...globals([size, size + front.length]), ...front, ...back]);
  const { utils, write } = XLSX.CFB as Cfb;
  const cfb = utils.cfb_new();
  utils.cfb_add(cfb, '/Workbook', book);
  return new Uint8Array(write(cfb, { type: 'array' }));
}
