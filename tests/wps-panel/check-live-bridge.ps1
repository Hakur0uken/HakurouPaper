# Windows PowerShell 5.1 -STA. Only a disposable WPS presentation is edited.
param([string]$Bridge = (Join-Path $PSScriptRoot '..\..\src-tauri\src\office.ps1'), [string]$ChildPath)
$ErrorActionPreference='Stop'
$Bridge=(Resolve-Path -LiteralPath $Bridge).Path
if ($ChildPath) {
    $root=[IO.Path]::GetDirectoryName($ChildPath)
    if ([IO.Path]::GetDirectoryName($root) -ne $env:TEMP -or
        [IO.Path]::GetFileName($root) -notmatch '^HakurouLive-[a-f0-9]{32}$' -or
        [IO.Path]::GetFileName($ChildPath) -ne 'Live.pptx') { throw 'Unexpected test path' }
    $state=& $Bridge -Path $ChildPath -Check
    if ($state.suite -ne 'wps' -or !$state.dirty -or $state.readOnly -or
        $state.location -ne $ChildPath) { throw 'Wrong status' }
    $other=Join-Path $root 'other\Live.pptx'
    $rejected=$false
    try { $null=& $Bridge -Path $other -Suite wps -Check } catch { $rejected=$true }
    if (!$rejected) { throw 'Accepted an unmatched path' }
    $doc=& $Bridge -Path $ChildPath -Suite wps
    if ($doc.FullName -ne $ChildPath -or $doc.Saved -or $doc.ReadOnly -or
        $doc.Slides.Count -ne 1) { throw 'Wrong presentation' }
    $range=$doc.Slides.Item(1).Shapes.Item(1).TextFrame.TextRange
    if ($range.Text -cne 'Human draft') { throw 'Missing unsaved text' }
    $range.Text=$range.Text+' + AI'
    if ($doc.Saved -or $range.Text -cne 'Human draft + AI') { throw 'Lost unsaved state' }
    return
}
$root=Join-Path $env:TEMP ('HakurouLive-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($root)
$file=Join-Path $root 'Live.pptx'
function FixtureHash {
    $stream=[IO.File]::Open($file,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
    try { (Get-FileHash -InputStream $stream).Hash } finally { $stream.Dispose() }
}
$deck=$null
try {
    $app=New-Object -ComObject KWPP.Application
    $deck=$app.Presentations.Add(-1)
    $slide=$deck.Slides.Add(1,12)
    $box=$slide.Shapes.AddTextbox(1,40,40,350,50)
    $box.TextFrame.TextRange.Text='On disk'
    $deck.SaveAs($file,24)
    if ($deck.FullName -ne $file -or !$deck.Saved -or $deck.ReadOnly) {throw 'Cannot save fixture'}
    $before=FixtureHash
    $box.TextFrame.TextRange.Text='Human draft'
    if ($deck.Saved) {throw 'Fixture not dirty'}
    Start-Sleep -Milliseconds 750
    & "$PSHOME\powershell.exe" -NoProfile -NonInteractive -STA -File $PSCommandPath -Bridge $Bridge -ChildPath $file
    if ($LASTEXITCODE) { throw 'Live bridge child failed' }
    if ($deck.FullName -ne $file -or $deck.Saved -or $box.TextFrame.TextRange.Text -cne 'Human draft + AI' -or
        (FixtureHash) -ne $before) { throw 'Expected merged in-memory edits only' }
    'PASS: by-path COM in a second process, unsaved text preserved, same name elsewhere rejected, disk unchanged'
} finally {
    if ($deck -and $deck.FullName -eq $file) {
        if ($box.TextFrame.TextRange.Text -in @('On disk','Human draft','Human draft + AI') -and
            $deck.Slides.Count -eq 1 -and $deck.Slides.Item(1).Shapes.Count -eq 1) {
            $deck.Saved=-1
            $deck.Close()
            if ([IO.File]::Exists($file) -and $before -and (FixtureHash) -eq $before) {
                [IO.File]::Delete($file)
            }
            if (![IO.Directory]::GetFileSystemEntries($root).Length) { [IO.Directory]::Delete($root) }
        }
    }
}
