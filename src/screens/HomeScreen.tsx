import { Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useDocStore } from '@/app/store';
import { OpenFileButton } from '@/components/OpenFileButton';
import { PrivacySheet } from '@/components/PrivacySheet';
import { RecentList } from '@/components/RecentList';
import { Button } from '@/components/ui/button';
import { SampleList } from '@/dev/SampleList';
import { settingsStep, SetupSheet, type SetupStep } from './AiUi';

export function HomeScreen() {
  const recents = useDocStore((s) => s.recents);
  const error = useDocStore((s) => s.notice);
  const { openDocument, openRecent, loadRecents, removeRecent, renameDocument, setNotice: setError } = useDocStore.getState();

  const [aiStep, setAiStep] = useState<SetupStep | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const closePrivacy = useCallback(() => setPrivacyOpen(false), []);

  useEffect(() => {
    void loadRecents();
  }, [loadRecents]);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  return (
    <div className="min-h-dvh bg-neutral-100">
      <div className="mx-auto max-w-2xl space-y-6 p-4 pt-8">
        <header className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-3xl font-bold">문서 보기</h1>
            <Button type="button" variant="outline" onClick={() => void settingsStep().then(setAiStep)} className="h-12 gap-2 px-4 text-lg">
              <Sparkles className="size-5 text-violet-700" />
              AI 설정
            </Button>
          </div>
          <p className="text-lg text-neutral-600">한글, 워드, 엑셀, PPT, PDF, HTML 파일을 볼 수 있어요</p>
        </header>

        <OpenFileButton
          onFile={async (file) => {
            setError(null);
            const bytes = new Uint8Array(await file.arrayBuffer());
            await openDocument({ name: file.name, bytes, source: 'picker' }).catch(fail);
          }}
        />
        {error && <p className="rounded-xl bg-red-50 p-4 text-lg text-red-700">{error}</p>}

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">최근에 본 문서</h2>
          <RecentList
            items={recents}
            onOpen={(id) => {
              setError(null);
              openRecent(id).catch(fail);
            }}
            onRename={(id, name) => void renameDocument(id, name)}
            onRemove={(id) => void removeRecent(id)}
          />
        </section>

        <footer className="flex justify-center border-t pt-4">
          <Button type="button" variant="ghost" onClick={() => setPrivacyOpen(true)} className="h-12 px-4 text-lg text-neutral-700">개인정보 안내</Button>
        </footer>
        <SetupSheet step={aiStep} onStep={setAiStep} />
        <PrivacySheet open={privacyOpen} onClose={closePrivacy} />

        {import.meta.env.DEV && (
          <SampleList onOpen={(name, bytes) => void openDocument({ name, bytes, source: 'sample' }).catch(fail)} />
        )}
      </div>
    </div>
  );
}
