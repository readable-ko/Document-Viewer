# 한글 문단 고치기 시험용 .hwp 를 PC 한컴(COM)으로 만든다. 거래처 문서는 쓰지 않는다.
# 실행: powershell -File tools/make-hwp-fixture.ps1
# 만드는 파일(src/engines/testdata/):
#   hwp-form.hwp   문단 0 제목(16pt 굵게), 문단 1 표(2행 2열: 글자 칸, 빈 칸, 서식 섞인 칸, 수식이 든 칸),
#                  문단 2~3 본문, 문단 4 수식이 든 본문
#   hwp-locked.hwp 같은 내용의 배포용(읽기 전용) 문서
# 한컴은 문서 요약에 지은이와 마지막 저장한 사람(이 PC 사용자 이름)을 적는다. 저장한 뒤 지운다.
param([string]$OutDir = (Join-Path $PSScriptRoot '..\src\engines\testdata'))
$ErrorActionPreference = 'Stop'
$OutDir = (New-Item -ItemType Directory -Force $OutDir).FullName

function Set-CharShape($hwp, [int]$pt, [bool]$bold) {
  $cs = $hwp.HParameterSet.HCharShape
  $hwp.HAction.GetDefault('CharShape', $cs.HSet) | Out-Null
  $cs.Height = $pt * 100
  $cs.Bold = [int]$bold
  $hwp.HAction.Execute('CharShape', $cs.HSet) | Out-Null
}

function Add-Text($hwp, [string]$text) {
  $it = $hwp.HParameterSet.HInsertText
  $hwp.HAction.GetDefault('InsertText', $it.HSet) | Out-Null
  $it.Text = $text
  $hwp.HAction.Execute('InsertText', $it.HSet) | Out-Null
}

# 글자처럼 취급하는 수식을 넣고 커서를 수식 뒤로 옮긴다
function Add-Equation($hwp) {
  $eq = $hwp.HParameterSet.HEqEdit
  $hwp.HAction.GetDefault('EquationCreate', $eq.HSet) | Out-Null
  $eq.string = 'a+b'
  $eq.TreatAsChar = 1
  $hwp.HAction.Execute('EquationCreate', $eq.HSet) | Out-Null
  $hwp.Run('Cancel') | Out-Null
  $hwp.Run('MoveLineEnd') | Out-Null
}

function New-FormDocument($hwp) {
  # 문단 0: 제목
  Set-CharShape $hwp 16 $true
  Add-Text $hwp '물품 신청서'
  $hwp.Run('BreakPara') | Out-Null
  Set-CharShape $hwp 11 $false

  # 문단 1: 2행 2열 표
  $tc = $hwp.HParameterSet.HTableCreation
  $hwp.HAction.GetDefault('TableCreate', $tc.HSet) | Out-Null
  $tc.Rows = 2
  $tc.Cols = 2
  $tc.WidthType = 2
  $tc.HeightType = 0
  $hwp.HAction.Execute('TableCreate', $tc.HSet) | Out-Null
  # (0,0) 글자 칸, (0,1) 빈 칸
  Add-Text $hwp '성 명'
  $hwp.Run('TableRightCell') | Out-Null
  $hwp.Run('TableLowerCell') | Out-Null
  # (1,1) 글자처럼 취급하는 수식이 든 칸
  Add-Text $hwp '합계 '
  Add-Equation $hwp
  Add-Text $hwp ' 원'
  $hwp.Run('TableLeftCell') | Out-Null
  # (1,0) 서식 섞인 칸: 13pt 굵게 + 11pt
  Set-CharShape $hwp 13 $true
  Add-Text $hwp '1지망'
  Set-CharShape $hwp 11 $false
  Add-Text $hwp '(지역)'
  $hwp.MovePos(3, 0, 0) | Out-Null

  # 표 뒤 본문 문단 둘
  Add-Text $hwp '□ 기타 사항(간략히 작성)'
  $hwp.Run('BreakPara') | Out-Null
  Add-Text $hwp '위와 같이 신청합니다.'
  $hwp.Run('BreakPara') | Out-Null

  # 글자처럼 취급하는 수식이 든 문단
  Add-Text $hwp '합계: '
  Add-Equation $hwp
  Add-Text $hwp ' 원'
}

# 문서 요약의 사용자 이름(UTF-16)을 같은 길이의 x 로 덮는다. 길이가 같아 파일 구조는 그대로다
function Clear-UserName([string]$path) {
  $name = [Text.Encoding]::Unicode.GetBytes($env:USERNAME)
  $mask = [Text.Encoding]::Unicode.GetBytes('x' * $env:USERNAME.Length)
  $bytes = [IO.File]::ReadAllBytes($path)
  $count = 0
  for ($i = 0; $i -le $bytes.Length - $name.Length; $i++) {
    $j = 0
    while ($j -lt $name.Length -and $bytes[$i + $j] -eq $name[$j]) { $j++ }
    if ($j -eq $name.Length) {
      [Array]::Copy($mask, 0, $bytes, $i, $mask.Length)
      $count++
    }
  }
  [IO.File]::WriteAllBytes($path, $bytes)
  "사용자 이름 $count 곳 지움: $path"
}

$hwp = New-Object -ComObject HWPFrame.HwpObject
try {
  $hwp.RegisterModule('FilePathCheckDLL', 'FilePathCheckerModule') | Out-Null
  $hwp.XHwpWindows.Item(0).Visible = $false
  New-FormDocument $hwp
  $form = Join-Path $OutDir 'hwp-form.hwp'
  if (-not $hwp.SaveAs($form, 'HWP', '')) { throw "저장 실패: $form" }

  # 배포용 설정은 지금 열린 파일을 그 자리에서 다시 쓴다. 그래서 먼저 다른 이름으로 저장한다.
  # 암호는 한 번 쓰고 버린다(풀 일이 없다). 설정할 때 뜨는 확인 메시지는 "예"로 넘긴다
  $locked = Join-Path $OutDir 'hwp-locked.hwp'
  if (-not $hwp.SaveAs($locked, 'HWP', '')) { throw "저장 실패: $locked" }
  $hwp.SetMessageBoxMode(0x00010000 -bor 0x00001000 -bor 0x00000010 -bor 0x00000001) | Out-Null
  $fs = $hwp.HParameterSet.HFileSetSecurity
  $hwp.HAction.GetDefault('FileSetSecurity', $fs.HSet) | Out-Null
  $fs.Password = [guid]::NewGuid().ToString('N')
  $fs.NoPrint = 0
  $fs.NoCopy = 1
  if (-not $hwp.HAction.Execute('FileSetSecurity', $fs.HSet)) { throw '배포용 설정 실패' }
} finally {
  $hwp.Clear(1)
  $hwp.Quit()
}
Clear-UserName $form
Clear-UserName $locked
