import type { ZoomControl } from './DocumentView';
import { doubleTapTarget, type Point } from './zoom';

// 입력 어댑터. 두 손가락 벌리기, 두 번 톡, Ctrl+휠(PC와 노트북 터치패드)을 배율 명령으로 바꾼다.
// 손가락이 움직이는 동안에는 transform으로 가볍게 보여 주고, 손을 떼면 실제 배율(CSS zoom)로 확정한다.

const DOUBLE_TAP_MS = 300;
const TAP_SLOP = 24; // px. 이보다 많이 움직이면 톡이 아니라 스크롤이다

type Pinch = {
  startDistance: number;
  startFocal: Point; // 스크롤 상자 기준
  anchor: Point; // 시작할 때 두 손가락 가운데 아래의 문서 좌표
  startScale: number;
  factor: number;
  focal: Point;
};

// canDoubleTap 이 false 면 두 번 톡 확대를 하지 않는다. 칸 고르기에서 한 번 누르기와 부딪치지 않게 하려는 것이다
export function attachZoomGestures(
  scroller: HTMLElement, stage: HTMLElement, zoom: ZoomControl, canDoubleTap: () => boolean = () => true,
): () => void {
  let pinch: Pinch | null = null;
  let tapStart: { at: number; point: Point } | null = null;
  let lastTap: { at: number; point: Point } | null = null;
  let lastTouchAt = 0;

  const local = (clientX: number, clientY: number): Point => {
    const r = scroller.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  };
  const centroid = (t: TouchList): Point =>
    local((t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2);
  const distance = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  const clearPreview = () => {
    stage.style.transform = '';
    stage.style.transformOrigin = '';
  };

  const onTouchStart = (e: TouchEvent) => {
    lastTouchAt = Date.now();
    if (e.touches.length === 2) {
      e.preventDefault();
      tapStart = null;
      const focal = centroid(e.touches);
      pinch = {
        startDistance: distance(e.touches),
        startFocal: focal,
        anchor: zoom.anchorAt(focal),
        startScale: zoom.scale(),
        factor: 1,
        focal,
      };
      // stage는 스크롤 내용 맨 앞에 붙어 있다. 화면 좌표에 스크롤 양을 더하면 stage 좌표다
      stage.style.transformOrigin = `${focal.x + scroller.scrollLeft}px ${focal.y + scroller.scrollTop}px`;
    } else if (e.touches.length === 1) {
      tapStart = { at: Date.now(), point: local(e.touches[0].clientX, e.touches[0].clientY) };
    }
  };

  const onTouchMove = (e: TouchEvent) => {
    if (pinch && e.touches.length === 2) {
      e.preventDefault();
      const { min, max } = zoom.limits();
      const raw = distance(e.touches) / pinch.startDistance;
      pinch.factor = Math.min(max, Math.max(min, pinch.startScale * raw)) / pinch.startScale;
      pinch.focal = centroid(e.touches);
      const dx = pinch.focal.x - pinch.startFocal.x;
      const dy = pinch.focal.y - pinch.startFocal.y;
      stage.style.transform = `translate(${dx}px, ${dy}px) scale(${pinch.factor})`;
      return;
    }
    if (tapStart && e.touches.length === 1) {
      const p = local(e.touches[0].clientX, e.touches[0].clientY);
      if (Math.hypot(p.x - tapStart.point.x, p.y - tapStart.point.y) > TAP_SLOP) tapStart = null;
    }
  };

  const onTouchEnd = (e: TouchEvent) => {
    lastTouchAt = Date.now();
    if (pinch && e.touches.length < 2) {
      const done = pinch;
      pinch = null;
      clearPreview();
      zoom.commit(done.startScale * done.factor, done.focal, done.anchor);
      return;
    }
    if (!tapStart || e.touches.length > 0) return;
    if (!canDoubleTap()) {
      tapStart = null;
      lastTap = null;
      return;
    }
    const tap = tapStart;
    tapStart = null;
    if (Date.now() - tap.at > DOUBLE_TAP_MS) return;
    if (lastTap && tap.at - lastTap.at < DOUBLE_TAP_MS && Math.hypot(tap.point.x - lastTap.point.x, tap.point.y - lastTap.point.y) < TAP_SLOP * 2) {
      lastTap = null;
      e.preventDefault();
      zoom.commit(doubleTapTarget(zoom.scale(), zoom.fit()), tap.point);
    } else {
      lastTap = tap;
    }
  };

  const onTouchCancel = () => {
    if (pinch) clearPreview();
    pinch = null;
    tapStart = null;
  };

  // PC 마우스 더블클릭. 터치 직후 따라오는 dblclick은 위에서 이미 처리했다
  const onDoubleClick = (e: MouseEvent) => {
    if (Date.now() - lastTouchAt < 1000 || !canDoubleTap()) return;
    zoom.commit(doubleTapTarget(zoom.scale(), zoom.fit()), local(e.clientX, e.clientY));
  };

  // Ctrl+휠과 터치패드 벌리기. 그냥 휠은 스크롤로 둔다
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoom.commit(zoom.scale() * Math.exp(-e.deltaY * 0.0025), local(e.clientX, e.clientY));
  };

  const active = { passive: false } as const;
  scroller.addEventListener('touchstart', onTouchStart, active);
  scroller.addEventListener('touchmove', onTouchMove, active);
  scroller.addEventListener('touchend', onTouchEnd, active);
  scroller.addEventListener('touchcancel', onTouchCancel);
  scroller.addEventListener('dblclick', onDoubleClick);
  scroller.addEventListener('wheel', onWheel, active);
  return () => {
    scroller.removeEventListener('touchstart', onTouchStart);
    scroller.removeEventListener('touchmove', onTouchMove);
    scroller.removeEventListener('touchend', onTouchEnd);
    scroller.removeEventListener('touchcancel', onTouchCancel);
    scroller.removeEventListener('dblclick', onDoubleClick);
    scroller.removeEventListener('wheel', onWheel);
    clearPreview();
  };
}
