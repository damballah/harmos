# Raccourci « Harmos » sur le Bureau et dans le menu Démarrer (appelé par creer-raccourci.bat).
param([string]$Dossier)
$Dossier = (Resolve-Path $Dossier).Path
$exe = Join-Path $Dossier 'Harmos.exe'
if (Test-Path $exe) {                       # version compilée
  $cible = $exe; $arguments = ''
} else {                                    # version Python : pythonw (sans console) lance Harmos.pyw
  $pyw = (Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source
  if (-not $pyw) { $py = (Get-Command pyw.exe -ErrorAction SilentlyContinue).Source; if ($py) { $pyw = $py } }
  if (-not $pyw) { Write-Host "Python n'est pas installe : https://www.python.org/downloads/"; exit 1 }
  $cible = $pyw; $arguments = '"' + (Join-Path $Dossier 'Harmos.pyw') + '"'
}
$w = New-Object -ComObject WScript.Shell
foreach ($d in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
  $l = $w.CreateShortcut((Join-Path $d 'Harmos.lnk'))
  $l.TargetPath = $cible; $l.Arguments = $arguments; $l.WorkingDirectory = $Dossier
  $l.IconLocation = (Join-Path $Dossier 'harmos.ico'); $l.Description = 'Harmos'; $l.Save()
}
Write-Host 'Raccourci « Harmos » cree sur le Bureau et dans le menu Demarrer.'
