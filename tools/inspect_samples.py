# 샘플 문서의 형식과 구조 정보만 뽑는다. 본문 텍스트는 출력하지 않는다.
import collections
import re
import sys
import zipfile
from pathlib import Path


def sig(b: bytes) -> str:
  if b.startswith(b"%PDF"):
    return "PDF"
  if b.startswith(b"PK\x03\x04"):
    return "ZIP"
  if b.startswith(b"\xd0\xcf\x11\xe0"):
    return "OLE2"
  return b[:8].hex()


def inspect_zip(p: Path) -> dict:
  z = zipfile.ZipFile(p)
  names = z.namelist()
  info: dict = {}
  read = lambda n: z.read(n).decode("utf-8", "ignore")
  exts = collections.Counter(Path(n).suffix.lower() for n in names if "/media/" in n)
  info["media"] = dict(exts)
  if "xl/workbook.xml" in names:
    info["kind"] = "xlsx"
    wb = read("xl/workbook.xml")
    info["sheets"] = len(re.findall(r"<sheet ", wb))
    sheets = [n for n in names if re.match(r"xl/worksheets/sheet\d+\.xml", n)]
    merged = formulas = rows = 0
    for s in sheets:
      x = read(s)
      merged += len(re.findall(r"<mergeCell ", x))
      formulas += len(re.findall(r"<f[ >]", x))
      rows += len(re.findall(r"<row ", x))
    info.update(merged=merged, formulas=formulas, rows=rows)
    st = read("xl/styles.xml") if "xl/styles.xml" in names else ""
    m = re.search(r'<cellXfs count="(\d+)"', st)
    info["cellXfs"] = int(m.group(1)) if m else None
    info["charts"] = len([n for n in names if n.startswith("xl/charts/chart")])
    info["drawings"] = len([n for n in names if n.startswith("xl/drawings/drawing")])
    info["externalLinks"] = len([n for n in names if n.startswith("xl/externalLinks/")])
    info["vba"] = "xl/vbaProject.bin" in names
    info["printAreas"] = len(re.findall(r"_xlnm.Print_Area", wb))
  elif "ppt/presentation.xml" in names:
    info["kind"] = "pptx"
    pres = read("ppt/presentation.xml")
    m = re.search(r'<p:sldSz cx="(\d+)" cy="(\d+)"', pres)
    info["slideSize"] = f"{int(m.group(1)) / 914400:.2f}x{int(m.group(2)) / 914400:.2f}in" if m else None
    slides = [n for n in names if re.match(r"ppt/slides/slide\d+\.xml", n)]
    info["slides"] = len(slides)
    tables = groups = pics = shapes = 0
    fonts: collections.Counter = collections.Counter()
    for s in slides:
      x = read(s)
      tables += len(re.findall(r"<a:tbl>", x))
      groups += len(re.findall(r"<p:grpSp>", x))
      pics += len(re.findall(r"<p:pic>", x))
      shapes += len(re.findall(r"<p:sp>", x))
      fonts.update(re.findall(r'<a:(?:ea|latin) typeface="([^"]+)"', x))
    info.update(tables=tables, groups=groups, pics=pics, shapes=shapes)
    info["fonts"] = dict(fonts.most_common(8))
    info["charts"] = len([n for n in names if n.startswith("ppt/charts/chart")])
    info["smartart"] = len([n for n in names if n.startswith("ppt/diagrams/data")])
    info["oleEmbeds"] = len([n for n in names if n.startswith("ppt/embeddings/")])
  elif "word/document.xml" in names:
    info["kind"] = "docx"
  elif "Contents/content.hpf" in names or any(n.startswith("Contents/") for n in names):
    info["kind"] = "hwpx"
  return info


def inspect_ole(p: Path, b: bytes) -> dict:
  info: dict = {}
  i = b.find(b"HWP Document File")
  if i >= 0:
    ver = b[i + 32:i + 36]
    flags = int.from_bytes(b[i + 36:i + 40], "little")
    info["kind"] = "hwp5"
    info["version"] = f"{ver[3]}.{ver[2]}.{ver[1]}.{ver[0]}"
    info["compressed"] = bool(flags & 1)
    info["encrypted"] = bool(flags & 2)
    info["distribution"] = bool(flags & 4)
    return info
  if "Workbook".encode("utf-16-le") in b:
    info["kind"] = "xls (BIFF8, Excel 97-2003)"
  elif "Book".encode("utf-16-le") in b:
    info["kind"] = "xls (BIFF5 이하)"
  elif "WordDocument".encode("utf-16-le") in b:
    info["kind"] = "doc"
  elif "PowerPoint Document".encode("utf-16-le") in b:
    info["kind"] = "ppt"
  return info


def inspect_pdf(p: Path) -> dict:
  from pypdf import PdfReader
  r = PdfReader(str(p))
  info: dict = {"encrypted": r.is_encrypted}
  info["pages"] = len(r.pages)
  info["version"] = r.pdf_header
  fields = r.get_fields() or {}
  info["formFields"] = len(fields)
  info["sigFields"] = sum(1 for f in fields.values() if f.get("/FT") == "/Sig")
  sizes = collections.Counter()
  embedded = notembedded = 0
  text_pages = 0
  images = 0
  for pg in r.pages:
    w, h = float(pg.mediabox.width), float(pg.mediabox.height)
    sizes[f"{w:.0f}x{h:.0f}pt"] += 1
    res = pg.get("/Resources") or {}
    fonts = res.get("/Font") or {}
    for f in fonts.values():
      fo = f.get_object()
      desc = fo.get("/FontDescriptor")
      if desc is None and "/DescendantFonts" in fo:
        desc = fo["/DescendantFonts"][0].get_object().get("/FontDescriptor")
      if desc is not None:
        d = desc.get_object()
        if any(k in d for k in ("/FontFile", "/FontFile2", "/FontFile3")):
          embedded += 1
        else:
          notembedded += 1
    xo = res.get("/XObject") or {}
    images += sum(1 for x in xo.values() if x.get_object().get("/Subtype") == "/Image")
    try:
      if (pg.extract_text() or "").strip():
        text_pages += 1
    except Exception:
      pass
  info.update(pageSizes=dict(sizes), fontsEmbedded=embedded, fontsNotEmbedded=notembedded,
              images=images, pagesWithText=text_pages)
  return info


for arg in sys.argv[1:]:
  p = Path(arg)
  b = p.read_bytes()
  s = sig(b)
  try:
    if s == "ZIP":
      d = inspect_zip(p)
    elif s == "OLE2":
      d = inspect_ole(p, b)
    elif s == "PDF":
      d = inspect_pdf(p)
    else:
      d = {}
  except Exception as e:  # 분석 실패도 결과로 남긴다
    d = {"error": repr(e)}
  print(f"{p.name} | {p.suffix} | {len(b) // 1024}KB | sig={s} | {d}")
