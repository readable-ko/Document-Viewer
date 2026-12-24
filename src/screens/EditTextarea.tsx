import { useEffect, useRef } from 'react';
import { typedText } from '@/app/para-input';

// 이보다 긴 글은 창을 열 때 자판을 띄우지 않는다. 넓은 화면으로 먼저 읽고 고칠 자리를 누르게 하려는 것이다
const LONG_TEXT = 60;

// 칸과 문단을 고치는 입력칸. 글만큼 커지다가 화면이 모자라면 입력칸 안에서 스크롤한다.
// Enter 는 multiline 이면 줄을 바꾸고, 아니면 다 고친 것으로 보고 onSubmit 을 부른다
export function EditTextarea({ label, value, multiline, focus = true, onChange, onSubmit }: {
  label: string;
  value: string;
  multiline: boolean;
  focus?: boolean; // false 면 창을 열 때 자판을 띄우지 않는다
  onChange: (text: string) => void;
  onSubmit: (text: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // textarea 는 처음에 커서가 맨 앞에 있다. 바로 지우거나 이어 쓸 수 있게 끝으로 옮긴다
  useEffect(() => {
    const el = ref.current;
    if (el && document.activeElement === el) el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  return (
    <textarea
      ref={ref}
      // 처음 열 때의 글 길이로 정해진다. 치는 동안 길어져도 바뀌지 않는다
      autoFocus={focus && value.length <= LONG_TEXT}
      aria-label={label}
      enterKeyHint={multiline ? 'enter' : 'done'}
      rows={1}
      value={value}
      onChange={(e) => {
        if (multiline) {
          onChange(e.target.value);
          return;
        }
        // 조합 중에 누른 Enter 는 줄바꿈으로 들어온다. 그 줄바꿈은 지우고 바꾸기로 본다
        const typed = typedText(value, e.target.value);
        onChange(typed.text);
        if (typed.submit) onSubmit(typed.text);
      }}
      onKeyDown={(e) => {
        // 한글 조합 중의 Enter 는 글자를 확정하는 키라서 여기서는 바꾸기로 보지 않는다
        if (!multiline && e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onSubmit(value);
        }
      }}
      className="field-sizing-content min-h-16 w-full resize-none overscroll-contain rounded-xl border-2 border-neutral-400 px-4 py-3 text-2xl leading-snug outline-none focus:border-blue-600"
    />
  );
}
