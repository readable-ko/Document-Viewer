# 고친 .hwp 를 PC 한컴(COM)으로 열어 본다. tools/check-hwp-edit.mjs --out 이 쓴 폴더를 받는다.
# 파일마다 열림 여부, 쪽 수, 넣은 글자(<이름>.expect.json)가 모두 있는지를 한 줄 JSON 으로 낸다.
# -Pdf 를 주면 한컴이 그린 PDF 도 같은 폴더에 쓴다(서식 눈 확인용). 문서 글자는 출력하지 않는다.
# 복구 확인 창 같은 메시지 창이 뜨면 숨긴 창에서 멈추므로, 한 파일씩 시간 제한을 두고 부른다.
# 사용: powershell -File tools/check-hwp-hancom.ps1 -Dir <폴더> [-Pdf]
param([Parameter(Mandatory)][string]$Dir, [switch]$Pdf)
$ErrorActionPreference = 'Stop'

foreach ($file in Get-ChildItem $Dir -Filter *.hwp) {
  $job = Start-Job -ArgumentList @($file.FullName, $Pdf.IsPresent) -ScriptBlock {
    param([string]$path, [bool]$pdf)
    $r = [ordered]@{ file = [IO.Path]::GetFileName($path) }
    $hwp = New-Object -ComObject HWPFrame.HwpObject
    try {
      $hwp.RegisterModule('FilePathCheckDLL', 'FilePathCheckerModule') | Out-Null
      $hwp.XHwpWindows.Item(0).Visible = $false
      $r.open = $hwp.Open($path, 'HWP', 'forceopen:false')
      $r.pages = $hwp.PageCount
      # 한컴 TEXT 저장은 BOM 없이 CP949 와 UTF-16 이 섞여 나올 수 있어 여러 인코딩으로 읽는다
      $txt = [IO.Path]::ChangeExtension($path, '.hancom.txt')
      $hwp.SaveAs($txt, 'TEXT', '') | Out-Null
      $raw = [IO.File]::ReadAllBytes($txt)
      Remove-Item $txt
      $text = (@([Text.Encoding]::Unicode, [Text.Encoding]::UTF8, [Text.Encoding]::GetEncoding(949)) | ForEach-Object { $_.GetString($raw) }) -join '|'
      $expectPath = [IO.Path]::ChangeExtension($path, '.expect.json')
      if (Test-Path $expectPath) {
        # PowerShell 5.1 의 ConvertFrom-Json 은 배열을 한 덩어리로 넘기므로 풀어서 센다
        $expect = @((Get-Content $expectPath -Raw -Encoding UTF8 | ConvertFrom-Json) | ForEach-Object { $_ })
        $r.expected = $expect.Count
        $r.found = @($expect | Where-Object { $text.Contains($_) }).Count
      }
      if ($pdf) { $r.pdf = $hwp.SaveAs([IO.Path]::ChangeExtension($path, '.hancom.pdf'), 'PDF', '') }
    } catch {
      $r.error = $_.Exception.Message
    } finally {
      $hwp.Clear(1)
      $hwp.Quit()
    }
    $r | ConvertTo-Json -Compress
  }
  if (Wait-Job $job -Timeout 90) {
    Receive-Job $job
  } else {
    [ordered]@{ file = $file.Name; error = '90초 안에 끝나지 않음(메시지 창이 떴을 수 있음)' } | ConvertTo-Json -Compress
    Stop-Job $job
  }
  Remove-Job $job -Force
}
