# Run under Windows PowerShell 5.1 on a machine with desktop WPS.
# Only fresh files in the new lab repository are touched.
$ErrorActionPreference='Stop'
$root=Join-Path $env:TEMP ('HakurouReview-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($root)
Write-Output $root
git -C $root init -q -b main
if($LASTEXITCODE){throw 'git init failed'}
git -C $root remote add example https://example.invalid/hakurou/review.git
if($LASTEXITCODE){throw 'fixture remote failed'}
$word=Join-Path $root 'HakurouReview.docx'
$ppt=Join-Path $root 'HakurouReview.pptx'
function SaveRevision($label){
  git -C $root -c core.hooksPath=NUL add -- $word $ppt
  if($LASTEXITCODE){throw 'add failed'}
  git -C $root -c core.hooksPath=NUL -c user.name=Hakurou -c user.email=qa@example.invalid commit -q -m $label
  if($LASTEXITCODE){throw 'commit failed'}
  # Offline test only. Point a local tracking ref at the first sample revision.
  git -C $root update-ref refs/remotes/example/main (git -C $root rev-list --max-parents=0 HEAD)
  if($LASTEXITCODE){throw 'fixture ref failed'}
}
function TextBox($s,$str,$x,$y){
  $shape=$s.Shapes.AddTextbox(1,$x,$y,440,65)
  $shape.TextFrame.TextRange.Text=$str
  return $shape
}
$w=New-Object -ComObject KWPS.Application
$p=New-Object -ComObject KWPP.Application
$d=$deck=$null
try{
  $d=$w.Documents.Add()
  $d.Content.Text="Study design`rThe study included 12 samples.`rMethods`rOne unchanged paragraph.`rConclusion`rA previous note."
  $d.SaveAs($word,12)
  $deck=$p.Presentations.Add(-1)
  $s=$deck.Slides.Add(1,12)
  $head=TextBox $s 'Study design' 54 48
  $body=TextBox $s '12 samples' 54 152
  $logo=(Resolve-Path (Join-Path $PSScriptRoot '..\..\src-tauri\icons\128x128.png')).Path
  $pic=$s.Shapes.AddPicture($logo,0,-1,525,170,84,84)
  $keep=$deck.Slides.Add(2,12)
  $null=TextBox $keep 'An unchanged slide' 54 48
  $old=$deck.Slides.Add(3,12)
  $null=TextBox $old 'Old appendix' 54 48
  $deck.SaveAs($ppt,24)
  SaveRevision 'Experiment draft'
  $d.Content.Text="Study design`rThe study included 18 samples.`rThree treatment groups.`rMethods`rOne unchanged paragraph.`rConclusion"
  $d.Save()
  $body.TextFrame.TextRange.Text='18 samples'
  $pic.Left=625
  $old.Delete()
  $new=$deck.Slides.Add(2,12)
  $null=TextBox $new 'Three treatment groups' 54 65
  $deck.Save()
  SaveRevision 'Revise sample size and replace appendix'
  $d.Content.Text="Study design`rThe study included 24 samples.`rThree treatment groups.`rMethods`rOne unchanged paragraph.`rConclusion"
  $d.Save()
  $body.TextFrame.TextRange.Text='24 samples'
  $deck.Slides.Item(3).MoveTo(2)
  $deck.Save()
  "Prepared two Git revisions and an uncommitted saved edit in WPS."
}finally{
  if($d){$d.Close(0)}
  if($deck){$deck.Saved=-1;$deck.Close()}
}
