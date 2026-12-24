// 앱이 다시 계산하지 못해서 예전 값이 남았을 수 있는 칸을 찾는다.
import type { Area } from './formula-rewrite.ts';

export type PlacedArea = Area & { sheet: string }; // 시트 이름은 소문자

export type FormulaNode = {
  output: PlacedArea; // 수식의 결과가 놓이는 칸. 배열 수식은 여러 칸이다
  sources: PlacedArea[] | 'unknown'; // 수식이 읽는 칸. INDIRECT 처럼 미리 알 수 없으면 unknown
  kept: boolean; // 계산하지 못해서 저장된 값을 둔 수식
};

// 못 계산한 수식이라도 고친 칸과 관계가 없으면 저장된 값이 그대로 맞다.
// 고친 칸을 읽거나 스스로 고쳐졌는데 계산하지 못한 수식과, 그 결과를 이어받은 수식만 돌려준다
export function findStale<T extends FormulaNode>(nodes: T[], edited: PlacedArea[]): Set<T> {
  if (!nodes.some((n) => n.kept)) return new Set();
  const touched = dependentsOf(edited, nodes);
  const roots = nodes.filter((n) => n.kept && (n.sources === 'unknown' || touched.has(n) || edited.some((e) => overlaps(n.output, e))));
  return new Set([...roots, ...dependentsOf(roots.map((n) => n.output), nodes)]);
}

function dependentsOf<T extends FormulaNode>(start: PlacedArea[], nodes: T[]): Set<T> {
  const found = new Set<T>();
  const queue = [...start];
  for (let area = queue.pop(); area; area = queue.pop()) {
    for (const node of nodes) {
      if (found.has(node) || node.sources === 'unknown' || !node.sources.some((s) => overlaps(s, area))) continue;
      found.add(node);
      queue.push(node.output);
    }
  }
  return found;
}

function overlaps(a: PlacedArea, b: PlacedArea): boolean {
  return a.sheet === b.sheet && a.top <= b.bottom && b.top <= a.bottom && a.left <= b.right && b.left <= a.right;
}
