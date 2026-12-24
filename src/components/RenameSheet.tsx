import { useEffect, useState, type FormEvent } from 'react';
import { interceptBack } from '@/app/back-button';
import { renameTo, splitName } from '@/app/copy-name';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { EditTextarea } from '@/screens/EditTextarea';

// 문서 이름을 바꾸는 창. name 이 null 이면 닫혀 있다
export function RenameSheet({ name, onSave, onClose }: {
  name: string | null;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const open = name !== null;
  useEffect(() => (open ? interceptBack(onClose) : undefined), [open, onClose]);
  return (
    <BottomSheet open={open} onClose={onClose}>
      {open && <RenameForm name={name} onSave={onSave} onClose={onClose} />}
    </BottomSheet>
  );
}

function RenameForm({ name, onSave, onClose }: { name: string; onSave: (name: string) => void; onClose: () => void }) {
  const { base, extension } = splitName(name);
  const [text, setText] = useState(base);
  const [error, setError] = useState<string | null>(null);

  const submit = (typed: string) => {
    if (typed === base) {
      onClose();
      return;
    }
    const next = renameTo(name, typed);
    if (next.kind === 'error') {
      setError(next.message);
      return;
    }
    onSave(next.name);
    onClose();
  };

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        submit(text);
      }}
      className="edit-form"
    >
      <DialogTitle className="text-xl font-semibold">이름 바꾸기</DialogTitle>
      <DialogDescription className="text-lg text-neutral-600">
        이 앱에 보이는 이름과 고쳐서 보내는 파일의 이름이 바뀌어요. 받은 원래 파일의 이름은 그대로예요.
      </DialogDescription>
      <EditTextarea
        label="새 이름"
        value={text}
        multiline={false}
        onChange={(next) => {
          setText(next);
          setError(null);
        }}
        onSubmit={submit}
      />
      {error ? (
        <p role="status" className="text-lg text-red-700">{error}</p>
      ) : (
        extension && <p role="status" className="text-lg text-neutral-600">이름 뒤의 {extension}는 저절로 붙어요</p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" onClick={onClose} className="h-14 text-xl">취소</Button>
        <Button type="submit" className="h-14 text-xl">바꾸기</Button>
      </div>
    </form>
  );
}
