import type { DocFormat } from '../formats/detect';

// 렌더러는 문서를 원래 크기(CSS px, 96dpi 기준)로 그린다.
// 화면 폭 맞춤과 확대는 뷰어가 한 곳에서 맡는다. 렌더러가 따로 줄이면 배율이 겹친다.
export type PageUnit = 'page' | 'slide' | 'sheet';

export type RenderResult = {
  pages: HTMLElement[]; // 쪽, 슬라이드, 시트 요소. 뷰어가 쪽 번호를 셀 때 쓴다
  labels?: string[]; // pages 와 같은 순서의 이름(시트 이름). 바로 가기 목록에 쓴다
  unit: PageUnit;
  viewOnly?: boolean; // 고칠 수 없는 모양으로 그렸을 때. 뷰어가 고치기 버튼을 숨긴다
  notes: string[]; // 깨짐이나 대체 처리 등 사람이 봐야 할 내용
  // 확대가 끝난 뒤 다시 그려야 선명해지는 렌더러(PDF 캔버스)만 준다. scale은 원래 크기 대비 배율이다
  rescale?: (scale: number) => void;
  dispose?: () => void;
};

// 한 포맷에 렌더러가 여럿일 수 있다. 검증 단계에서 나란히 비교하기 위해서다.
export type Renderer = {
  id: string;
  label: string;
  formats: DocFormat[];
  // initialScale은 처음 보일 배율이다. 캔버스 렌더러가 그 해상도로 그리는 데 쓴다
  render: (bytes: Uint8Array, container: HTMLElement, initialScale: number) => Promise<RenderResult>;
};

// 렌더러마다 페이지를 그리는 공통 틀. 종이처럼 흰 바탕과 그림자를 준다.
export function pageFrame(container: HTMLElement): HTMLDivElement {
  const frame = document.createElement('div');
  frame.className = 'doc-page';
  container.appendChild(frame);
  return frame;
}
