import { FolderOpen } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { ACCEPT } from '@/formats/labels';

// 휴대폰의 파일 선택 창을 연다. 다른 앱의 "열기" 목록에 이 앱이 안 보일 때 쓰는 길이다.
export function OpenFileButton({ onFile }: { onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button type="button" onClick={() => input.current?.click()} className="h-16 w-full gap-3 rounded-2xl text-xl">
        <FolderOpen className="size-7" />
        파일 열기
      </Button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // 같은 파일을 다시 골라도 열리게 한다
          if (file) onFile(file);
        }}
      />
    </>
  );
}
