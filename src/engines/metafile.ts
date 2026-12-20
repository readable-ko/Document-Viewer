// 브라우저가 그리지 못하는 EMF/WMF 그림(data:image/x-emf 등)을 SVG로 바꿔 끼운다.
// Office 문서 렌더러들이 메타파일을 그대로 <img>에 넣기 때문에 렌더 뒤에 한 번 훑는다.

const METAFILE_SRC = /^data:image\/(x-emf|emf|x-wmf|wmf);base64,/i;

function decodeBase64(data: string): Uint8Array {
  const bin = atob(data);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export type MetafileFit =
  | 'natural' // SVG 원래 비율
  | 'stretch'; // 놓인 틀에 꽉 채움. PowerPoint 그림 틀이 이렇게 그린다

export async function replaceMetafileImages(
  root: HTMLElement,
  fit: MetafileFit,
): Promise<{ converted: HTMLImageElement[]; failed: number }> {
  const imgs = [...root.querySelectorAll('img')].filter((img) => METAFILE_SRC.test(img.getAttribute('src') ?? ''));
  if (imgs.length === 0) return { converted: [], failed: 0 };
  // 변환기는 크므로 메타파일이 있을 때만 불러온다
  const { convertMetafileToSvg } = await import('emf-converter');
  const converted: HTMLImageElement[] = [];
  let failed = 0;
  for (const [i, img] of imgs.entries()) {
    const src = img.getAttribute('src') ?? '';
    try {
      let svg = await convertMetafileToSvg(decodeBase64(src.replace(METAFILE_SRC, '')), {
        includeSize: fit === 'natural',
        idPrefix: `mf${i}-`,
      });
      if (!svg) throw new Error('변환 결과 없음');
      // 틀 비율과 그림 비율이 달라도 틀에 맞춰 늘린다
      if (fit === 'stretch') svg = svg.replace(/<svg\b/, '<svg preserveAspectRatio="none"');
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      converted.push(img);
    } catch {
      img.alt = '그림을 표시할 수 없음';
      img.classList.add('metafile-failed');
      failed++;
    }
  }
  return { converted, failed };
}
