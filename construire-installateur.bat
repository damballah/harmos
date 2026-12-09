@echo off
rem Construit les fichiers Windows a publier :
rem   dist\Harmos-windows.zip  (le dossier Harmos.exe, a decompresser)
rem   dist\Harmos-setup.exe    (l'installateur, avec Inno Setup 6 : https://jrsoftware.org/isdl.php)
rem Lance d'abord construire-exe.bat si dist\Harmos\Harmos.exe n'existe pas encore.
cd /d "%~dp0"
set "PY=py -3"
where py >nul 2>nul || set "PY=python"
if not exist dist\Harmos\Harmos.exe (
  echo Harmos.exe n'existe pas encore : lancez d'abord construire-exe.bat.
  pause
  exit /b 1
)
rem version et statut (ex. 0.17.4 et beta), lus dans server.py et outils\version_exe.py
for /f "tokens=1,2" %%A in ('%PY% outils\version.py') do (set "VER=%%A" & set "STA=%%B")
if "%STA%"=="-" set "STA="
echo Version : %VER% %STA%

rem 1) le dossier Harmos.exe en .zip
rem    (copie sans les donnees qu'un essai de Harmos.exe aurait pu creer dans dist\Harmos)
if exist dist\Harmos-windows.zip del /q dist\Harmos-windows.zip
if exist dist\_zip rmdir /s /q dist\_zip
robocopy dist\Harmos dist\_zip\Harmos /E /NFL /NDL /NJH /NJS /XD Tasks Archives Notes MyKBase Files Backups /XF config.json pipelines.json .testdata.json .fileindex.json *.xtx >nul
if errorlevel 8 goto :err
powershell -NoProfile -Command "Compress-Archive -Path 'dist\_zip\Harmos' -DestinationPath 'dist\Harmos-windows.zip' -Force" || goto :err
rmdir /s /q dist\_zip
echo Cree : dist\Harmos-windows.zip

rem 2) l'installateur
rem (une variable ISCC deja definie par vous est essayee en premier)
rem recherche d'ISCC.exe : registre, dossiers « Inno Setup * », PATH (ou variable ISCC=chemin\ISCC.exe)
set "ISCC_FOUND="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\trouver-iscc.ps1"`) do if not defined ISCC_FOUND set "ISCC_FOUND=%%I"
set "ISCC=%ISCC_FOUND%"
if not defined ISCC_FOUND (
  echo ISCC.exe ^(Inno Setup^) est introuvable : https://jrsoftware.org/isdl.php
  echo S'il est installe ailleurs, indiquez son chemin, par exemple :
  echo   set ISCC=D:\Outils\Inno Setup 6\ISCC.exe
  echo puis relancez ce fichier depuis la meme fenetre.
  echo Le .zip est pret.
  pause
  exit /b 1
)
echo Inno Setup : %ISCC%
"%ISCC%" /Q /DAppVersion=%VER% /DAppStatus=%STA% outils\installateur.iss || goto :err
echo Cree : dist\Harmos-setup.exe
echo.
echo A copier dans le dossier download du site : dist\Harmos-windows.zip et dist\Harmos-setup.exe
pause
exit /b 0
:err
echo La construction a echoue.
pause
exit /b 1
