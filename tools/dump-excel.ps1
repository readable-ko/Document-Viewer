# 설치된 Excel 로 엑셀 파일을 열어 "XML 스프레드시트 2003"으로 내보낸다. 값, 수식, 서식, 인쇄 설정이 모두 글로 나와서
# 원본 .xls 와 앱이 만든 xlsx 사본을 비교할 수 있다(tools/check-xls.ts 가 부른다).
# 깨진 파일은 Excel 이 고쳐 열지 않고 오류를 낸다. 그래서 열리기만 해도 사본이 온전하다는 뜻이다.
# 사용: powershell -File tools/dump-excel.ps1 -List <"입력|출력" 이 한 줄씩 든 파일> [-Pdf]
param([Parameter(Mandatory = $true)][string]$List, [switch]$Pdf)
$excel = New-Object -ComObject Excel.Application
$excel.DisplayAlerts = $false
$excel.AskToUpdateLinks = $false
$excel.EnableEvents = $false
$excel.AutomationSecurity = 3
try {
  foreach ($line in Get-Content $List -Encoding UTF8) {
    $in, $out = $line -split '\|'
    try {
      $wb = $excel.Workbooks.Open($in, 0, $true)
      if ($Pdf) { $wb.ExportAsFixedFormat(0, "$out.pdf") }
      $wb.SaveAs($out, 46)
      $wb.Close($false)
      'ok'
    } catch { "fail $($_.Exception.Message)" }
  }
} finally { $excel.Quit() }
