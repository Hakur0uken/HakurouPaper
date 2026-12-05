$ErrorActionPreference = 'Stop'
$root=$env:PAPER_PANEL_QA
if([IO.Path]::GetDirectoryName($root) -ne $env:TEMP -or [IO.Path]::GetFileName($root) -notmatch '^PaperPanelQA-[0-9a-f]{32}$'){throw 'Not a scratch repo'}
$word=(Get-Item -LiteralPath (Join-Path $root ('PaperPanelQA-'+[char]0x8bba+[char]0x6587+'.docx'))).FullName
$ppt=Join-Path $root 'PaperPanelQA-slides.pptx'
if(Test-Path -LiteralPath $ppt){throw 'Fresh fixtures only'}
$w=[Runtime.InteropServices.Marshal]::GetActiveObject('KWPS.Application')
$p=[Runtime.InteropServices.Marshal]::GetActiveObject('KWPP.Application')
$doc=$deck=$null
try {
  $doc=$w.Documents.Open($word)
  if($doc.FullName -ne $word -or $doc.ReadOnly){throw 'Word target'}
  $doc.Range(0,0).InsertBefore("Added comparison group.$([char]13)")
  $doc.Save()
  $deck=$p.Presentations.Add(-1)
  $slide=$deck.Slides.Add(1,12)
  $shape=$slide.Shapes.AddTextbox(1,40,60,425,75)
  $shape.TextFrame.TextRange.Text='Results'
  $deck.SaveAs($ppt,24)
  if($deck.FullName -ne $ppt){throw 'PPT target'}
  git -C $root -c core.hooksPath=NUL add -- $word $ppt
  git -C $root -c core.hooksPath=NUL -c user.name=PaperLab -c user.email=test@example.invalid commit -q -m 'Add a comparison group and prepare slides'
  if($LASTEXITCODE){throw 'Fixture commit'}
  $shape.TextFrame.TextRange.Text='Updated results'
  $deck.Save()
  git -C $root -c core.hooksPath=NUL add -- $ppt
  git -C $root -c core.hooksPath=NUL -c user.name=PaperLab -c user.email=test@example.invalid commit -q -m 'Update the results slide'
  if($LASTEXITCODE){throw 'Fixture commit'}
  'WPS saved two real office fixtures and local Git revisions'
} finally {
  if($deck){$deck.Saved=-1;$deck.Close()}
  if($doc){$doc.Close(0)}
}
