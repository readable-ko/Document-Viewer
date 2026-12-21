// 고친 사본 이름. ("견적서.xlsx", "xlsx") -> "견적서_수정.xlsx". _수정은 한 번만 붙인다
export function copyName(name: string, extension: string): string {
  const base = name.replace(new RegExp(`\\.${extension}$`, 'i'), '');
  return `${base.endsWith('_수정') ? base : `${base}_수정`}.${extension}`;
}
