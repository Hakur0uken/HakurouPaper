param([ValidateSet("wps","wpp")] [string]$Type)
$ErrorActionPreference='Stop'
$base=$env:PAPER_PANEL_QA
if([IO.Path]::GetDirectoryName($base) -ne $env:TEMP -or [IO.Path]::GetFileName($base) -notmatch '^PaperPanelQA-[0-9a-f]{32}$'){throw 'Test folder missing'}
$isWord=$Type -eq 'wps'
$prog=if($isWord){'KWPS.Application'}else{'KWPP.Application'}
$path=if($isWord){Join-Path $base ('PaperPanelQA-'+[char]0x8bba+[char]0x6587+'.docx')}else{Join-Path $base 'PaperPanelQA-slides.pptx'}
$old=[Runtime.InteropServices.Marshal]::GetActiveObject($prog)
$office=New-Object -ComObject $prog
$doc=$null
if($isWord){
  $sample=Join-Path $base 'PaperPanelQA-live.docx'
  if(!(Test-Path -LiteralPath $sample)){
    [IO.File]::Copy($path,$sample,$false)
    git -C $base -c core.hooksPath=NUL add -- $sample
    git -C $base -c core.hooksPath=NUL -c user.name=PaperLab -c user.email=test@example.invalid commit -q -m 'Start coediting trial'
    if($LASTEXITCODE){throw 'Test repo missing'}
  }
  $path=$sample
}
try{
  if($isWord){
    if($office.Documents.Count -gt 0){throw 'Unexpected shared WPS instance'}
    $office.Visible=$true
    $doc=$office.Documents.Open($path)
  }else{
    if($office.Presentations.Count -gt 0){throw 'Unexpected shared WPS instance'}
    $office.Visible=-1
    $doc=$office.Presentations.Open($path,0,0,-1)
  }
  for($i=0;$i -lt 90;$i++){
    try{
      $doc=if($isWord){$office.ActiveDocument}else{$office.ActivePresentation}
      if($doc.FullName -eq $path){break}
    }catch{}
    Start-Sleep -Seconds 1
  }
  if(!$doc -or $doc.FullName -ne $path -or $doc.ReadOnly){throw 'Wrong fixture'}
  'Private test window opened'
  Add-Type -Path (Join-Path $PSScriptRoot 'LabMarshal.cs')
  $done=$false
  $end=[DateTime]::UtcNow.AddSeconds(240)
  while([DateTime]::UtcNow -lt $end -and !(Test-Path -LiteralPath "$base\finish-$Type")){
    Start-Sleep -Seconds 2
    if($doc.FullName -ne $path){break}
    if(!$done -and (Test-Path -LiteralPath "$base\go-$Type")){
      if(!$doc.Saved){throw 'Unexpected change'}
      if($isWord){$doc.Range(0,0).InsertBefore('Human draft. ')}
      else{$doc.Slides.Item(1).Shapes.Item(1).TextFrame.TextRange.Text='Human draft. Updated results'}
      $env:LAB_PRIVATE_DISPATCH=[LabMarshal]::Export($doc.PSObject.BaseObject)
      try{
        & "$PSHOME\powershell.exe" -NoProfile -NonInteractive -STA -File (Join-Path $PSScriptRoot 'live-test.ps1') -Type $Type
        if($LASTEXITCODE){throw 'Second process failed'}
      } finally {$env:LAB_PRIVATE_DISPATCH=$null}
      $value=if($isWord){$doc.Content.Text}else{$doc.Slides.Item(1).Shapes.Item(1).TextFrame.TextRange.Text}
      if(!$value.StartsWith('AI edit in WPS. Human draft. ')){throw 'Missing combined text'}
      "Both edits visible in original object, saved=$($doc.Saved)"
      $done=$true
    }
  }
} finally {
  if($doc -and $doc.FullName -eq $path -and $doc.Saved){
    if($isWord){$doc.Close(0)}else{$doc.Close()}
  }
}
