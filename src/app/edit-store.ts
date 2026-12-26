import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { checkAnswer, writePrompt, type AiChange, type NamedSpot } from '../ai/answer.ts';
import type { Outline } from '../ai/outline.ts';
import { AiKeyError, askAi, localToday } from './ai';
import { sendName } from './copy-name';
import { shareDocument } from './incoming';
import { useDocStore, type OpenDoc } from './store';

// 문서 고치기 화면의 상태. 편집 모드, 고친 목록, 마지막 결과를 한 곳에 둔다.
// 형식(엑셀 칸, 한글과 워드 문단)마다 다른 것은 EditSpec 의 읽기, 적용, 사본 형식뿐이고 흐름은 같다.
// 안드로이드 뒤로 버튼도 이 상태를 보고 나가기 확인 창을 띄운다.

export type EditResult = { bytes: Uint8Array; changed: readonly unknown[] };

// 형식별 엔진 연결. Place 는 누른 자리, Target 은 그 자리에서 읽은 고칠 대상이다
export type EditSpec<Place, Target, Edit, Result extends EditResult> = {
  extension: string; // 사본 확장자
  mime: string; // 사본을 보낼 때의 형식
  read: (bytes: Uint8Array, place: Place) => Promise<Target | null>; // 고칠 곳이 없으면 null
  apply: (original: Uint8Array, edits: Edit[]) => Promise<Result>; // 원본에 edits 전체를 다시 적용(멱등)
  outline: (bytes: Uint8Array) => Promise<Outline<Edit>>; // AI 에게 보낼 글
};

// 부탁 적는 창의 내용. message 는 AI 가 되물은 말이나 오류다
export type AskDraft = { request: string; message: string | null; needsKey: boolean };

// AI 흐름은 ask(부탁 적기) -> asking(답 기다리기) -> review(바뀔 곳 확인) 다. 확인을 받기 전에는 문서가 바뀌지 않는다
export type EditMode<Target, Edit = unknown> =
  | { kind: 'off' } // 보기만
  | { kind: 'pick' } // 바꿀 곳 고르기
  | { kind: 'target'; target: Target } // 고른 곳 하나를 고치는 창
  | ({ kind: 'ask' } & AskDraft)
  | { kind: 'asking'; request: string }
  | { kind: 'review'; request: string; changes: AiChange<Edit>[]; leftOut: AiChange<Edit>[]; sameName: NamedSpot[] }
  | { kind: 'working'; message: string } // 계산이나 저장 중. 다른 버튼은 막는다
  | { kind: 'leave'; back: 'off' | 'pick' }; // 나가기 확인 창. back 은 "계속 고치기"로 돌아갈 모드

type Session = {
  docId: string;
  original: Uint8Array; // 고치기는 항상 이 원본에서 다시 시작한다
  keepCopy: boolean; // 저장한 사본과 고치다 만 내용을 최근 문서에 남길지. 개발용 샘플은 남기지 않는다
};

// 형식과 상관없이 뷰어, 아래 띠, 나가기 창, 뒤로 버튼이 쓰는 부분
export type EditCore = {
  session: Session | null;
  steps: readonly unknown[]; // 고친 순서. 한 번에 바꾼 것이 한 묶음이고, 되돌리기는 묶음 하나를 되돌린다
  result: EditResult | null; // steps 가 있을 때 마지막 결과
  savedSteps: readonly unknown[]; // 마지막으로 저장해서 보낸 때의 steps
  mode: EditMode<unknown>;
  askDraft: AskDraft | null; // 부탁 적는 창을 닫을 때 남긴 글. 문서에서 칸을 보고 와도 이어 쓰고, 바꾸고 나면 비운다
  notice: string | null; // 아래 띠에 보여 줄 안내나 오류
  begin: (doc: OpenDoc) => void;
  end: () => void;
  toggle: () => void;
  close: () => void; // 고치는 창이나 부탁하는 창을 닫는다
  undo: () => Promise<void>;
  saveAndShare: () => Promise<void>;
  openAsk: (mention?: string) => void; // mention 은 적던 글 뒤에 붙일 자리 이름("견적 B2 칸")이다
  typeAsk: (request: string) => void;
  sendAsk: (request: string) => Promise<void>;
  backToAsk: () => void; // 기다리기를 그만두거나, 바뀔 곳을 보고 다시 말하기
  acceptReview: (withLeftOut: boolean) => Promise<void>;
  requestLeave: () => void;
  stay: () => void;
  leave: () => void;
};

export type EditState<Place, Target, Edit, Result extends EditResult> = Omit<EditCore, 'steps' | 'result' | 'savedSteps' | 'mode'> & {
  steps: Edit[][];
  result: Result | null;
  savedSteps: Edit[][];
  mode: EditMode<Target, Edit>;
  open: (place: Place) => Promise<void>;
  apply: (edit: Edit) => Promise<void>;
};

export const hasUnsavedEdits = (s: Pick<EditCore, 'steps' | 'savedSteps'>) =>
  s.steps.length > 0 && s.steps !== s.savedSteps;

// 화면에 그릴 바이트. 고친 것이 있으면 마지막 결과다
export const currentBytes = (s: Pick<EditCore, 'session' | 'result'>) => s.result?.bytes ?? s.session?.original;

// 고치다 만 내용은 바꿀 때마다 최근 문서에 보관한다. 다른 문서가 열리거나 앱이 꺼져도 다시 열면 이어진다.
// 계산하는 동안 다른 문서로 바뀌었을 수 있어서 지금 상태가 아니라 넘겨받은 session 에 보관한다
const keepDraft = (session: Session, steps: readonly unknown[]) =>
  session.keepCopy ? useDocStore.getState().keepDraft(session.docId, steps.length > 0 ? steps : null) : Promise.resolve();

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createEditStore<Place, Target, Edit, Result extends EditResult>(
  spec: EditSpec<Place, Target, Edit, Result>,
): UseBoundStore<StoreApi<EditState<Place, Target, Edit, Result>>> {
  type State = EditState<Place, Target, Edit, Result>;
  const idle: Pick<State, 'session' | 'steps' | 'result' | 'savedSteps' | 'mode' | 'askDraft' | 'notice'> = {
    session: null, steps: [], result: null, savedSteps: [], mode: { kind: 'off' }, askDraft: null, notice: null,
  };

  return create<State>()((setState, getState) => {
    // 오래 걸리는 일. 끝났을 때 다른 문서로 바뀌었으면 결과를 버린다
    async function run(label: string, task: (session: Session) => Promise<Partial<State>>) {
      const session = getState().session;
      if (!session || getState().mode.kind === 'working') return;
      setState({ mode: { kind: 'working', message: label }, notice: null });
      let next: Partial<State>;
      try {
        next = { mode: { kind: 'pick' }, ...(await task(session)) };
      } catch (e) {
        next = { mode: { kind: 'pick' }, notice: `하지 못했어요: ${message(e)}` };
      }
      if (getState().session === session) setState(next);
    }

    const addStep = (step: Edit[], done: Partial<State> = {}) => run('바꾸는 중…', async (session) => {
      const steps = [...getState().steps, step];
      const result = await spec.apply(session.original, steps.flat());
      await keepDraft(session, steps);
      return { steps, result, ...done };
    });

    return {
      ...idle,

      // 뷰어가 문서를 열 때마다 새로 시작한다. 같은 문서를 다시 열어도 앞서 버린 고침이 살아나지 않는다
      begin(doc) {
        setState({
          ...idle,
          session: { docId: doc.id, original: doc.bytes, keepCopy: doc.source !== 'sample' },
        });
        // 같은 형식의 같은 원본에서 이 스토어가 보관한 목록이다
        // 1.7 앞 버전은 묶지 않고 하나씩 보관했다
        const draft = doc.draft as (Edit | Edit[])[] | undefined;
        if (!draft) return;
        const steps = draft.map((step) => (Array.isArray(step) ? step : [step]));
        void run('고치던 내용을 불러오는 중…', async (session) => {
          try {
            return { steps, result: await spec.apply(session.original, steps.flat()), notice: '지난번에 고치던 내용을 이어서 열었어요' };
          } catch (e) {
            return { notice: `고치던 내용을 불러오지 못했어요: ${message(e)}` };
          }
        });
      },

      // 뷰어를 닫으면 원본과 결과 바이트를 놓는다
      end() {
        setState(idle);
      },

      toggle() {
        const { mode } = getState();
        if (mode.kind === 'off') setState({ mode: { kind: 'pick' }, notice: null });
        else if (mode.kind === 'pick') setState({ mode: { kind: 'off' } });
      },

      async open(place) {
        const s = getState();
        const bytes = currentBytes(s);
        if (s.mode.kind !== 'pick' || !bytes) return;
        try {
          const target = await spec.read(bytes, place);
          if (target && getState().mode.kind === 'pick' && getState().session === s.session) {
            setState({ mode: { kind: 'target', target }, notice: null });
          }
        } catch (e) {
          setState({ notice: `고칠 곳을 읽지 못했어요: ${message(e)}` });
        }
      },

      close() {
        const { mode } = getState();
        if (mode.kind === 'target') setState({ mode: { kind: 'pick' } });
        else if (mode.kind === 'ask') {
          const { request, message, needsKey } = mode;
          const typed = request.trim() !== '';
          setState({
            mode: { kind: 'pick' },
            askDraft: typed ? { request, message, needsKey } : null,
            notice: typed ? '적던 부탁은 그대로 있어요. AI 버튼을 누르면 이어서 쓸 수 있어요' : null,
          });
        }
      },

      async apply(edit) {
        if (getState().mode.kind === 'target') await addStep([edit]);
      },

      async undo() {
        const { steps } = getState();
        if (steps.length === 0) return;
        const next = steps.slice(0, -1);
        await run('되돌리는 중…', async (session) => {
          const result = next.length ? await spec.apply(session.original, next.flat()) : null;
          await keepDraft(session, next);
          return { steps: next, result };
        });
      },

      async saveAndShare() {
        const { result, steps } = getState();
        const doc = useDocStore.getState().doc;
        if (!result || !doc) return;
        await run('저장하는 중…', async (session) => {
          const name = sendName(doc, spec.extension);
          if (session.keepCopy) await useDocStore.getState().addRecentCopy({ name, bytes: result.bytes, renamed: doc.renamed });
          await shareDocument(name, result.bytes, spec.mime);
          await keepDraft(session, []);
          return { savedSteps: steps, notice: `저장했어요: ${name}` };
        });
      },

      openAsk(mention) {
        const { mode, askDraft } = getState();
        if (mode.kind !== 'pick' && mode.kind !== 'target') return;
        const draft = askDraft ?? { request: '', message: null, needsKey: false };
        const request = mention ? `${draft.request.trim()} ${mention}`.trim() : draft.request;
        setState({ mode: { kind: 'ask', ...draft, request }, notice: null });
      },

      typeAsk(request) {
        const { mode } = getState();
        if (mode.kind === 'ask') setState({ mode: { ...mode, request } });
      },

      async sendAsk(request) {
        const s = getState();
        const bytes = currentBytes(s);
        if (s.mode.kind !== 'ask' || !bytes || !request.trim()) return;
        const asking: State['mode'] = { kind: 'asking', request };
        setState({ mode: asking });
        let next: State['mode'];
        try {
          const outline = await spec.outline(bytes);
          const checked = await checkAnswer(await askAi(writePrompt(outline, request, localToday())), outline);
          if (checked.kind === 'changes') next = { ...checked, kind: 'review', request };
          else {
            const message = checked.kind === 'question' ? checked.message
              : `AI의 답을 쓸 수 없어서 바꾸지 않았어요. ${[...new Set(checked.problems.map((p) => p.reason))].join(', ')}.`;
            next = { kind: 'ask', request, message, needsKey: false };
          }
        } catch (e) {
          next = { kind: 'ask', request, message: message(e), needsKey: e instanceof AiKeyError };
        }
        // 그사이 그만두었거나 문서를 닫았으면 답을 버린다
        if (getState().mode === asking) setState({ mode: next });
      },

      backToAsk() {
        const { mode } = getState();
        if (mode.kind === 'asking' || mode.kind === 'review') {
          setState({ mode: { kind: 'ask', request: mode.request, message: null, needsKey: false } });
        }
      },

      async acceptReview(withLeftOut) {
        const { mode } = getState();
        if (mode.kind !== 'review') return;
        // 바꾸지 못하면 부탁한 말을 다시 쓸 수 있게 남긴다
        setState({ askDraft: { request: mode.request, message: null, needsKey: false } });
        await addStep([...mode.changes, ...(withLeftOut ? mode.leftOut : [])].map((c) => c.edit), { askDraft: null });
      },

      requestLeave() {
        const s = getState();
        if (s.mode.kind === 'working' || s.mode.kind === 'leave') return;
        // 고치는 창이 열려 있으면 창만 닫는다
        if (s.mode.kind === 'target' || s.mode.kind === 'ask') {
          s.close();
          return;
        }
        if (s.mode.kind === 'asking' || s.mode.kind === 'review') {
          getState().backToAsk();
          return;
        }
        if (hasUnsavedEdits(s)) setState({ mode: { kind: 'leave', back: s.mode.kind } });
        else getState().leave();
      },

      stay() {
        const { mode } = getState();
        if (mode.kind === 'leave') setState({ mode: { kind: mode.back } });
      },

      leave() {
        const { session, steps } = getState();
        if (session && steps.length > 0) void keepDraft(session, []);
        setState({ mode: { kind: 'off' } });
        useDocStore.getState().closeDocument();
      },
    };
  });
}
