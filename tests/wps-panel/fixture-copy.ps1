# Only operate on a fresh, separate presentation. Never use the active deck.
$ErrorActionPreference='Stop'
$root=Join-Path $env:TEMP ('HakurouCopy-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($root)
Write-Output $root
git -C $root init -q -b main
if($LASTEXITCODE){throw 'git init failed'}
$path=Join-Path $root 'Copy.pptx'
function Record($message){
  git -C $root -c core.hooksPath=NUL add -- Copy.pptx
  if($LASTEXITCODE){throw 'git add failed'}
  git -C $root -c core.hooksPath=NUL -c user.name=Hakurou -c user.email=qa@example.invalid commit -q -m $message
  if($LASTEXITCODE){throw 'git commit failed'}
}
$p=New-Object -ComObject KWPP.Application
$deck=$null
try{
  $deck=$p.Presentations.Add(0)
  $logo=(Resolve-Path (Join-Path $PSScriptRoot '..\..\src-tauri\icons\128x128.png')).Path
  for($i=1;$i -le 13;$i++){
    $s=$deck.Slides.Add($i,12)
    $heading=$s.Shapes.AddTextbox(1,54,38,620,60)
    $heading.TextFrame.TextRange.Text="Time alignment   /   $i"
    $heading.TextFrame.TextRange.Font.Size=31
    $heading.TextFrame.TextRange.Font.Bold=-1
    $heading.TextFrame.TextRange.Font.Color.RGB=0x59351D
    $null=$s.Shapes.AddPicture($logo,0,-1,688,38,56,56)
    foreach($n in 0..2){
      $x=54+$n*248
      $shape=$s.Shapes.AddShape(5,$x,140,190,62)
      $shape.Fill.ForeColor.RGB=@(0x735718,0x927231,0x80613C)[$n]
      $shape.Line.Visible=0
      $shape.TextFrame.TextRange.Text=@('Reference','Mapping','Recovery')[$n]
      $shape.TextFrame.TextRange.Font.Size=18
      if($n -lt 2){
        $arrow=$s.Shapes.AddLine(($x+193),171,($x+245),171)
        $arrow.Line.ForeColor.RGB=0x735718
        $arrow.Line.Weight=2
        $arrow.Line.EndArrowheadStyle=3
      }
      $label=$s.Shapes.AddTextbox(1,$x,231,175,45)
      $label.TextFrame.TextRange.Text=@('Clock A','Aligned measurements','Clock B')[$n]
      $label.TextFrame.TextRange.Font.Size=14
      foreach($k in 0..5){
        $dot=$s.Shapes.AddShape(9,($x+12+$k*29),(310+($k%2)*14),12,12)
        $dot.Line.Visible=0
        $dot.Fill.ForeColor.RGB=0x8491DD
      }
    }
  }
  $deck.SaveAs($path,24)
  Record 'Research draft'
  $null=$deck.Slides.Item(13).Duplicate()
  if($deck.Slides.Count -ne 14){throw 'duplicate failed'}
  $deck.Save()
  Record 'Duplicate slide 13'
  'PASS 13 -> 14'
}finally{
  if($deck){$deck.Saved=-1;$deck.Close()}
}
