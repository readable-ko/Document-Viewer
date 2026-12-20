import { useEffect, useState } from 'react';

// 개발 서버 전용. samples.local.json에 적힌 거래처 샘플을 연다. 앱 빌드에는 들어가지 않는다.
export function SampleList({ onOpen }: { onOpen: (name: string, bytes: Uint8Array) => void }) {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    fetch('/__samples/list')
      .then((r) => (r.ok ? (r.json() as Promise<string[]>) : []))
      .then(setNames)
      .catch(() => setNames([]));
  }, []);
  if (names.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold text-neutral-500">개발용 샘플 (저장 안 함)</h2>
      <div className="flex flex-wrap gap-2" data-testid="samples">
        {names.map((name, i) => (
          <button
            key={name}
            type="button"
            className="rounded-lg border bg-white px-3 py-1.5 text-sm"
            onClick={async () => {
              const res = await fetch(`/__samples/file/${i}`);
              if (res.ok) onOpen(name, new Uint8Array(await res.arrayBuffer()));
            }}
          >
            {name}
          </button>
        ))}
      </div>
    </section>
  );
}
