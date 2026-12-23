import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { ParaForEdit } from '@/engines/para-edit';
import { EditTextarea } from './EditTextarea';
import { EDIT_FORM, MARK_COLORS, Swatch } from './EditUi';

// 문단 고치기(한글, 워드)가 같이 쓰는 화면 조각들. EditSheet 안에 넣는다.

const title = <DialogTitle className="text-xl font-semibold">고칠 글</DialogTitle>;

// 누른 문단 하나를 고치는 창 안쪽. 고칠 수 없는 문단이면 까닭을 알려 준다. blocked 는 글자 말고 다른 것이 든 문단의 안내다
export function ParaEditor({ para, blocked, onSubmit, onClose }: {
  para: ParaForEdit;
  blocked: string;
  onSubmit: (text: string) => void;
  onClose: () => void;
}) {
  if (para.editable) return <ParaForm original={para.text} onSubmit={onSubmit} onCancel={onClose} />;
  return (
    <BlockedNotice onClose={onClose}>
      {para.reason === 'read-only' ? '이 문서는 보낸 곳에서 고치지 못하게 잠가 두었어요.' : blocked}
    </BlockedNotice>
  );
}

function ParaForm({ original, onSubmit, onCancel }: {
  original: string;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(original);

  const finish = (value: string) => {
    if (value === original) onCancel();
    else onSubmit(value);
  };

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        finish(text);
      }}
      className={EDIT_FORM}
    >
      {title}
      <DialogDescription className="text-lg text-neutral-600">글자를 고치고 바꾸기를 누르세요</DialogDescription>
      <EditTextarea label="고칠 글" value={text} multiline={false} onChange={setText} onSubmit={finish} />
      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" onClick={onCancel} className="h-14 text-xl">
          취소
        </Button>
        <Button type="submit" className="h-14 text-xl">
          바꾸기
        </Button>
      </div>
    </form>
  );
}

// 고칠 수 없는 글을 눌렀을 때의 안내
export function BlockedNotice({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <>
      {title}
      <DialogDescription className="text-xl leading-relaxed text-neutral-800">{children}</DialogDescription>
      <Button type="button" onClick={onClose} className="h-14 text-xl">
        확인
      </Button>
    </>
  );
}

// 아래 띠의 고친 문단 수
export function ChangedCount({ count }: { count: number }) {
  return (
    <p className="flex flex-wrap items-center gap-x-4 text-lg">
      <span>
        고친 곳 <strong className="tabular-nums">{count}</strong>개
      </span>
      {count > 0 && <span className="text-base text-neutral-600"><Swatch color={MARK_COLORS.changed} />고친 곳</span>}
    </p>
  );
}
