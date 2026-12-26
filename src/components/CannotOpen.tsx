import { isAppInstaller, type DocFormat } from '@/formats/detect';
import { isLocked } from '@/formats/locked';

// 옛 형식은 다시 받을 때 말할 새 형식 이름까지 알려 준다
const OLD_FORMATS: Partial<Record<DocFormat, { name: string; next: string }>> = {
  doc: { name: '옛 워드 파일', next: '.docx' },
  ppt: { name: '옛 PPT 파일', next: '.pptx' },
};

function explain(bytes: Uint8Array, format: DocFormat | null): { title: string; help: string; showDetail?: boolean } {
  const old = format && OLD_FORMATS[format];
  if (old) {
    return {
      title: `${old.name}은 볼 수 없어요`,
      help: `한컴오피스 뷰어나 Microsoft 앱에서 열어 보세요. 보낸 분께 ${old.next} 파일로 다시 받아도 돼요.`,
    };
  }
  if (isLocked(bytes)) {
    return { title: '암호가 걸린 문서예요', help: '이 앱에서는 암호를 넣을 수 없어요. 보낸 분께 암호를 푼 파일로 다시 받아 주세요.' };
  }
  if (!format && isAppInstaller(bytes)) {
    return { title: '문서가 아니라 앱 설치 파일이에요', help: '청첩장이나 부고, 택배 문자로 받았다면 설치하지 말고 지우세요. 개인정보를 빼내는 가짜 앱일 수 있어요.' };
  }
  if (!format) return { title: '이 파일은 볼 수 없어요', help: '한글, 워드, 엑셀, PPT, PDF, HTML 파일만 볼 수 있어요.' };
  return { title: '이 문서를 열 수 없어요', help: '파일이 깨졌을 수 있어요. 보낸 분께 다시 받아 보세요.', showDetail: true };
}

// 문서를 열지 못했을 때의 안내. 까닭과 다음에 할 일을 적는다. detail 은 까닭을 모를 때만 보이는 오류 원문이다
export function CannotOpen({ bytes, format, detail }: { bytes: Uint8Array; format: DocFormat | null; detail?: string }) {
  const { title, help, showDetail } = explain(bytes, format);
  return (
    <div className="grid size-full place-items-center bg-neutral-100 p-6 text-center">
      <div className="max-w-md space-y-4">
        <p className="text-2xl font-semibold text-balance">{title}</p>
        <p className="text-xl text-pretty break-keep text-neutral-700">{help}</p>
        {showDetail && detail && <p className="text-sm break-all text-neutral-500">{detail}</p>}
      </div>
    </div>
  );
}
