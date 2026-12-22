# 고친 .docx 를 PC 워드(COM)로 열어 본다. tools/check-docx-edit.mjs --out 이 쓴 폴더를 받는다.
# 파일마다 열림 여부, 쪽 수, 넣은 글자와 글자별 서식(<이름>.expect.json)이 맞는지를 한 줄 JSON 으로 낸다.
# 읽기 전용으로 열고 복구(OpenAndRepair)를 꺼서, 깨진 파일은 고치지 않고 error 로 나온다. 문서 글자는 출력하지 않는다.
# 메시지 창이 떠서 멈출 수 있으므로 한 파일씩 시간 제한을 둔다. 끝낼 때는 이 스크립트가 띄운 WINWORD 만 끝낸다.
# 사용: powershell -File tools/check-docx-word.ps1 -Dir <폴더> [-TimeoutSec 60]
param([Parameter(Mandatory)][string]$Dir, [int]$TimeoutSec = 60)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

# 자동화로 뜬 WINWORD 의 PID. 사용자가 직접 연 워드는 명령줄에 -Embedding 이 없다
function Get-AutomationWord {
  @(Get-CimInstance Win32_Process -Filter "Name='WINWORD.EXE'" | Where-Object { $_.CommandLine -match '-Embedding' } | ForEach-Object { [int]$_.ProcessId })
}

$failed = 0
foreach ($file in Get-ChildItem $Dir -Filter *.docx) {
  $before = Get-AutomationWord
  $job = Start-Job -ArgumentList $file.FullName -ScriptBlock {
    param([string]$path)
    $r = [ordered]@{ file = [IO.Path]::GetFileName($path); open = $false }
    $word = New-Object -ComObject Word.Application
    try {
      $word.Visible = $false
      $word.DisplayAlerts = 0
      $word.AutomationSecurity = 3 # 매크로 끄기
      $m = [Type]::Missing
      # 차례대로 ConfirmConversions 끔, ReadOnly 켬, AddToRecentFiles 끔, 가짜 암호, OpenAndRepair 끔, NoEncodingDialog 켬
      $doc = $word.Documents.Open($path, $false, $true, $false, 'x', $m, $false, 'x', $m, $m, $m, $false, $false, $true)
      $r.open = $true
      $r.paragraphs = $doc.Paragraphs.Count
      $r.pages = $doc.ComputeStatistics(2)
      $expectPath = [IO.Path]::ChangeExtension($path, '.expect.json')
      if (Test-Path $expectPath) {
        # PowerShell 5.1 의 ConvertFrom-Json 은 배열을 한 덩어리로 넘기므로 풀어서 센다
        $expect = @((Get-Content $expectPath -Raw -Encoding UTF8 | ConvertFrom-Json) | ForEach-Object { $_ })
        # 워드는 강제 줄 나눔을 세로 탭(11), 문단 끝을 CR 로 준다
        $text = $doc.Content.Text.Replace([string][char]11, "`n")
        $r.expected = $expect.Count
        $r.found = @($expect | Where-Object { $text.Contains($_.text) }).Count
        # fonts 는 글자마다 "13B"(13pt 굵게), "11"(11pt) 이다
        $withFonts = @($expect | Where-Object { $_.fonts })
        $r.fontsExpected = $withFonts.Count
        $r.fontsOk = @($withFonts | Where-Object {
          $range = $doc.Content
          if (-not $range.Find.Execute($_.text)) { return $false }
          $got = @(foreach ($c in $range.Characters) { "$($c.Font.Size)$(if ($c.Font.Bold) { 'B' })" })
          ($got -join ',') -eq (@($_.fonts) -join ',')
        }).Count
      }
      $doc.Close([ref]0)
    } catch {
      $r.error = $_.Exception.Message
    } finally {
      # 숨은 워드에 사용자가 그사이 문서를 열었으면 끝내지 않고 보여 준다
      if ($word.Documents.Count -eq 0) { $word.Quit([ref]0) } else { $word.Visible = $true }
    }
    $r | ConvertTo-Json -Compress
  }
  if (Wait-Job $job -Timeout $TimeoutSec) {
    $line = Receive-Job $job
  } else {
    $line = [ordered]@{ file = $file.Name; open = $false; error = "$TimeoutSec 초 안에 끝나지 않음(메시지 창이 떴을 수 있음)" } | ConvertTo-Json -Compress
    Get-AutomationWord | Where-Object { $before -notcontains $_ } | ForEach-Object { Stop-Process -Id $_ -Force }
    Stop-Job $job
  }
  Remove-Job $job -Force
  $line
  $result = $line | ConvertFrom-Json
  if ($result.error -or $result.found -ne $result.expected -or $result.fontsOk -ne $result.fontsExpected) { $failed++ }
}
"실패 $failed"
exit [int]($failed -gt 0)
