# Windows PowerShell 5.1. Only attach to documents already in the user's Office session.
param([string]$Path, [ValidateSet('auto','microsoft','wps')][string]$Suite='auto', [switch]$Check)
$ErrorActionPreference = 'Stop'

function Token($parts) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $parts -Compress))
        [Convert]::ToBase64String($sha.ComputeHash($bytes))
    } finally { $sha.Dispose() }
}

# Other suites can register the same running COM objects. Ask only real Office windows.
function LoadOfficeWindows {
if ('OfficeWindows' -as [type]) { return }
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class OfficeWindows {
    [DllImport("ole32.dll")] static extern int GetRunningObjectTable(int reserved, out System.Runtime.InteropServices.ComTypes.IRunningObjectTable table);
    [DllImport("ole32.dll")] static extern int CreateBindCtx(int reserved, out System.Runtime.InteropServices.ComTypes.IBindCtx context);
    // GetObject on the running table cannot launch a file. Never bind a
    // moniker or open a second copy of a presentation for a preview.
    public static object RunningDeck(string path) {
        System.Runtime.InteropServices.ComTypes.IRunningObjectTable table;
        System.Runtime.InteropServices.ComTypes.IBindCtx context;
        if (GetRunningObjectTable(0,out table) != 0 || CreateBindCtx(0,out context) != 0) return null;
        System.Runtime.InteropServices.ComTypes.IEnumMoniker iterator;
        table.EnumRunning(out iterator);
        var item = new System.Runtime.InteropServices.ComTypes.IMoniker[1];
        object deck = null;
        while (iterator.Next(1,item,IntPtr.Zero) == 0) {
            string name;
            try { item[0].GetDisplayName(context,null,out name); } catch (COMException) { continue; }
            if (!String.Equals(path,name,StringComparison.OrdinalIgnoreCase)) continue;
            if (deck != null) throw new InvalidOperationException("Ambiguous running presentation.");
            if (table.GetObject(item[0],out deck) != 0 || deck == null)
                throw new InvalidOperationException("Running presentation is no longer available.");
        }
        return deck;
    }
    delegate bool Callback(IntPtr hwnd, IntPtr arg);
    [DllImport("user32.dll")] static extern bool EnumWindows(Callback callback, IntPtr arg);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr root, Callback callback, IntPtr arg);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
    [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr hwnd, uint id,
        ref Guid iid, [MarshalAs(UnmanagedType.IDispatch)] out object result);
    public static Dictionary<IntPtr,IntPtr> Find(string exe, string pane) {
        var windows = new Dictionary<IntPtr,IntPtr>();
        var ids = new HashSet<int>();
        foreach (var process in Process.GetProcessesByName(exe)) {
            using (process) { ids.Add(process.Id); }
        }
        if (ids.Count == 0) return windows;
        EnumWindows((root, ignored) => {
            int pid;
            GetWindowThreadProcessId(root, out pid);
            if (!ids.Contains(pid)) return true;
            var name = new StringBuilder(128);
            EnumChildWindows(root, (child, unused) => {
                GetClassName(child, name, name.Capacity);
                // Current desktop PowerPoint exposes DocumentWindow on mdiClass.
                if (name.ToString() != pane && !(pane == "paneClassDC" && name.ToString() == "mdiClass")) return true;
                windows[root] = child;
                return false;
            }, IntPtr.Zero);
            return true;
        }, IntPtr.Zero);
        return windows;
    }
    public static object Get(IntPtr pane) {
        var iid = new Guid("00020400-0000-0000-C000-000000000046");
        object result;
        return AccessibleObjectFromWindow(pane, 0xfffffff0, ref iid, out result) == 0 ? result : null;
    }
}
'@
}

function SlideImage($slide,$width,$height) {
    $scale = 1600 / [Math]::Max($width,$height)
    $temp = [IO.Path]::Combine([IO.Path]::GetTempPath(), [Guid]::NewGuid().ToString('N')+'.png')
    try {
        $slide.Export($temp,'PNG',[int]($width*$scale),[int]($height*$scale))
        [Convert]::ToBase64String([IO.File]::ReadAllBytes($temp))
    } finally { if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) } }
}

function ResolvePaperTarget {
    if ($req.suite -eq 'microsoft') { LoadOfficeWindows }
    $result = @{ documents=@(); word='missing'; ppt='missing' }
    $doc = $null
    foreach ($kind in @('ppt','word')) {
        if ($req.kind -and $kind -ne $req.kind) { continue }
        if ($req.suite -eq 'wps') {
            $prog = if ($kind -eq 'ppt') {'KWPP.Application'} else {'KWPS.Application'}
            if (![type]::GetTypeFromProgID($prog)) { continue }
            $result[$kind] = 'idle'
            try { $app = [Runtime.InteropServices.Marshal]::GetActiveObject($prog) } catch { continue }
            try {
                if ($kind -eq 'ppt') { $docs = $app.Presentations } else { $docs = $app.Documents }
                $result[$kind] = 'ready'
                for ($i=1; $i -le $docs.Count; $i++) {
                    $candidate = $docs.Item($i)
                    if (!$candidate.Windows.Count) { continue }
                    $key = Token @('wps',$kind,$candidate.FullName,$candidate.Windows.Item(1).HWND)
                    if ($req.action -eq 'list') {
                        $result.documents += @{kind=$kind; name=$candidate.Name; location=$candidate.FullName; key=$key}
                    } elseif ($key -ceq $req.key) {
                        if ($null -ne $doc) { return @{error='stale'} }
                        $doc = $candidate
                        $window = $doc.Windows.Item(1)
                    }
                }
            } catch { $result[$kind] = 'busy' }
            continue
        }
        if ($req.suite -ne 'microsoft') { return @{error='invalid'} }
        $prog = if ($kind -eq 'ppt') {'PowerPoint.Application'} else {'Word.Application'}
        if ([type]::GetTypeFromProgID($prog)) { $result[$kind] = 'idle' }
        if ($kind -eq 'ppt') { $handles = [OfficeWindows]::Find('POWERPNT','paneClassDC') }
        else { $handles = [OfficeWindows]::Find('WINWORD','_WwG') }
        foreach ($h in $handles.Keys) {
            try {
                $window = [OfficeWindows]::Get($handles[$h])
                if ($null -eq $window) {
                    if ([OfficeWindows]::IsWindowVisible($h)) { $result.incomplete = $true }
                    continue
                }
                if ($kind -eq 'ppt') { $candidate = $window.Presentation }
                else { $candidate = $window.Document }
                if (!$candidate.Name -or !$candidate.Windows.Count) { continue }
                $key = Token @($kind,$h.ToInt64(),$candidate.FullName)
                $result[$kind] = 'ready'
                if ($req.action -eq 'list') {
                    $result.documents += @{kind=$kind; name=$candidate.Name; location=$candidate.FullName; key=$key}
                } elseif ($key -ceq $req.key) {
                    $doc = $candidate
                    $app = $window.Application
                    break
                }
            } catch {
                if (![OfficeWindows]::IsWindowVisible($h)) { continue }
                $result.incomplete = $true
                if ($result[$kind] -ne 'ready') { $result[$kind] = 'busy' }
            }
        }
    }
    if ($req.action -eq 'list') { return $result }
    if ($result[$req.kind] -eq 'busy') { throw 'busy' }
    if ($null -eq $doc) { return @{error='closed'} }
    return @{doc=$doc; window=$window; app=$app}
}

function Execute {
    if ($req.action -notin @('list','slideimage','staticslide')) { return @{error='invalid'} }
    $req | Add-Member -Force -NotePropertyName kind -NotePropertyValue 'ppt'
    if ($req.action -eq 'staticslide') {
        $script:failure = 'bridge'
        $file = [IO.Path]::GetFullPath($req.file)
        if ([IO.Path]::GetFileName($file) -notmatch '^HakurouPreview-[a-f0-9]{32}\.pptx$' -or
            [IO.Path]::GetDirectoryName($file) -ne [IO.Path]::GetTempPath().TrimEnd('\')) { throw 'invalid' }
        LoadOfficeWindows
        $full = [IO.Path]::GetFullPath($req.runningPath)
        $owner = [OfficeWindows]::RunningDeck($full)
        if (!$owner -or !$owner.Windows.Count -or $owner.FullName -ne $full) { throw 'closed' }
        $app = $owner.Application
        $exe = if ($req.suite -eq 'wps') { 'wpp.exe' } else { 'POWERPNT.EXE' }
        if (!$app.Path -or ![IO.File]::Exists([IO.Path]::Combine($app.Path,$exe))) { throw 'closed' }
        $preview = $null
        try {
            $preview = $app.Presentations.Open($file,-1,0,0)
            if (!$preview.ReadOnly -or $preview.FullName -ne $file -or $preview.Slides.Count -ne 1 -or
                $preview.Windows.Count -ne 0) { throw 'invalid' }
            $item = $preview.Slides.Item(1)
            if ($item.SlideID -ne $req.slideId) { throw 'stale' }
            $image = SlideImage $item ([double]$preview.PageSetup.SlideWidth) ([double]$preview.PageSetup.SlideHeight)
            return @{page=$req.page;slideId=$item.SlideID;image=$image}
        } finally {
            if ($preview -and $preview.FullName -eq $file -and $preview.ReadOnly) { $preview.Close() }
        }
    }
    if ($req.action -eq 'slideimage' -and $req.suite -eq 'wps' -and $req.runningPath) {
        $script:failure = 'closed'
        LoadOfficeWindows
        $full = [IO.Path]::GetFullPath($req.runningPath)
        $deck = [OfficeWindows]::RunningDeck($full)
        if (!$deck -or !$deck.Windows.Count -or $deck.FullName -ne $full -or
            !$deck.Application.Path -or ![IO.File]::Exists([IO.Path]::Combine($deck.Application.Path,'wpp.exe'))) {
            return @{error='closed'}
        }
        $found = @{doc=$deck}
    } else {
        $found = ResolvePaperTarget
    }
    if ($req.action -eq 'list' -or $found.error) { return $found }
    $doc = $found.doc
    $count = $doc.Slides.Count
    if (!$count) { return @{error='empty'} }
    $width = [double]$doc.PageSetup.SlideWidth
    $height = [double]$doc.PageSetup.SlideHeight
    if ($req.action -eq 'slideimage') {
        $script:failure = 'stale'
        if (!$doc.Saved -or $req.page -lt 1 -or $req.page -gt $count) { return @{error='stale'} }
        $s = $doc.Slides.Item([int]$req.page)
        if ($s.SlideID -ne $req.slideId) { return @{error='stale'} }
        $name = $doc.FullName
        $image = SlideImage $s $width $height
        if (!$doc.Saved -or $doc.FullName -ne $name -or $s.SlideIndex -ne $req.page -or
            $s.SlideID -ne $req.slideId) { return @{error='stale'} }
        return @{image=$image; page=$s.SlideIndex; slideId=$s.SlideID}
    }
}

function OfficePath([string]$value) {
    if ($value -notmatch '^(?:[a-zA-Z]:[\\/]|[\\/]{2}[^\\/?.]+[\\/])') { return }
    try { return [IO.Path]::GetFullPath($value) } catch { return }
}

function FindRunningWpsDeck([string]$full) {
    # Query only existing ROT entries. Never open a file or fall back to its basename.
    LoadOfficeWindows
    $deck = [OfficeWindows]::RunningDeck($full)
    if ($null -eq $deck) { return }
    $hostDir = [string]$deck.Application.Path
    if (!$hostDir -or ![IO.File]::Exists([IO.Path]::Combine($hostDir,'wpp.exe')) -or
        !$deck.Windows.Count -or !$deck.Path -or
        ![string]::Equals((OfficePath $deck.FullName),$full,[StringComparison]::OrdinalIgnoreCase)) { return }
    return ,$deck
}

function ConnectByPath {
    if ($PSVersionTable.PSEdition -ne 'Desktop') { throw 'Use Windows PowerShell 5.1 -STA.' }
    $full = OfficePath $Path
    if (!$full) { throw 'Expected the absolute local path of an open document.' }
    $kind = switch -Regex ([IO.Path]::GetExtension($full)) {
        '^\.(docx?|docm|wps)$' { 'word' }
        '^\.(pptx?|pptm|dps)$' { 'ppt' }
        default { throw 'Unsupported Office document type.' }
    }
    $sources = if ($Suite -eq 'auto') { 'microsoft','wps' } else { $Suite }
    $targets = @()
    foreach ($source in $sources) {
        # WPS can expose an unrelated or hidden default process while the
        # requested presentation is registered by full path in another one.
        if ($source -eq 'wps' -and $kind -eq 'ppt') {
            $deck = FindRunningWpsDeck $full
            if ($null -ne $deck) {
                $targets += @{suite=$source; kind=$kind; live=$deck}
                continue
            }
        }
        $req = @{action='list'; suite=$source; kind=$kind}
        for ($attempt = 0; $attempt -lt 4; $attempt++) {
            if ($attempt) { Start-Sleep -Milliseconds 250 }
            $list = ResolvePaperTarget
            if ($list[$kind] -ne 'busy' -and !$list.incomplete) { break }
        }
        if ($list[$kind] -eq 'busy' -or $list.incomplete) { throw "$source $kind busy. Retry when available." }
        foreach ($item in $list.documents) {
            if ([string]::Equals((OfficePath $item.location),$full,[StringComparison]::OrdinalIgnoreCase)) {
                $targets += @{action='connect'; suite=$source; kind=$kind; key=$item.key}
            }
        }
    }
    if (!$targets.Count) {
        throw 'No matching open document visible to this process. If the file is open, request access to the interactive desktop and retry this same COM check in Windows PowerShell 5.1 -STA. Verify the full local path. Do not overwrite, copy or close the file.'
    }
    if ($targets.Count -ne 1) { throw 'Ambiguous Office windows. Specify the suite and verify the path.' }
    $req = $targets[0]
    if ($req.ContainsKey('live')) {
        $target = @{doc=$req.live}
    } else {
        $target = ResolvePaperTarget
    }
    $document = $target.doc
    if ($target.error -or !$document -or !$document.Windows.Count -or !$document.Path -or
        ![string]::Equals((OfficePath $document.FullName),$full,[StringComparison]::OrdinalIgnoreCase)) {
        throw 'Office target changed. Check the original window.'
    }
    if ($null -eq $document.ReadOnly -or $null -eq $document.Saved) { throw 'Cannot verify write access or saved state.' }
    if ($Check) {
        return [pscustomobject]@{suite=$req.suite;kind=$kind;location=$document.FullName;dirty=(!$document.Saved);readOnly=[bool]$document.ReadOnly}
    }
    if ($document.ReadOnly) { throw 'Office document is read-only.' }
    return ,$document
}

if ($PSBoundParameters -and $PSBoundParameters.ContainsKey('Path')) {
    ConnectByPath
    return
}
if ($PSCommandPath) { throw 'Supply -Path with an absolute Office document filename.' }
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$inputReader = [IO.StreamReader]::new([Console]::OpenStandardInput(),[Text.UTF8Encoding]::new($false,$true))

while ($null -ne ($line = $inputReader.ReadLine())) {
    $failure = 'busy'
    try {
        $req = $line | ConvertFrom-Json
        $out = Execute
        [Console]::WriteLine((ConvertTo-Json -InputObject $out -Compress -Depth 6))
    } catch {
        [Console]::WriteLine((ConvertTo-Json -InputObject @{error=$failure} -Compress))
    }
    $out = $null
    [Console]::Out.Flush()
    [GC]::Collect()
}
