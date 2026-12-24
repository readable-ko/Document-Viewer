// 엑셀 날짜 칸. 파일에는 1900년(옛 맥 파일은 1904년)부터 센 날 수가 들어 있고, 화면에서는 "2026-03-11"로 고친다.

const DAY = 86_400_000;
// 엑셀은 없는 날인 1900-02-29 를 센다. 그래서 1899-12-30 부터 세면 1900-03-01 뒤로 맞는다
const epoch = (date1904: boolean) => (date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30));
const FIRST_DAY = 61;
const LAST_DAY = 2_958_465; // 9999-12-31

const two = (n: number) => String(n).padStart(2, '0');

// 날 수 -> "2026-03-11". 달력에 없는 수이면 undefined. 시각(소수)은 버린다
export function dateText(serial: number, date1904: boolean): string | undefined {
  const day = Math.floor(serial);
  if (day < (date1904 ? 0 : FIRST_DAY) || day > LAST_DAY) return undefined;
  const d = new Date(epoch(date1904) + day * DAY);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
}

// "2026-3-11", "2026. 3. 11.", "2026년 3월 11일", "26/3/11", "20260311", "3/11"(올해) -> 날 수. 날짜가 아니면 undefined
export function parseDate(text: string, date1904: boolean, thisYear: number): number | undefined {
  const plain = text.trim().replace(/\s*[년월./-]\s*/g, '-').replace(/\s*일$|-$/, '');
  const m = /^(?:(\d{4}|\d{2})-)?(\d{1,2})-(\d{1,2})$/.exec(plain) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(plain);
  if (!m) return undefined;
  // 두 자리 연도는 엑셀처럼 00~29 를 2000년대로 본다
  const year = m[1] === undefined ? thisYear : m[1].length === 4 ? Number(m[1]) : Number(m[1]) + (Number(m[1]) < 30 ? 2000 : 1900);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const time = Date.UTC(year, month - 1, day);
  const d = new Date(time);
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return undefined; // 2월 30일 같은 날
  const serial = (time - epoch(date1904)) / DAY;
  return dateText(serial, date1904) === undefined ? undefined : serial;
}

// "2026년 3월 11일 수요일". 넣기 전에 맞는 날인지 요일로 확인하게 한다
export function longDate(serial: number, date1904: boolean): string | undefined {
  if (dateText(serial, date1904) === undefined) return undefined;
  return new Date(epoch(date1904) + Math.floor(serial) * DAY)
    .toLocaleDateString('ko-KR', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
}
