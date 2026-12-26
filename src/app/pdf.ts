import { Capacitor, registerPlugin } from '@capacitor/core';
import { callFakeNative } from '@/lib/native-web';
import type { DocFormat } from '@/formats/detect';
import { openPrintRoot } from '@/viewer/print-root';

// 보고 있는 문서를 PDF 로 만든다. 앱 화면을 안드로이드의 인쇄 기능으로 파일에 쓴다. 네이티브 쪽은 PdfPlugin.java

type PdfPlugin = {
  // 지금 화면을 인쇄 모양으로 파일에 쓴다. 바로 쓰지 못하는 휴대폰에서는 안드로이드의 인쇄 창을 띄우고, 닫히면 path 없이 끝난다
  make(options: { name: string; width: number; height: number }): Promise<{ path?: string; canSave?: boolean }>;
  save(): Promise<void>; // 마지막으로 만든 것을 다운로드 폴더에 넣는다
  share(): Promise<void>; // 마지막으로 만든 것을 다른 앱으로 보낸다
};

const browser = <T>(method: string, options: object = {}) => callFakeNative<T>('pdf', method, options, '휴대폰 앱에서만 PDF를 만들 수 있어요');
const Pdf = registerPlugin<PdfPlugin>('Pdf', {
  web: {
    make: (options: object) => browser('make', options),
    save: () => browser('save'),
    share: () => browser('share'),
  },
});

const FORMATS: DocFormat[] = ['hwp', 'hwpx', 'docx'];
export const canMakePdf = (format: DocFormat | null) => format !== null && FORMATS.includes(format);

export type MadePdf = { name: string; bytes: Uint8Array; canSave: boolean };

// 인쇄 창으로 넘어갔으면 null. 그때는 저장도 그 창에서 끝난다
export async function makePdf(name: string, pages: HTMLElement[]): Promise<MadePdf | null> {
  const root = await openPrintRoot(pages);
  let made: Awaited<ReturnType<PdfPlugin['make']>>;
  try {
    made = await Pdf.make({ name, ...root.paper });
  } finally {
    root.remove();
  }
  if (!made.path) return null;
  const res = await fetch(Capacitor.convertFileSrc(made.path), { cache: 'no-store' });
  if (!res.ok) throw new Error(`만든 파일을 읽지 못했어요 (${res.status})`);
  return { name, bytes: new Uint8Array(await res.arrayBuffer()), canSave: !!made.canSave };
}

export const savePdf = () => Pdf.save();
export const sharePdf = () => Pdf.share();
