param([ValidateSet("wps","wpp")][string]$Type)
$ErrorActionPreference='Stop'
$base=$env:PAPER_PANEL_QA
if([IO.Path]::GetDirectoryName($base) -ne $env:TEMP -or [IO.Path]::GetFileName($base) -notmatch '^PaperPanelQA-[0-9a-f]{32}$'){throw 'Test folder missing'}
$isWord=$Type -eq 'wps'
$target=if($isWord){Join-Path $base ('PaperPanelQA-'+[char]0x8bba+[char]0x6587+'.docx')}else{Join-Path $base 'PaperPanelQA-slides.pptx'}
$helper=Join-Path $env:USERPROFILE '.codex\skills\hakurou-paper\scripts\office.ps1'
if($isWord){$target=Join-Path $base 'PaperPanelQA-live.docx'}
if($env:LAB_PRIVATE_DISPATCH){
  Add-Type -Path (Join-Path $PSScriptRoot 'LabMarshal.cs')
  $doc=[LabMarshal]::Import($env:LAB_PRIVATE_DISPATCH)
  $env:LAB_PRIVATE_DISPATCH=$null
}else{$doc=& $helper -Path $target}
if($doc.FullName -ne $target -or $doc.Saved -or $doc.ReadOnly){throw 'Test document not available'}
if($isWord){
  if(!$doc.Content.Text.StartsWith('Human draft. Added comparison group.')){throw 'Unexpected text'}
  $doc.Range(0,0).InsertBefore('AI edit in WPS. ')
  if(!$doc.Content.Text.StartsWith('AI edit in WPS. Human draft. Added comparison group.')){throw 'Word edit not visible'}
}else{
  $text=$doc.Slides.Item(1).Shapes.Item(1).TextFrame.TextRange
  if($text.Text -ne 'Human draft. Updated results'){throw 'Unexpected slide'}
  $text.Text='AI edit in WPS. '+$text.Text
  if($text.Text -ne 'AI edit in WPS. Human draft. Updated results'){throw 'PPT edit not visible'}
}
if($doc.Saved){throw 'Expected dirty state'}
'Verified in-memory native edit in open fixture'
Start-Sleep -Seconds 12
$doc.Save()
'Saved test revision'
