# Run in Windows PowerShell 5.1, using the same COM instance as Paper.
param([switch]$Probe)
$ErrorActionPreference='Stop'
$dir=$env:PAPER_PANEL_COPY
if([IO.Path]::GetFileName($dir) -notmatch '^HakurouCopy-[a-f0-9]{32}$' -or
   [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($dir)) -ne $env:TEMP){throw 'Run fixture-copy.ps1 first'}
$sample=Join-Path $dir 'Copy.pptx'
$p=[Runtime.InteropServices.Marshal]::GetActiveObject('KWPP.Application')
if(@($p.Presentations | Where-Object { $_.FullName -eq $sample }).Count){throw 'Scratch deck already open'}
$qa=$null
try {
  $qa=$p.Presentations.Open($sample,-1,0,-1)
  if(!$qa.ReadOnly -or $qa.FullName -ne $sample -or $qa.Slides.Count -ne 14){throw 'Unexpected fixture'}
  "Saved=$($qa.Saved) windows=$($qa.Windows.Count) slideId=$($qa.Slides.Item(14).SlideID)"
  if($Probe){
    $out=Join-Path $dir 'sample-export.png'
    $qa.Slides.Item(14).Export($out,'PNG',1200,675)
    "Bytes=$((Get-Item -LiteralPath $out).Length) saved=$($qa.Saved)"
    return
  }
  $env:PAPER_NATIVE_SLIDE='1'
  node (Join-Path $PSScriptRoot 'check-desktop.cjs')
  $rc=$LASTEXITCODE
}finally{if($qa -and $qa.FullName -eq $sample -and $qa.ReadOnly -and $qa.Saved){$qa.Close()}}
exit $rc
