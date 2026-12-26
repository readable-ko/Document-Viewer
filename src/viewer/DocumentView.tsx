import { ChevronUp, Minus, Plus, ScanLine } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CannotOpen } from '@/components/CannotOpen';
import { Button } from '@/components/ui/button';
import type { PageUnit, RenderResult, Renderer } from '@/engines/types';
import { detectFormat } from '@/formats/detect';
import { attachZoomGestures } from './gestures';
import { JumpSheet } from './JumpSheet';
import {
  BUTTON_STEP, clampScale, contentPointAt, currentPageIndex, fitScale, scrollToKeep, zoomLimits, type Point,
} from './zoom';

export type ViewStatus =
  | { kind: 'rendering' }
  | { kind: 'done'; ms: number; pages: HTMLElement[]; pageCount: number; labels?: string[]; unit: PageUnit; viewOnly?: boolean; notes: string[] }
  | { kind: 'error'; message: string };

const UNIT_LABEL: Record<PageUnit, string> = { page: '쪽', slide: '장', sheet: '시트' };
// 문서 둘레 여백(px). content의 padding과 같아야 한다
const GUTTER = 8;
// 캔버스를 다시 그리는 일은 무거우므로 확대가 멈춘 뒤에 한 번만 한다
const RESCALE_DELAY = 200;

// 문서 하나를 그리고, 확대·축소·쪽 번호를 맡는다.
// 렌더러는 원래 크기로 그리고, 배율은 여기서 CSS zoom 하나로만 준다.
// 같은 화면에서 bytes 만 바뀌면(칸을 고친 뒤) 보던 배율과 위치를 그대로 둔다.
export function DocumentView({ bytes, renderer, onStatus, doubleTapZoom = true }: {
  bytes: Uint8Array;
  renderer: Renderer;
  onStatus?: (status: ViewStatus) => void;
  doubleTapZoom?: boolean;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<ViewStatus>({ kind: 'rendering' });
  const [page, setPage] = useState(0);
  const [jumping, setJumping] = useState(false);
  const closeJump = useCallback(() => setJumping(false), []);
  const zoomRef = useRef<ZoomControl | null>(null);
  // 다시 그리기 직전의 배율과 스크롤 위치
  const lastViewRef = useRef<{ scale: number; left: number; top: number } | null>(null);
  const doubleTapRef = useRef(doubleTapZoom);
  useEffect(() => {
    doubleTapRef.current = doubleTapZoom;
  }, [doubleTapZoom]);

  useEffect(() => {
    onStatus?.(status);
  }, [status, onStatus]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const stage = stageRef.current;
    const content = contentRef.current;
    if (!scroller || !stage || !content) return;

    // 실행마다 새 그릇에 그린다. 앞선 실행이 늦게 끝나도 섞이지 않게 하려는 것이다
    const host = document.createElement('div');
    content.replaceChildren(host);
    content.style.zoom = '1';
    content.style.visibility = 'hidden';
    let cancelled = false;
    let result: RenderResult | null = null;
    let detach = () => {};
    setStatus({ kind: 'rendering' });
    setPage(0);
    const started = performance.now();
    // A4(794px) 기준으로 처음 배율을 어림한다. PDF 캔버스 해상도를 정하는 데만 쓴다
    const guess = fitScale(scroller.clientWidth - GUTTER * 2, 794);

    renderer
      .render(bytes, host, guess)
      .then((r) => {
        if (cancelled) {
          r.dispose?.();
          return;
        }
        result = r;
        const zoom = createZoomControl(scroller, content, r);
        zoomRef.current = zoom;
        zoom.fitNow();
        const last = lastViewRef.current;
        if (last) {
          zoom.commit(last.scale, { x: 0, y: 0 });
          scroller.scrollLeft = last.left;
          scroller.scrollTop = last.top;
        }
        content.style.visibility = '';
        detach = attachZoomGestures(scroller, stage, zoom, () => doubleTapRef.current);
        setStatus({
          kind: 'done', ms: Math.round(performance.now() - started), pages: r.pages, pageCount: r.pages.length, labels: r.labels, unit: r.unit,
          viewOnly: r.viewOnly, notes: r.notes,
        });
      })
      .catch((e: unknown) => {
        if (!cancelled) setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
      });

    return () => {
      cancelled = true;
      detach();
      if (zoomRef.current) {
        lastViewRef.current = { scale: zoomRef.current.scale(), left: scroller.scrollLeft, top: scroller.scrollTop };
      }
      zoomRef.current?.dispose();
      zoomRef.current = null;
      result?.dispose?.();
      host.remove();
    };
  }, [bytes, renderer]);

  // 떠 있는 버튼에 가린 곳도 밀어 올려 누를 수 있게, 문서 아래에 버튼 높이만큼 자리를 둔다.
  // 글자 크기에 따라 버튼이 두 줄이 되기도 해서 높이를 잰다
  useEffect(() => {
    const stage = stageRef.current;
    const controls = controlsRef.current;
    if (!stage || !controls || status.kind !== 'done') return;
    const observer = new ResizeObserver(() => {
      stage.style.paddingBottom = `${controls.offsetHeight}px`;
    });
    observer.observe(controls);
    return () => observer.disconnect();
  }, [status.kind]);

  // 지금 보는 쪽 번호
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || status.kind !== 'done') return;
    let frame = 0;
    const update = () => {
      frame = 0;
      setPage(zoomRef.current?.currentPage() ?? 0);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [status.kind]);

  const zoomBy = (factor: number) => zoomRef.current?.zoomAtCenter(factor);
  const jumpTo = (index: number) => {
    setJumping(false);
    zoomRef.current?.goTo(index);
    setPage(index);
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollerRef}
        className="doc-scroller absolute inset-0 overflow-auto bg-neutral-300"
        data-status={status.kind}
      >
        <div ref={stageRef} className="doc-stage">
          <div ref={contentRef} className="doc-content" style={{ padding: GUTTER }} />
        </div>
      </div>

      {status.kind === 'rendering' && (
        <div className="absolute inset-0 grid place-items-center bg-neutral-300/80">
          <div className="flex flex-col items-center gap-3 text-xl text-neutral-700">
            <div className="size-10 animate-spin rounded-full border-4 border-neutral-400 border-t-neutral-800" />
            문서를 여는 중…
          </div>
        </div>
      )}

      {status.kind === 'error' && (
        <div className="absolute inset-0">
          <CannotOpen bytes={bytes} format={detectFormat(bytes)} detail={status.message} />
        </div>
      )}

      {status.kind === 'done' && (
        <div ref={controlsRef} className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-2 p-3">
          {status.pageCount > 1 ? (
            <Button
              type="button"
              aria-label={`${page + 1} / ${status.pageCount}${UNIT_LABEL[status.unit]}, 바로 가기`}
              onClick={() => setJumping(true)}
              className="pointer-events-auto h-14 gap-1 rounded-full bg-neutral-900/80 pr-3 pl-4 text-lg text-white tabular-nums shadow-md"
            >
              {page + 1} / {status.pageCount}
              {UNIT_LABEL[status.unit]}
              <ChevronUp className="size-6" />
            </Button>
          ) : (
            <div className="pointer-events-auto rounded-full bg-neutral-900/80 px-4 py-2 text-lg text-white tabular-nums">
              {page + 1} / {status.pageCount}
              {UNIT_LABEL[status.unit]}
            </div>
          )}
          <div className="pointer-events-auto ml-auto flex gap-2">
            <ZoomButton label="작게" onClick={() => zoomBy(1 / BUTTON_STEP)}>
              <Minus className="size-7" />
            </ZoomButton>
            <ZoomButton label="화면에 맞춤" onClick={() => zoomRef.current?.fitNow()}>
              <ScanLine className="size-7" />
            </ZoomButton>
            <ZoomButton label="크게" onClick={() => zoomBy(BUTTON_STEP)}>
              <Plus className="size-7" />
            </ZoomButton>
          </div>
          <JumpSheet
            open={jumping}
            unitLabel={UNIT_LABEL[status.unit]}
            count={status.pageCount}
            labels={status.labels}
            current={page}
            onPick={jumpTo}
            onClose={closeJump}
          />
        </div>
      )}
    </div>
  );
}

function ZoomButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button
      type="button"
      variant="secondary"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="size-14 rounded-full bg-white/95 shadow-md"
    >
      {children}
    </Button>
  );
}

// 배율 상태와 그 적용. 손가락, 휠, 버튼 어댑터가 모두 이것을 부른다.
export type ZoomControl = {
  pages: HTMLElement[];
  currentPage: () => number;
  scale: () => number;
  limits: () => { min: number; max: number };
  fit: () => number;
  // focal은 스크롤 상자 기준 화면 좌표. anchor를 주면 그 문서 좌표를 focal 아래에 둔다
  commit: (scale: number, focal: Point, anchor?: Point) => void;
  anchorAt: (focal: Point) => Point;
  zoomAtCenter: (factor: number) => void;
  fitNow: () => void;
  goTo: (page: number) => void; // 그 쪽 맨 위를 화면 맨 위에 둔다
  dispose: () => void;
};

function createZoomControl(scroller: HTMLElement, content: HTMLElement, result: RenderResult): ZoomControl {
  content.style.zoom = '1';
  // 쪽마다 원래 폭이 다르다(엑셀 시트, 가로 쪽 등). 맞춤은 지금 보는 쪽 폭으로 한다
  const pageWidths = result.pages.map((p) => p.getBoundingClientRect().width);
  let scale = 1;
  let fit = 1;
  let followFit = true; // 사용자가 직접 확대하기 전에는 화면이 돌아가도 폭에 맞춘다
  let rescaleTimer = 0;
  // 바로 간 쪽과 그때 스크롤 위치. 끝 쪽은 화면 맨 위까지 올라오지 못해서, 움직이기 전에는 고른 쪽을 지금 쪽으로 본다
  let jumped: { page: number; top: number } | null = null;

  // 스크롤 내용 맨 앞에서 문서(content) 맨 앞까지 거리
  const offset = (): Point => {
    const s = scroller.getBoundingClientRect();
    const c = content.getBoundingClientRect();
    return { x: c.left - s.left + scroller.scrollLeft, y: c.top - s.top + scroller.scrollTop };
  };
  const scroll = (): Point => ({ x: scroller.scrollLeft, y: scroller.scrollTop });
  const currentPage = () => {
    if (jumped && Math.abs(jumped.top - scroller.scrollTop) < 2) return jumped.page;
    jumped = null;
    const top = scroller.getBoundingClientRect().top - scroller.scrollTop;
    const tops = result.pages.map((p) => p.getBoundingClientRect().top - top);
    return currentPageIndex(tops, scroller.scrollTop, scroller.clientHeight, scroller.scrollHeight);
  };
  // 쪽의 왼쪽 위(여백 포함) 문서 좌표
  const pageStart = (index: number): Point => {
    const page = result.pages[index]?.getBoundingClientRect();
    const c = content.getBoundingClientRect();
    return page ? { x: (page.left - c.left) / scale - GUTTER, y: (page.top - c.top) / scale - GUTTER } : { x: 0, y: 0 };
  };
  // 둘레 여백(GUTTER)도 함께 커지므로 폭에 넣는다
  const computeFit = (page: number) => fitScale(scroller.clientWidth, (pageWidths[page] ?? 0) + GUTTER * 2);

  const control: ZoomControl = {
    pages: result.pages,
    currentPage,
    scale: () => scale,
    fit: () => fit,
    limits: () => zoomLimits(fit),
    anchorAt: (focal) => contentPointAt(scroll(), focal, offset(), scale),
    commit(next, focal, anchor) {
      const to = clampScale(next, zoomLimits(fit));
      const p = anchor ?? control.anchorAt(focal);
      content.style.zoom = String(to);
      scale = to;
      const target = scrollToKeep(p, to, offset(), focal);
      scroller.scrollLeft = target.x;
      scroller.scrollTop = target.y;
      if (result.rescale) {
        clearTimeout(rescaleTimer);
        rescaleTimer = window.setTimeout(() => result.rescale?.(scale), RESCALE_DELAY);
      }
      followFit = Math.abs(to - fit) < 1e-3;
    },
    zoomAtCenter(factor) {
      control.commit(scale * factor, { x: scroller.clientWidth / 2, y: scroller.clientHeight / 2 });
    },
    fitNow() {
      const index = currentPage();
      fit = computeFit(index);
      // 세로는 지금 보던 자리를, 가로는 그 쪽의 왼쪽 끝(여백 포함)을 화면 왼쪽 위에 둔다
      control.commit(fit, { x: 0, y: 0 }, { x: pageStart(index).x, y: control.anchorAt({ x: 0, y: 0 }).y });
    },
    goTo(index) {
      const start = pageStart(index);
      fit = computeFit(index);
      // 직접 확대해서 보던 중이면 그 배율을 그대로 둔다
      control.commit(followFit ? fit : scale, { x: 0, y: 0 }, start);
      jumped = { page: index, top: scroller.scrollTop };
    },
    dispose() {
      clearTimeout(rescaleTimer);
      observer.disconnect();
    },
  };

  // 화면 회전이나 창 크기 변화
  let lastWidth = scroller.clientWidth;
  const observer = new ResizeObserver(() => {
    if (scroller.clientWidth === lastWidth) return;
    lastWidth = scroller.clientWidth;
    if (followFit) control.fitNow();
    else fit = computeFit(currentPage());
  });
  observer.observe(scroller);
  return control;
}
