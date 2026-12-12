; Single-file Windows distribution. Never forward arbitrary Electron switches.
Unicode true
RequestExecutionLevel user
CRCCheck force
SetCompressor /SOLID zlib
SetDatablockOptimize on
Name "Steam Gift Browser"
Caption "Steam Gift Browser"
OutFile "${ARTIFACT}"
AutoCloseWindow true
ShowInstDetails nevershow
BrandingText "Steam Gift Browser  ${VERSION}   |   Windows x64"
Page instfiles
LoadLanguageFile "${NSISDIR}\Contrib\Language files\Russian.nlf"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Steam Gift Browser"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}.0"
VIAddVersionKey "FileDescription" "Steam Gift Browser for Windows x64"
VIAddVersionKey "LegalCopyright" "Steam Gift Browser contributors"
VIAddVersionKey "OriginalFilename" "SteamGiftBrowser-Windows-x64.exe"

!include "FileFunc.nsh"
!include "LogicLib.nsh"
Var arguments

Function .onInit
  ${GetParameters} $arguments
  ${If} $arguments == "--self-test"
    SetSilent silent
  ${EndIf}
FunctionEnd

Section
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\browser"
  SetDetailsPrint textonly
  DetailPrint "Подготовка браузера к запуску…"
  SetDetailsPrint none
  File /r "${STAGE}\*"
  HideWindow
  ClearErrors
  ${If} $arguments == "--self-test"
    ExecWait '"$OUTDIR\SteamGiftBrowser.exe" --self-test' $0
  ${Else}
    ExecWait '"$OUTDIR\SteamGiftBrowser.exe"' $0
  ${EndIf}
  ${If} ${Errors}
    StrCpy $0 1
    MessageBox MB_OK|MB_ICONSTOP "Не удалось запустить Steam Gift Browser." /SD IDOK
  ${EndIf}
  ; NSIS removes its temporary directory on exit, after the child has closed.
  SetOutPath "$TEMP"
  SetErrorLevel $0
SectionEnd
