import { ClipboardPaste, ExternalLink, Eye, EyeOff, KeyRound, Mic, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import type { AiChange, NamedSpot } from '@/ai/answer';
import { COMPANIES, type Company } from '@/ai/companies';
import { agree, aiSetup, checkAiKey, copiedKey, hasAgreed, listen, saveAiKey, type AiSetup } from '@/app/ai';
import { interceptBack } from '@/app/back-button';
import type { EditCore, EditMode } from '@/app/edit-store';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { EditTextarea } from './EditTextarea';

// AI 에게 부탁해서 고치는 화면 조각들. 상태는 형식별 고치기 스토어(EditCore)에 있다.

const title = 'text-xl font-semibold';

// AI 를 쓰려면 키를 넣고, 그 키의 회사로 글을 보내는 데 동의한다. 동의 창에 받는 회사를 적어야 해서 키가 먼저다
export type SetupStep =
  | { kind: 'key' | 'guide'; stored: Company | null } // stored 는 들어 있는 키의 회사
  | { kind: 'consent'; company: Company };

// 부탁하려는데 모자란 것이 있을 때 여는 자리
const missingStep = (setup: Exclude<AiSetup, { kind: 'ready' }>): SetupStep => (setup.kind === 'key' ? { kind: 'key', stored: null } : setup);

// "AI 설정"은 키가 있어도 키부터 보여 준다. 확인하고 바꾸거나 지우는 곳이다
export async function settingsStep(): Promise<SetupStep> {
  const setup = await aiSetup();
  return { kind: 'key', stored: setup.kind === 'key' ? null : setup.company };
}

// 키와 동의를 받는 창. step 이 null 이면 닫혀 있다. onReady 는 키와 동의를 모두 갖추고 닫힐 때 부른다
export function SetupSheet({ step, onStep, onReady }: { step: SetupStep | null; onStep: (step: SetupStep | null) => void; onReady?: () => void }) {
  // 안드로이드 뒤로 버튼과 창 밖 누르기. 키 만들기에서는 키 넣는 곳으로 돌아간다
  const back = () => onStep(step?.kind === 'guide' ? { ...step, kind: 'key' } : null);
  useEffect(() => (step ? interceptBack(back) : undefined));
  const close = () => onStep(null);
  const ready = () => {
    close();
    onReady?.();
  };
  return (
    <BottomSheet open={step !== null} onClose={back}>
      {step?.kind === 'key' && (
        <KeyForm
          stored={step.stored}
          onGuide={() => onStep({ ...step, kind: 'guide' })}
          onSaved={(company) => (hasAgreed(company) ? ready() : onStep({ kind: 'consent', company }))}
          onClose={close}
        />
      )}
      {step?.kind === 'guide' && <KeyGuide onBack={back} />}
      {step?.kind === 'consent' && <Consent company={step.company} onAgree={() => { agree(step.company); ready(); }} onClose={close} />}
    </BottomSheet>
  );
}

// 고치기 띠에 두는 버튼. 키나 동의가 없으면 먼저 받는다
export function AskAiButton({ core }: { core: EditCore }) {
  const [step, setStep] = useState<SetupStep | null>(null);
  const start = async () => {
    const setup = await aiSetup();
    if (setup.kind === 'ready') core.openAsk();
    else setStep(missingStep(setup));
  };
  return (
    <>
      <Button type="button" variant="outline" disabled={core.mode.kind !== 'pick'} onClick={() => void start()} className="h-14 w-full gap-2 border-2 border-violet-600 text-lg text-violet-800">
        <Sparkles className="size-6" />
        AI에게 말로 고치기
      </Button>
      <SetupSheet step={step} onStep={setStep} onReady={() => core.openAsk()} />
    </>
  );
}

// 부탁하던 중에 누른 자리를 부탁하는 글에 넣는다. 화면에는 칸 이름이 보이지 않아서, 외워 와서 적게 하지 않으려는 것이다
export function MentionButton({ core, place }: { core: Pick<EditCore, 'askDraft' | 'openAsk'>; place: string }) {
  if (!core.askDraft) return null;
  return (
    <Button type="button" variant="outline" onClick={() => core.openAsk(place)} className="h-14 w-full gap-2 border-2 border-violet-600 text-lg text-violet-800">
      <Sparkles className="size-6" />
      이 칸을 AI 부탁에 넣기
    </Button>
  );
}

// Play 정책: 무엇을 어디로 왜 보내는지 쓰는 자리에서 알리고, 눌러서 동의를 받기 전에는 보내지 않는다
function Consent({ company, onAgree, onClose }: { company: Company; onAgree: () => void; onClose: () => void }) {
  return (
    <>
      <DialogTitle className={title}>문서의 글을 AI 회사로 보내요</DialogTitle>
      <DialogDescription className="text-lg leading-relaxed text-neutral-800">
        이 앱은 말로 부탁한 곳을 찾아 고치려고, 열어 둔 문서의 글 전체와 부탁한 말을 {COMPANIES[company].receiver} 보내요.
        보내기를 누를 때만 보내요.
      </DialogDescription>
      <ul className="list-disc space-y-2 pl-6 text-lg leading-relaxed">
        <li>문서에 적힌 이름, 전화번호, 금액도 함께 가요.</li>
        <li>엑셀은 세율처럼 숫자가 든 수식도 함께 가요.</li>
        <li>파일과 그림, 화면에 보이지 않는 엑셀 칸은 보내지 않아요.</li>
        {company === 'upstage' && <li>글은 미국 등 다른 나라에 있는 서버에서 처리될 수 있어요.</li>}
        <li>밖으로 내보내면 안 되는 문서에는 쓰지 마세요.</li>
      </ul>
      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" onClick={onClose} className="h-14 text-xl">쓰지 않기</Button>
        <Button type="button" onClick={onAgree} className="h-14 text-xl">동의하고 쓰기</Button>
      </div>
    </>
  );
}

// 정확도가 가장 높은 OpenAI 를 먼저 보여 준다
const GUIDE: { company: Company; note: string }[] = [
  { company: 'openai', note: '가입할 때 전화번호 확인이 필요해요. 돈은 5달러부터 미리 넣고, 1년이 지나면 사라지며 돌려받지 못해요. 자동 충전이 켜져 있으니 꺼 주세요.' },
  { company: 'claude', note: '돈은 5달러부터 미리 넣고, 1년이 지나면 사라지며 돌려받지 못해요.' },
  { company: 'upstage', note: '돈을 미리 넣지 않고, 카드를 등록해 쓴 만큼 낼 수도 있어요.' },
];

function KeyGuide({ onBack }: { onBack: () => void }) {
  return (
    <>
      <DialogTitle className={title}>키 만들기</DialogTitle>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain text-lg leading-relaxed break-keep">
        <DialogDescription className="text-lg text-neutral-800">한 회사에서만 만들면 돼요. 가족이 대신 만들어 넣어도 돼요.</DialogDescription>
        <ol className="list-decimal pl-6">
          <li>회사 홈페이지에 가입해요.</li>
          <li>돈을 넣어요. ChatGPT나 Claude의 구독료와는 따로예요.</li>
          <li>키를 만들고 복사해요.</li>
          <li>돌아와서 “복사한 키 붙여넣기”를 눌러요.</li>
        </ol>
        {GUIDE.map(({ company, note }) => {
          const { name, keyPage, billingPage } = COMPANIES[company];
          return (
            <section key={company} className="space-y-3 rounded-xl border-2 border-neutral-300 p-4">
              <h3 className="text-xl font-semibold">{name}</h3>
              <PageLink href={keyPage}>{name} 키 만들기</PageLink>
              <p>{note}</p>
              <PageLink href={billingPage} variant="outline">{name}에 돈 넣기</PageLink>
            </section>
          );
        })}
      </div>
      <Button type="button" variant="outline" onClick={onBack} className="h-14 shrink-0 text-xl">돌아가서 키 넣기</Button>
    </>
  );
}

// 앱 바깥 주소는 Capacitor 가 휴대폰의 브라우저로 연다. 앱 화면은 그대로 남는다
function PageLink({ href, variant, children }: { href: string; variant?: 'outline'; children: ReactNode }) {
  return (
    <Button asChild variant={variant} className="h-14 w-full gap-2 text-lg">
      <a href={href} target="_blank" rel="noreferrer">
        {children}
        <ExternalLink className="size-5" />
      </a>
    </Button>
  );
}

type KeyStep =
  | { kind: 'typing'; note: string | null; good?: boolean }
  | { kind: 'checking' }
  | { kind: 'saved'; company: Company; note: string };

function KeyForm({ stored, onGuide, onSaved, onClose }: {
  stored: Company | null; // 들어 있는 키의 회사
  onGuide: () => void;
  onSaved: (company: Company) => void;
  onClose: () => void;
}) {
  const [key, setKey] = useState('');
  const [shown, setShown] = useState(false);
  const [step, setStep] = useState<KeyStep>({ kind: 'typing', note: null });
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);
  const checking = step.kind === 'checking';
  const check = async (job: () => Promise<KeyStep>) => {
    setStep({ kind: 'checking' });
    setStep(await job().catch((e: unknown): KeyStep => ({ kind: 'typing', note: e instanceof Error ? e.message : String(e) })));
  };

  // 넣기 전에 확인해서, 잘못 붙여 넣은 키가 쓰던 키를 덮지 않게 한다
  const submit = (value: string) => check(async () => {
    const typed = value.replace(/\s/g, '');
    const result = await checkAiKey(typed);
    if (result.kind === 'notKey') return { kind: 'typing', note: 'AI 키가 아니에요. sk- 나 up_ 로 시작하는 키를 통째로 붙여 넣어 주세요.' };
    if (result.kind === 'wrong') return { kind: 'typing', note: `적은 키를 넣지 않았어요. ${result.why}${stored ? ' 들어 있던 키는 그대로 있어요.' : ''}` };
    // 확인하는 동안 창을 닫았으면 넣지 않는다
    if (!open.current) return { kind: 'typing', note: null };
    await saveAiKey(typed);
    const { name } = COMPANIES[result.company];
    return {
      kind: 'saved',
      company: result.company,
      note: result.kind === 'right' ? `맞는 ${name} 키예요. 넣어 두었어요.` : `${name} 키를 넣어 두었지만 확인하지 못했어요. ${result.why}`,
    };
  });
  const paste = async () => {
    const copied = await copiedKey().catch(() => undefined);
    if (!open.current) return;
    if (!copied) {
      setStep({ kind: 'typing', note: '복사한 글이 AI 키가 아니에요. sk- 나 up_ 로 시작하는 키를 복사한 뒤 다시 눌러 주세요.' });
      return;
    }
    setKey(copied);
    await submit(copied);
  };
  // 입력칸에 다른 키가 적혀 있을 수도 있으므로 어느 키 이야기인지 밝힌다
  const checkStored = () => check(async () => {
    const result = await checkAiKey();
    if (result.kind === 'right') return { kind: 'typing', note: '들어 있는 키는 맞는 키예요.', good: true };
    if (result.kind === 'notKey') return { kind: 'typing', note: '들어 있는 키를 읽지 못했어요. 키를 다시 넣어 주세요.' };
    return { kind: 'typing', note: `${result.kind === 'wrong' ? '들어 있는 키는 쓸 수 없어요.' : '들어 있는 키를 확인하지 못했어요.'} ${result.why}` };
  });
  const remove = () => check(async () => {
    await saveAiKey('');
    onClose();
    return { kind: 'typing', note: null };
  });

  if (step.kind === 'saved') {
    return (
      <>
        <DialogTitle className={title}>AI 설정</DialogTitle>
        <DialogDescription role="status" className="text-xl leading-relaxed text-neutral-900">{step.note}</DialogDescription>
        <Button type="button" onClick={() => onSaved(step.company)} className="h-14 w-full text-xl">확인</Button>
      </>
    );
  }

  const field = {
    'aria-label': 'API 키',
    placeholder: 'sk-... 또는 up_...',
    autoComplete: 'off',
    value: key,
    disabled: checking,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setKey(e.target.value);
      setStep({ kind: 'typing', note: null });
    },
  };
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void submit(key);
      }}
      className="edit-form"
    >
      <DialogTitle className={title}>AI 설정</DialogTitle>
      <DialogDescription className="text-lg leading-relaxed text-neutral-600">
        {stored
          ? <><strong className="text-neutral-900">{COMPANIES[stored].name} 키가 들어 있어요.</strong> 바꾸려면 새 키를 넣으세요.</>
          : 'AI로 고치려면 키가 필요해요. 쓴 만큼 키 주인에게 돈이 나가요.'}
        {' '}OpenAI, Claude, Upstage 키를 모두 쓸 수 있고, 어느 회사 키인지는 앱이 알아봐요.
        키는 이 휴대폰에만 잠가서 보관하고, 맞는 키인지 그 회사에 물어봐요.
      </DialogDescription>
      <Button type="button" variant="outline" disabled={checking} onClick={() => void paste()} className="h-14 w-full gap-2 border-2 border-violet-600 text-lg text-violet-800">
        <ClipboardPaste className="size-6" />
        복사한 키 붙여넣기
      </Button>
      <Button type="button" variant="outline" disabled={checking} onClick={onGuide} className="h-14 w-full gap-2 text-lg">
        <KeyRound className="size-6" />
        키 만들기
      </Button>
      {shown
        ? <textarea {...field} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="field-sizing-content min-h-16 w-full shrink-0 resize-none rounded-xl border-2 border-neutral-400 px-4 py-3 font-mono text-xl break-all outline-none focus:border-blue-600" />
        : <input {...field} type="password" className="h-16 w-full rounded-xl border-2 border-neutral-400 px-4 text-2xl outline-none focus:border-blue-600" />}
      <Button type="button" variant="ghost" onClick={() => setShown(!shown)} className="h-12 self-start gap-2 text-lg">
        {shown ? <EyeOff className="size-6" /> : <Eye className="size-6" />}
        {shown ? '키 가리기' : '키 보기'}
      </Button>
      {checking && <p role="status" className="text-lg text-neutral-700">맞는 키인지 확인하고 있어요…</p>}
      {step.kind === 'typing' && step.note && (
        <p role="status" className={`text-lg ${step.good ? 'text-green-800' : 'text-red-700'}`}>{step.note}</p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" onClick={onClose} className="h-14 text-xl">닫기</Button>
        <Button type="submit" disabled={checking} className="h-14 text-xl">키 넣기</Button>
      </div>
      {stored && (
        <div className="space-y-2 border-t pt-3">
          <Button type="button" variant="outline" disabled={checking} onClick={() => void checkStored()} className="h-14 w-full text-lg">
            들어 있는 키 확인하기
          </Button>
          <Button type="button" variant="ghost" disabled={checking} onClick={() => void remove()} className="h-12 w-full text-lg text-red-700">
            들어 있는 키 지우기
          </Button>
        </div>
      )}
    </form>
  );
}

// 부탁 적기, 기다리기, 바뀔 곳 확인
export function AiDialog({ core }: { core: EditCore }) {
  const { mode } = core;
  const asking = mode.kind === 'ask' || mode.kind === 'asking';
  // 기다리는 동안 창 밖을 잘못 눌러도 그만두지 않는다. 그만두기 버튼과 뒤로 버튼으로만 그만둔다
  return (
    <BottomSheet open={asking || mode.kind === 'review'} onClose={mode.kind === 'asking' ? () => {} : core.requestLeave}>
      {asking && <AskForm core={core} mode={mode} />}
      {mode.kind === 'review' && <Review core={core} mode={mode} />}
    </BottomSheet>
  );
}

function AskForm({ core, mode }: { core: EditCore; mode: Extract<EditMode<unknown>, { kind: 'ask' | 'asking' }> }) {
  const text = mode.request;
  const [micError, setMicError] = useState<string | null>(null);
  const [step, setStep] = useState<SetupStep | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const waiting = mode.kind === 'asking';
  const message = micError ?? (mode.kind === 'ask' ? mode.message : null);
  // 창이 닫힐 때마다 다시 읽는다. AI 설정에서 다른 회사의 키로 바꾸거나 지웠을 수 있다
  useEffect(() => {
    if (!step) void aiSetup().then((setup) => setCompany(setup.kind === 'key' ? null : setup.company));
  }, [step]);
  const send = async (value: string) => {
    setMicError(null);
    const setup = await aiSetup();
    if (setup.kind === 'ready') void core.sendAsk(value);
    else setStep(missingStep(setup));
  };
  // 키가 틀렸다는 답을 받으면 그 글 바로 아래에, 아니면 맨 아래에 둔다
  const settings = (
    <Button type="button" variant="outline" onClick={() => void settingsStep().then(setStep)} className="h-14 w-full gap-2 text-lg">
      <KeyRound className="size-6" />
      AI 설정 열기
    </Button>
  );

  return (
    <>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void send(text);
        }}
        className="edit-form"
      >
        <DialogTitle className={title}>AI에게 말로 고치기</DialogTitle>
        <DialogDescription className="text-lg text-neutral-600">예: 볼트 수량을 200개로 바꿔 줘</DialogDescription>
        {message && <p role="status" className="rounded-xl bg-amber-50 p-4 text-xl leading-relaxed whitespace-pre-wrap">{message}</p>}
        {mode.kind === 'ask' && mode.needsKey && settings}
        {waiting ? (
          <p role="status" className="flex items-center gap-3 rounded-xl bg-neutral-100 p-4 text-xl">
            <span className="size-7 shrink-0 animate-spin rounded-full border-4 border-neutral-300 border-t-neutral-800" />
            바꿀 곳을 찾고 있어요…
          </p>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setMicError(null);
                // 되물은 말에 답할 때는 앞에 한 말 뒤에 붙인다
                listen().then((heard) => heard && core.typeAsk(`${text.trim()} ${heard}`.trim()), (e: unknown) => setMicError(e instanceof Error ? e.message : String(e)));
              }}
              className="h-16 w-full gap-2 text-xl"
            >
              <Mic className="size-7" />
              눌러서 말하기
            </Button>
            <EditTextarea label="부탁할 말" value={text} multiline={false} focus={false} onChange={core.typeAsk} onSubmit={(value) => void send(value)} />
      
    </>
      )}
      <p className="min-h-6 text-base text-neutral-600">{company && `보내기를 누르면 이 문서의 글이 ${COMPANIES[company].name}로 가요.`}</p>
      {waiting ? (
        <Button type="button" variant="outline" onClick={core.backToAsk} className="h-14 w-full text-xl">그만두기</Button>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="outline" onClick={core.close} className="h-14 text-xl">닫기</Button>
          <Button type="submit" disabled={!text.trim()} className="h-14 text-xl">보내기</Button>
        </div>
      )}
      {mode.kind === 'ask' && !mode.needsKey && settings}
    </form>
    {/* 부탁하는 form 안에 두면 키 넣기의 submit 이 올라와 부탁까지 보낸다 */}
    <SetupSheet step={step} onStep={setStep} />
    </>
  );
}

// 말하지 않은 곳이 바뀌는 것을 막는 마지막 자리. 바뀔 곳을 빠짐없이 보여 준다
function Review({ core, mode }: { core: EditCore; mode: Extract<EditMode<unknown>, { kind: 'review' }> }) {
  const { changes, leftOut, sameName, request } = mode;
  const [withLeftOut, setWithLeftOut] = useState(false);
  const count = changes.length + (withLeftOut ? leftOut.length : 0);
  const missing = leftOut.length + sameName.length;
  const missingRef = useRef<HTMLDivElement>(null);
  return (
    <>
      <DialogTitle className={title}>
        <strong className="tabular-nums">{count}</strong>곳을 이렇게 바꿀까요?
      </DialogTitle>
      <DialogDescription className="text-lg text-neutral-600">“{request}”</DialogDescription>
      {/* 바뀔 곳이 셋만 넘어도 아래 알림이 화면 밖에 있다. 못 보고 바꾸지 않게 목록 밖에 둔다 */}
      {missing > 0 && (
        <Button type="button" variant="outline" onClick={() => missingRef.current?.scrollIntoView({ block: 'start' })} className="h-12 shrink-0 border-amber-300 bg-amber-50 text-lg">
          빠졌을 수 있는 칸 {missing}곳 보기
        </Button>
      )}
      <div className="min-h-32 space-y-4 overflow-y-auto overscroll-contain">
        <ChangeList label="바뀔 곳" changes={changes} />
        <div ref={missingRef} className="space-y-4 empty:hidden">
          {leftOut.length > 0 && (
            <div className="space-y-3 rounded-xl bg-amber-50 p-4">
              <label className="flex items-start gap-3 text-lg">
                <input type="checkbox" checked={withLeftOut} onChange={(e) => setWithLeftOut(e.target.checked)} className="mt-1 size-6 shrink-0" />
                이름과 값이 같은 칸이 {leftOut.length}곳 더 있어요. 함께 바꾸기
              </label>
              <ChangeList label="더 있는 칸" changes={leftOut} />
            </div>
          )}
          {sameName.length > 0 && (
            <div className="space-y-3 rounded-xl bg-neutral-100 p-4">
              <p className="text-lg break-keep">
                이름은 같은데 값이 다른 칸이 {sameName.length}곳 더 있어요. 이 칸은 바꾸지 않아요. 빠졌으면 다시 말해 주세요.
              </p>
              <SpotList label="이름만 같은 칸" spots={sameName} />
            </div>
          )}
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-2 gap-3">
        <Button type="button" variant="outline" onClick={core.backToAsk} className="h-14 text-xl">다시 말하기</Button>
        <Button type="button" onClick={() => void core.acceptReview(withLeftOut)} className="h-14 text-xl">{count}곳 바꾸기</Button>
      </div>
    </>
  );
}

function ChangeList({ label, changes }: { label: string; changes: AiChange<unknown>[] }) {
  return (
    <ul aria-label={label} className="divide-y rounded-xl border bg-white">
      {changes.map((c) => (
        <li key={c.id} className="space-y-1 px-4 py-3">
          {(c.label || c.place) && (
            <p className="flex flex-wrap items-baseline gap-x-3 text-lg">
              {c.label && <strong className="font-semibold">{c.label}</strong>}
              <span className="text-base text-neutral-600">{c.place}</span>
            </p>
          )}
          <p className="text-lg break-words whitespace-pre-wrap text-neutral-600">
            <span className="mr-2 text-base">지금</span>{c.shown.before || '(비어 있음)'}
          </p>
          <p className="text-xl font-semibold break-words whitespace-pre-wrap text-blue-800">
            <span className="mr-2 text-base font-normal">바꾼 뒤</span>{c.shown.after || '(지움)'}
          </p>
          {c.warning && <p className="text-lg text-red-700">{c.warning}</p>}
        </li>
      ))}
    </ul>
  );
}

// 바꾸지 않는 칸. 어느 칸이고 지금 값이 무엇인지만 보여 준다
function SpotList({ label, spots }: { label: string; spots: NamedSpot[] }) {
  return (
    <ul aria-label={label} className="divide-y rounded-xl border bg-white text-lg">
      {spots.map((s) => (
        <li key={s.id} className="space-y-1 px-4 py-3">
          <p className="flex flex-wrap items-baseline gap-x-3">
            <strong className="font-semibold">{s.label}</strong>
            <span className="text-neutral-600">{s.place}</span>
          </p>
          <p className="break-words whitespace-pre-wrap text-neutral-600">
            <span className="mr-2">지금</span>{s.shown || '(비어 있음)'}
          </p>
        </li>
      ))}
    </ul>
  );
}
