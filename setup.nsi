Unicode true
RequestExecutionLevel user
Name "AutoConnect for OpenCode Desktop"
OutFile "AutoConnect-Setup.exe"
SetCompressor /SOLID lzma
XPStyle on
ShowInstDetails show
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"
Var Mode
Var RemoveOption
Var Base
Page custom ChooseMode SaveMode
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TEXT "$9"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Russian"
LangString Intro ${LANG_ENGLISH} "Close OpenCode Desktop before continuing."
LangString Intro ${LANG_RUSSIAN} "Перед продолжением полностью закройте OpenCode Desktop."
LangString InstallOption ${LANG_ENGLISH} "Install or update AutoConnect"
LangString InstallOption ${LANG_RUSSIAN} "Установить или обновить AutoConnect"
LangString DeleteOption ${LANG_ENGLISH} "Remove AutoConnect"
LangString DeleteOption ${LANG_RUSSIAN} "Удалить AutoConnect"
LangString Hint ${LANG_ENGLISH} "Saved servers and passwords are kept. To erase them, first remove the servers in AutoConnect."
LangString Hint ${LANG_RUSSIAN} "Серверы и пароли сохранятся. Чтобы стереть их, сначала удалите серверы в самом плагине."
LangString Proceed ${LANG_ENGLISH} "Continue"
LangString Proceed ${LANG_RUSSIAN} "Продолжить"
LangString Done ${LANG_ENGLISH} "Start OpenCode Desktop and approve AutoConnect. Click the globe in the title bar to add a server."
LangString Done ${LANG_RUSSIAN} "Запустите OpenCode Desktop и разрешите работу AutoConnect. Нажмите на глобус вверху окна, чтобы добавить сервер."
LangString Removed ${LANG_ENGLISH} "Plugin files removed. Saved credentials and server chats were left intact."
LangString Removed ${LANG_RUSSIAN} "Файлы плагина удалены. Сохранённые пароли и чаты на сервере не изменены."
LangString Failed ${LANG_ENGLISH} "Cannot safely change the plugin folder. Close Desktop and check the folder and permissions."
LangString Failed ${LANG_RUSSIAN} "Не удалось безопасно изменить папку плагина. Закройте Desktop, проверьте папку и права доступа."
LangString Confirm ${LANG_ENGLISH} "Remove AutoConnect files? Saved credentials will remain in Windows."
LangString Confirm ${LANG_RUSSIAN} "Удалить файлы AutoConnect? Данные доступа останутся в Windows."

Function .onInit
  ReadEnvStr $0 "OPENCODE_CONFIG_DIR"
  ${If} $0 == ""
    ReadEnvStr $0 "USERPROFILE"
    StrCmp $0 "" reject
    StrCpy $0 "$0\.config\opencode"
  ${EndIf}
  StrCpy $1 $0 2 1
  StrCmp $1 ":\" 0 reject
  StrCpy $Base "$0"
  StrCpy $INSTDIR "$Base\plugins\opencode-autoconnect"
  Return
  reject:
  MessageBox MB_ICONSTOP "$(Failed)"
  Abort
FunctionEnd

Function ChooseMode
  !insertmacro MUI_HEADER_TEXT "AutoConnect 0.3.3" "$(Intro)"
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateRadioButton} 6u 10u 95% 16u "$(InstallOption)"
  Pop $1
  ${NSD_Check} $1
  ${NSD_CreateRadioButton} 6u 40u 95% 16u "$(DeleteOption)"
  Pop $RemoveOption
  IfFileExists "$INSTDIR\autoconnect.marker" +2
  EnableWindow $RemoveOption 0
  ${NSD_CreateLabel} 17u 65u 90% 44u "$(Hint)"
  Pop $0
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:$(Proceed)"
  nsDialogs::Show
FunctionEnd

Function SaveMode
  ${NSD_GetState} $RemoveOption $Mode
  ${If} $Mode == ${BST_CHECKED}
    MessageBox MB_YESNO|MB_DEFBUTTON2 "$(Confirm)" IDYES +2
    Abort
  ${EndIf}
FunctionEnd

!macro ClearKnown dir
  Delete "${dir}\plugin.toml"
  Delete "${dir}\core.js"
  Delete "${dir}\app.js"
  Delete "${dir}\init.js"
  Delete "${dir}\manager.js"
  IfFileExists "${dir}\LICENSE" 0 +2
  Delete "${dir}\LICENSE"
  Delete "${dir}\autoconnect.marker"
  RMDir "${dir}"
!macroend

Section
  StrCpy $0 "$Base"
  StrCpy $9 "$(Done)"
  StrCpy $2 "$0\autoconnect-stage"
  StrCpy $3 "$0\autoconnect-previous"
  IfFileExists "$2\*.*" failed
  IfFileExists "$3\*.*" failed
  IfFileExists "$INSTDIR\*.*" existing
  StrCmp $Mode ${BST_CHECKED} failed install
  existing:
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR") i.r4'
  IntOp $4 $4 & 0x400
  IntCmp $4 0 +2
  Goto failed
  IfFileExists "$INSTDIR\autoconnect.marker" 0 failed
  StrCmp $Mode ${BST_CHECKED} remove install
  remove:
  ClearErrors
  !insertmacro ClearKnown "$INSTDIR"
  IfErrors failed
  StrCpy $9 "$(Removed)"
  Goto done
  install:
  ClearErrors
  CreateDirectory "$0\plugins"
  SetOutPath "$2"
  IfErrors failed
  File "gui\core.js"
  File "gui\init.js"
  File "gui\manager.js"
  File "gui\app.js"
  File "gui\plugin.toml"
  File "LICENSE"
  FileOpen $4 "$2\autoconnect.marker" w
  FileWrite $4 "AutoConnect"
  FileClose $4
  SetOutPath "$0"
  IfErrors cleanup
  IfFileExists "$INSTDIR\*.*" 0 move
  Rename "$INSTDIR" "$3"
  IfErrors cleanup
  move:
  Rename "$2" "$INSTDIR"
  IfErrors rollback
  IfFileExists "$3\*.*" 0 done
  !insertmacro ClearKnown "$3"
  Goto done
  rollback:
  IfFileExists "$3\*.*" 0 cleanup
  Rename "$3" "$INSTDIR"
  cleanup:
  !insertmacro ClearKnown "$2"
  failed:
  MessageBox MB_ICONSTOP "$(Failed)"
  SetErrorLevel 1
  Abort
  done:
SectionEnd
