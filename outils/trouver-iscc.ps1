# Trouve ISCC.exe (le compilateur d'Inno Setup), quelle que soit sa version ou son dossier d'installation.
# Appelé par construire-installateur.bat ; affiche le chemin complet, ou rien.
$cands = @()
if ($env:ISCC) { $cands += $env:ISCC }
# 1) le registre : programmes installés (pour tous les utilisateurs ou pour l'utilisateur courant)
$keys = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
foreach ($k in $keys) {
  Get-ItemProperty $k -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -like 'Inno Setup*' -and $_.InstallLocation } |
    ForEach-Object { $cands += (Join-Path $_.InstallLocation 'ISCC.exe') }
}
# 2) les dossiers habituels, toutes versions (Inno Setup 5, 6, 7…)
foreach ($base in @(${env:ProgramFiles(x86)}, $env:ProgramFiles, (Join-Path $env:LOCALAPPDATA 'Programs'))) {
  if ($base -and (Test-Path $base)) {
    Get-ChildItem -Path $base -Directory -Filter 'Inno Setup*' -ErrorAction SilentlyContinue |
      Sort-Object Name -Descending | ForEach-Object { $cands += (Join-Path $_.FullName 'ISCC.exe') }
  }
}
# 3) le PATH
$w = Get-Command ISCC.exe -ErrorAction SilentlyContinue
if ($w) { $cands += $w.Source }
$found = $cands | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if ($found) { Write-Output $found }
