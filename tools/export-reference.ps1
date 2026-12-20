# 설치된 Microsoft Office로 샘플 문서를 기준 PDF로 내보낸다. 렌더러 결과와 눈으로 비교하기 위한 정답지다.
# 사용: powershell -File tools/export-reference.ps1 -OutDir <출력 폴더>
# Word는 이 PC에서 숨은 대화상자로 멈춘 적이 있어 -IncludeWord 를 줄 때만 쓴다.
param([Parameter(Mandatory = $true)][string]$OutDir, [switch]$IncludeWord)

$config = Get-Content (Join-Path $PSScriptRoot '..\samples.local.json') -Raw -Encoding UTF8 | ConvertFrom-Json
New-Item -ItemType Directory -Force $OutDir | Out-Null

$excel = $null; $ppt = $null; $word = $null
try {
  foreach ($name in $config.files) {
    $src = Join-Path $config.dir $name
    $dst = Join-Path $OutDir ([IO.Path]::GetFileNameWithoutExtension($name) + '.ref.pdf')
    $ext = [IO.Path]::GetExtension($name).ToLower()
    if ($ext -in '.xlsx', '.xls') {
      if (-not $excel) { $excel = New-Object -ComObject Excel.Application; $excel.DisplayAlerts = $false; $excel.AskToUpdateLinks = $false }
      $wb = $excel.Workbooks.Open($src, 0, $true)
      $wb.ExportAsFixedFormat(0, $dst)
      $wb.Close($false)
    } elseif ($ext -eq '.pptx') {
      if (-not $ppt) { $ppt = New-Object -ComObject PowerPoint.Application }
      $p = $ppt.Presentations.Open($src, $true, $false, $false)
      $p.SaveAs($dst, 32)
      $p.Close()
    } elseif ($ext -eq '.docx' -and $IncludeWord) {
      if (-not $word) { $word = New-Object -ComObject Word.Application; $word.Visible = $false }
      $d = $word.Documents.Open($src, $false, $true)
      $d.ExportAsFixedFormat($dst, 17)
      $d.Close($false)
    } else { continue }
    "ok  $name"
  }
} finally {
  if ($excel) { $excel.Quit() }
  if ($ppt) { $ppt.Quit() }
  if ($word) { $word.Quit() }
}
