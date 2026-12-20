// 엑셀의 [DBNum1]/[DBNum2]/[DBNum4] 표시 형식. 한국 견적서의 "일금 일억이천…원정"이 이 형식이다.
// SheetJS 표시 형식 엔진(SSF)이 지원하지 않아 숫자 부분만 직접 바꾼다.
import * as XLSX from 'xlsx';

type NumeralSet = { digits: string[]; small: string[]; big: string[] };

const SETS: Record<1 | 2 | 4, NumeralSet> = {
  // 한자
  1: { digits: [...'〇一二三四五六七八九'], small: ['', '十', '百', '千'], big: ['', '萬', '億', '兆'] },
  // 갖은자(위조 방지용 한자). 엑셀 한국어판의 실제 글자와 다를 수 있다(추측).
  2: { digits: [...'零壹貳參四伍六七八九'], small: ['', '拾', '百', '阡'], big: ['', '萬', '億', '兆'] },
  // 한글
  4: { digits: [...'영일이삼사오육칠팔구'], small: ['', '십', '백', '천'], big: ['', '만', '억', '조'] },
};

// 123456000 -> 일억이천삼백사십오만육천
export function toKoreanNumerals(digitsOnly: string, set: NumeralSet): string {
  const n = digitsOnly.replace(/^0+(?=\d)/, '');
  if (n === '0') return set.digits[0];
  let out = '';
  const groups = Math.ceil(n.length / 4);
  for (let g = 0; g < groups; g++) {
    const end = n.length - (groups - 1 - g) * 4;
    const chunk = n.slice(Math.max(0, end - 4), end);
    let part = '';
    for (let i = 0; i < chunk.length; i++) {
      const d = Number(chunk[i]);
      if (d === 0) continue;
      part += set.digits[d] + set.small[chunk.length - 1 - i];
    }
    if (part) out += part + set.big[groups - 1 - g];
  }
  return out;
}

const DBNUM = /\[DBNum([124])\]/i;

// 표시 형식에 DBNum이 있으면 한글/한자 숫자로 바꾼 표시 문자열을, 없으면 undefined를 돌려준다
export function formatDbNum(value: unknown, format: string | undefined): string | undefined {
  if (typeof value !== 'number' || !format) return undefined;
  const m = DBNUM.exec(format);
  if (!m) return undefined;
  const set = SETS[Number(m[1]) as 1 | 2 | 4];
  // [DBNumN], [$-412] 같은 로캘 토큰을 빼고 나머지 형식으로 먼저 숫자를 만든다
  const plain = format.replace(/\[DBNum\d\]/gi, '').replace(/\[\$-[0-9A-Fa-f]+\]/g, '');
  const text = String(XLSX.SSF.format(plain, value));
  return text.replace(/\d[\d,]*/g, (run: string) => toKoreanNumerals(run.replace(/,/g, ''), set));
}
