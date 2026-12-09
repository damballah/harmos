; Installateur Windows d'Harmos (Inno Setup 6) — construit par construire-installateur.bat
;
; Harmos range ses données à côté de Harmos.exe : il s'installe donc pour l'utilisateur, dans un dossier
; où il peut écrire (%LOCALAPPDATA%\Programs\Harmos), sans droits administrateur.
; La désinstallation retire le programme mais laisse les données (Tasks, Notes, MyKBase, Files…).

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef AppStatus
  #define AppStatus ""
#endif

[Setup]
AppId={{6E3B2C1A-9F4D-4E8B-A2C7-5D1F0B9E7A31}
AppName=Harmos
AppVersion={#AppVersion}
AppVerName=Harmos {#AppVersion} {#AppStatus}
AppPublisher=Damballah Oueddo
AppPublisherURL=https://damballah.github.io/harmos
AppSupportURL=https://github.com/damballah/harmos
AppUpdatesURL=https://damballah.github.io/harmos
AppCopyright=© Damballah Oueddo · Licence MIT
VersionInfoVersion={#AppVersion}
VersionInfoCompany=https://damballah.github.io/harmos
VersionInfoDescription=Installateur d'Harmos
DefaultDirName={localappdata}\Programs\Harmos
DefaultGroupName=Harmos
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
LicenseFile=..\LICENSE
SetupIconFile=..\harmos.ico
UninstallDisplayIcon={app}\Harmos.exe
UninstallDisplayName=Harmos
OutputDir=..\dist
OutputBaseFilename=Harmos-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"
Name: "it"; MessagesFile: "compiler:Languages\Italian.isl"
Name: "pt"; MessagesFile: "compiler:Languages\Portuguese.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
; tout le dossier construit par construire-exe.bat
; (sans les données qu'un essai de Harmos.exe aurait pu créer dans dist\Harmos)
Source: "..\dist\Harmos\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "\Tasks,\Archives,\Notes,\MyKBase,\Files,\Backups,\config.json,\pipelines.json,\.testdata.json,\.fileindex.json,*.xtx"

[Icons]
Name: "{group}\Harmos"; Filename: "{app}\Harmos.exe"; WorkingDir: "{app}"; IconFilename: "{app}\harmos.ico"
Name: "{group}\{cm:UninstallProgram,Harmos}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Harmos"; Filename: "{app}\Harmos.exe"; WorkingDir: "{app}"; IconFilename: "{app}\harmos.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\Harmos.exe"; Description: "{cm:LaunchProgram,Harmos}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; fichiers techniques recréés par Harmos (les données de l'utilisateur sont conservées)
Type: filesandordirs; Name: "{app}\__pycache__"
Type: files; Name: "{app}\.fileindex.json"
