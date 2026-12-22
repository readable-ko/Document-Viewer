// 문단 입력 칸(한글, 워드)에 새로 들어온 줄바꿈을 다룬다.
// 원래 문단에 있던 줄바꿈(강제 줄 나눔)은 두고, 새로 친 Enter 는 "다 고쳤음"으로, 붙여 넣은 여러 줄은 공백으로 잇는다.
// 휴대폰 키보드는 한글을 조합하는 중에 Enter 를 누르면 keydown 대신 줄바꿈 입력으로 보낼 수 있어서 입력 값에서 거른다
export function typedText(prev: string, next: string): { text: string; submit: boolean } {
  let start = 0;
  while (start < prev.length && start < next.length && prev[start] === next[start]) start++;
  let end = 0;
  while (end < prev.length - start && end < next.length - start && prev[prev.length - 1 - end] === next[next.length - 1 - end]) end++;
  const inserted = next.slice(start, next.length - end);
  if (!/[\r\n]/.test(inserted)) return { text: next, submit: false };
  const enter = /^[^\r\n]*\r?\n$/.test(inserted);
  const cleaned = enter ? inserted.replace(/\r?\n$/, '') : inserted.replace(/\r?\n/g, ' ');
  return { text: next.slice(0, start) + cleaned + next.slice(next.length - end), submit: enter };
}
