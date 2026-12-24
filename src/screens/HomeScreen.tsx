import { useEffect } from 'react';
import { useDocStore } from '@/app/store';
import { OpenFileButton } from '@/components/OpenFileButton';
import { RecentList } from '@/components/RecentList';
import { SampleList } from '@/dev/SampleList';

export function HomeScreen() {
  const recents = useDocStore((s) => s.recents);
  const error = useDocStore((s) => s.notice);
  const { openDocument, openRecent, loadRecents, removeRecent, renameDocument, setNotice: setError } = useDocStore.getState();

  useEffect(() => {
    void loadRecents();
  }, [loadRecents]);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  return (
    <div className="min-h-dvh bg-neutral-100">
      <div className="mx-auto max-w-2xl space-y-6 p-4 pt-8">
        <header className="space-y-1">
          <h1 className="text-3xl font-bold">문서 보기</h1>
          <p className="text-lg text-neutral-600">한글, 워드, 엑셀, PPT, PDF 파일을 볼 수 있어요</p>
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

        {import.meta.env.DEV && (
          <SampleList onOpen={(name, bytes) => void openDocument({ name, bytes, source: 'sample' }).catch(fail)} />
        )}
      </div>
    </div>
  );
}
