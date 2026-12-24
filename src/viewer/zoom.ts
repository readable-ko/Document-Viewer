// 확대 계산. DOM을 모르는 순수 함수로 두고, 손가락·휠·버튼 입력은 얇은 어댑터가 이 함수들을 부른다.
// 배율(scale)은 문서 원래 크기 대비 비율이다. fit은 문서 폭이 화면 폭에 꼭 맞는 배율이다.

export type Point = { x: number; y: number };

export type ZoomLimits = { min: number; max: number };

// 너무 작게 줄이면 쓸모가 없고, 너무 크게 키우면 메모리를 많이 쓴다.
// 휴대폰에서 A4는 fit이 0.45쯤이라 최대 4배율이면 화면에서 9배 가까이 커진다.
export function zoomLimits(fit: number): ZoomLimits {
  return { min: fit * 0.5, max: Math.max(4, fit * 4) };
}

export const clampScale = (scale: number, limits: ZoomLimits) => Math.min(limits.max, Math.max(limits.min, scale));

// 화면 폭(여백 제외)에 문서 폭을 맞추는 배율
export const fitScale = (available: number, naturalWidth: number) =>
  naturalWidth > 0 && available > 0 ? available / naturalWidth : 1;

// 두 번 톡 치면 크게, 이미 크면 다시 화면에 맞춘다
export const doubleTapTarget = (scale: number, fit: number) => (scale < fit * 1.5 ? fit * 2.5 : fit);

// 버튼 한 번에 바뀌는 비율
export const BUTTON_STEP = 1.25;

// 화면의 한 점(focal, 스크롤 상자 기준 px) 아래에 있는 문서 좌표(원래 크기 px)
// offset은 스크롤 내용의 맨 앞에서 문서 맨 앞까지 거리다(가운데 정렬 여백, 안쪽 여백 포함).
export function contentPointAt(scroll: Point, focal: Point, offset: Point, scale: number): Point {
  return {
    x: (scroll.x + focal.x - offset.x) / scale,
    y: (scroll.y + focal.y - offset.y) / scale,
  };
}

// 문서 좌표 p가 새 배율에서 화면의 focal 아래에 오게 하는 스크롤 위치
export function scrollToKeep(p: Point, scale: number, offset: Point, focal: Point): Point {
  return {
    x: Math.max(0, p.x * scale + offset.x - focal.x),
    y: Math.max(0, p.y * scale + offset.y - focal.y),
  };
}

// 쪽 위치 목록(위쪽 좌표, 오름차순)에서 지금 보고 있는 쪽 번호(0부터)를 고른다.
// 화면 위에서 3분의 1 지점을 지난 마지막 쪽이 지금 쪽이다. 맨 위에서는 첫 쪽, 끝까지 내렸으면 마지막 쪽이다.
export function currentPageIndex(pageTops: number[], viewportTop: number, viewportHeight: number, contentHeight = Infinity): number {
  if (viewportTop <= 0) return 0;
  if (viewportTop + viewportHeight >= contentHeight - 1) return Math.max(0, pageTops.length - 1);
  const line = viewportTop + viewportHeight / 3;
  let index = 0;
  for (let i = 0; i < pageTops.length; i++) {
    if (pageTops[i] <= line) index = i;
    else break;
  }
  return index;
}
