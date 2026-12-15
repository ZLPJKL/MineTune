!ifndef MUI_BGCOLOR
  !define MUI_BGCOLOR "FFFFFF"
!endif
!ifndef MUI_TEXTCOLOR
  !define MUI_TEXTCOLOR "111217"
!endif
!ifndef MUI_DIRECTORYPAGE_BGCOLOR
  !define MUI_DIRECTORYPAGE_BGCOLOR "FFFFFF"
!endif
!ifndef MUI_DIRECTORYPAGE_TEXTCOLOR
  !define MUI_DIRECTORYPAGE_TEXTCOLOR "111217"
!endif
!ifndef MUI_INSTFILESPAGE_COLORS
  !define MUI_INSTFILESPAGE_COLORS "3257F7 FFFFFF"
!endif
!ifndef MUI_FINISHPAGE_LINK_COLOR
  !define MUI_FINISHPAGE_LINK_COLOR "3257F7"
!endif
!ifndef MUI_HEADERIMAGE
  !define MUI_HEADERIMAGE
!endif
!ifndef MUI_HEADERIMAGE_BITMAP_STRETCH
  !define MUI_HEADERIMAGE_BITMAP_STRETCH "FitControl"
!endif
!ifndef MUI_HEADERIMAGE_UNBITMAP_STRETCH
  !define MUI_HEADERIMAGE_UNBITMAP_STRETCH "FitControl"
!endif
!ifndef BUILD_UNINSTALLER
  !ifndef MUI_CUSTOMFUNCTION_GUIINIT
    !define MUI_CUSTOMFUNCTION_GUIINIT MineTuneGuiInit
  !endif
!endif

!include LogicLib.nsh
!include FileFunc.nsh
!include StdUtils.nsh
!include nsDialogs.nsh
!include WinMessages.nsh

; Let the directory page accept a drive root long enough for .onVerifyInstDir
; to expand it to the dedicated MineTune folder below the selected drive.
!ifndef BUILD_UNINSTALLER
  AllowRootDirInstall true
!endif

!ifndef MINETUNE_INSTALL_DIR_NAME
  !define MINETUNE_INSTALL_DIR_NAME "MineTune"
!endif
!ifndef MINETUNE_INSTALL_DIR_NAME_LOWER
  !define MINETUNE_INSTALL_DIR_NAME_LOWER "minetune"
!endif
!ifndef MINETUNE_INSTALL_MARKER
  !define MINETUNE_INSTALL_MARKER ".minetune-install-root"
!endif
!ifndef MINETUNE_MARKER_APP_ID
  !define MINETUNE_MARKER_APP_ID "com.minetune.desktop"
!endif
!ifndef MINETUNE_STABLE_REGISTRY_KEY
  !define MINETUNE_STABLE_REGISTRY_KEY "Software\MineTune"
!endif
!ifndef MINETUNE_INSTALL_BRAND
  !define MINETUNE_INSTALL_BRAND "MINETUNE"
!endif
!ifndef MINETUNE_INSTALL_TITLE
  !define MINETUNE_INSTALL_TITLE "MineTune 安装"
!endif
!ifndef MINETUNE_INSTALL_NOTICE
  !define MINETUNE_INSTALL_NOTICE ""
!endif

!ifndef BUILD_UNINSTALLER
  Var MineTuneExplicitInstallDir
  Var MineTuneUserPickedDir
  !ifdef allowToChangeInstallationDirectory
  Var MineTuneDirCheckOnly
  !endif
  Var MineTuneDirCheckResult
  Var MineTuneOldInstallUnsafe
  Var MineTuneQuarantinePath
  Var MineTuneQuarantineNormalized
  Var MineTuneQuarantineResult
  Var MineTuneAdoptPath
  Var MineTuneAdoptNormalized
  Var MineTuneAdoptResult
  Var MineTuneDirVerifyGuard
!else
  Var MineTuneDeleteAppData
  Var MineTuneCustomCacheRoot
!endif

!macro MineTuneDropStaleUninstallRegistry
  ReadRegStr $0 HKCU "${UNINSTALL_REGISTRY_KEY}" "UninstallString"
  ${If} $0 != ""
    StrCpy $4 $0 1 0
    StrCmp $4 '"' 0 MineTuneStaleDone
    StrCpy $1 $0 "" 1
    StrCpy $2 0
    MineTuneStaleLoop:
      StrCpy $3 $1 1 $2
      StrCmp $3 '"' MineTuneStaleFound
      StrCmp $3 "" MineTuneStaleFound
      IntOp $2 $2 + 1
      Goto MineTuneStaleLoop
    MineTuneStaleFound:
      StrCpy $1 $1 $2
      ${IfNot} ${FileExists} "$1"
        DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
        DeleteRegKey HKCU "${INSTALL_REGISTRY_KEY}"
      ${EndIf}
  ${EndIf}
  MineTuneStaleDone:
!macroend

!macro customInit
  !ifndef BUILD_UNINSTALLER
    !insertmacro MineTuneDropStaleUninstallRegistry
    StrCpy $MineTuneExplicitInstallDir "0"
    StrCpy $MineTuneUserPickedDir "0"
    StrCpy $0 "$LOCALAPPDATA\Programs\${MINETUNE_INSTALL_DIR_NAME}"
    ${If} $INSTDIR == ""
    ${OrIf} $INSTDIR == $0
    ${OrIf} $INSTDIR == "$PROGRAMFILES64\${MINETUNE_INSTALL_DIR_NAME}"
    ${OrIf} $INSTDIR == "$PROGRAMFILES\${MINETUNE_INSTALL_DIR_NAME}"
    ${OrIf} $INSTDIR == "C:\Program Files\${MINETUNE_INSTALL_DIR_NAME}"
    ${OrIf} $INSTDIR == "C:\Program Files (x86)\${MINETUNE_INSTALL_DIR_NAME}"
      Call MineTuneUsePreferredInstallDir
    ${Else}
      StrCpy $MineTuneExplicitInstallDir "1"
    ${EndIf}
    Call MineTuneDisableUnsafeOldUninstallers
    ${If} ${Silent}
      Call MineTuneValidateInstallDir
    ${EndIf}
  !endif
!macroend

!macro customHeader
  BrandingText " "
  !ifdef BUILD_UNINSTALLER
    !pragma warning disable 6030
    LangString ^UninstallCaption 2052 "卸载 MineTune"
    LangString MUI_UNTEXT_UNINSTALLING_TITLE 2052 "正在卸载 MineTune"
    LangString MUI_UNTEXT_UNINSTALLING_SUBTITLE 2052 "正在移除应用文件与快捷方式，请稍候。"
    LangString MUI_UNTEXT_FINISH_TITLE 2052 "卸载完成"
    LangString MUI_UNTEXT_FINISH_SUBTITLE 2052 "MineTune 已从这台电脑移除。"
    LangString MUI_UNTEXT_FINISH_INFO_TITLE 2052 "卸载完成"
    LangString MUI_UNTEXT_FINISH_INFO_TEXT 2052 "MineTune 已从这台电脑移除。$\r$\n$\r$\n按回车或单击 [完成] 关闭向导。"
    LangString MUI_UNTEXT_ABORT_TITLE 2052 "卸载已中止"
    LangString MUI_UNTEXT_ABORT_SUBTITLE 2052 "卸载未能完成，请重试。"
    !pragma warning enable 6030
  !endif
!macroend

!macro customInstall
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr SHELL_CONTEXT "${MINETUNE_STABLE_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr SHELL_CONTEXT "${MINETUNE_STABLE_REGISTRY_KEY}" "UninstallString" '"$INSTDIR\Uninstall MineTune.exe" /currentuser'
  FileOpen $0 "$INSTDIR\${MINETUNE_INSTALL_MARKER}" w
  ${IfNot} ${Errors}
    FileWrite $0 "MineTune install root$\r$\n"
    FileWrite $0 "appId=${MINETUNE_MARKER_APP_ID}$\r$\n"
    FileWrite $0 "installPath=$INSTDIR$\r$\n"
    FileClose $0
  ${EndIf}
!macroend

!macro customRemoveFiles
  StrCpy $MineTuneRemoveFailure "0"
  Call un.MineTuneRemoveInstalledFiles
  ; A locked or blocked file must not turn into "uninstall entry gone, files
  ; still there": keep the entry so the user can close the holder and retry.
  ${If} $MineTuneRemoveFailure == "1"
    ${If} ${Silent}
      SetErrorLevel 3
    ${Else}
      MessageBox MB_OK|MB_ICONEXCLAMATION "部分文件正在被占用，卸载没有完成。$\r$\n$\r$\n请完全退出 MineTune（包括托盘和桌面歌词窗口）、关闭资源管理器预览或杀毒软件拦截后重试。$\r$\n$\r$\n残留路径：$INSTDIR"
    ${EndIf}
    Quit
  ${EndIf}
  DeleteRegKey HKCU "${MINETUNE_STABLE_REGISTRY_KEY}"
  ; Caches are regenerable and make up most of a leftover install; always clear
  ; them. Settings/logins stay unless the user opted into deleting app data.
  DetailPrint "正在清理缓存..."
  RMDir /r "D:\${MINETUNE_INSTALL_DIR_NAME}Cache"
  RMDir /r "$APPDATA\${MINETUNE_INSTALL_DIR_NAME}\cache"
  RMDir /r "$APPDATA\${MINETUNE_INSTALL_DIR_NAME}\cache-fallback"
  RMDir /r "$LOCALAPPDATA\${MINETUNE_INSTALL_DIR_NAME}"
  Call un.MineTuneRemoveCustomCache
  ${If} $MineTuneDeleteAppData == "1"
    DetailPrint "正在删除个人配置与登录数据..."
    RMDir /r "$APPDATA\${MINETUNE_INSTALL_DIR_NAME}"
  ${EndIf}
!macroend

; Custom nsDialogs pages are unusable in this NSIS configuration: the page
; area is only ~110px tall, so any designed layout is clipped. The installer
; therefore uses the native page flow (progress -> finish).

; NOTE: the template tests !ifmacrodef customInstallmode (lowercase "mode");
; keep this exact spelling or the install-mode page shows up blank.
!macro customInstallmode
  StrCpy $isForceCurrentInstall "1"
!macroend

; The custom directory page is clipped by the same short page template, so the
; installer goes straight to the progress page and uses the preferred install
; directory (first available D-Z drive, else %LOCALAPPDATA%\Programs\MineTune).

!ifndef BUILD_UNINSTALLER
Function MineTuneFinishShow
  System::Call 'user32::SetForegroundWindow(p $HWNDPARENT)'
  GetDlgItem $0 $HWNDPARENT 1
  ${If} $0 <> 0
    SendMessage $0 0x0004 1 1
  ${EndIf}
  SendMessage $HWNDPARENT 0x0402 1 0
FunctionEnd
!endif

!macro customFinishPage
  !ifndef HIDE_RUN_AFTER_FINISH
    Function MineTuneFinishStartApp
      ${If} ${isUpdated}
        StrCpy $1 "--updated"
      ${Else}
        StrCpy $1 ""
      ${EndIf}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    FunctionEnd

    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "MineTuneFinishStartApp"
  !endif
  !define MUI_FINISHPAGE_TITLE "安装完成"
  !define MUI_FINISHPAGE_TEXT "MineTune 已安装到：$\r$\n$INSTDIR$\r$\n$\r$\n你可以从桌面或开始菜单启动它；按回车或点击“完成”关闭向导。"
  !define MUI_FINISHPAGE_RUN_TEXT "启动 MineTune"
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW MineTuneFinishShow
  !insertmacro MUI_PAGE_FINISH
!macroend

!ifndef BUILD_UNINSTALLER
Function MineTuneGuiInit
  System::Call 'user32::SetWindowText(p $HWNDPARENT, t "安装 MineTune")'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 0, i 4) i .r0'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 19, *i 0, i 4) i .r0'
  Call MineTuneTintCommonControls
FunctionEnd

Function MineTuneTintCommonControls
  SetCtlColors $HWNDPARENT "111217" "FFFFFF"

  GetDlgItem $0 $HWNDPARENT 1
  ${If} $0 <> 0
    SetCtlColors $0 "111217" "FFFFFF"
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 2
  ${If} $0 <> 0
    SetCtlColors $0 "111217" "FFFFFF"
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 3
  ${If} $0 <> 0
    SetCtlColors $0 "111217" "FFFFFF"
  ${EndIf}

  GetDlgItem $0 $HWNDPARENT 1028
  ${If} $0 <> 0
    SetCtlColors $0 "4B5263" "FFFFFF"
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1256
  ${If} $0 <> 0
    SetCtlColors $0 "4B5263" "FFFFFF"
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1034
  ${If} $0 <> 0
    SetCtlColors $0 "" "FFFFFF"
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1035
  ${If} $0 <> 0
    SetCtlColors $0 "" "FFFFFF"
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1037
  ${If} $0 <> 0
    SetCtlColors $0 "111217" "FFFFFF"
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1038
  ${If} $0 <> 0
    SetCtlColors $0 "4B5263" "FFFFFF"
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1039
  ${If} $0 <> 0
    SetCtlColors $0 "" "FFFFFF"
  ${EndIf}

  FindWindow $0 "#32770" "" $HWNDPARENT
  ${If} $0 <> 0
    SetCtlColors $0 "111217" "FFFFFF"

    GetDlgItem $1 $0 1000
    ${If} $1 <> 0
      SetCtlColors $1 "111217" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1001
    ${If} $1 <> 0
      SetCtlColors $1 "111217" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1004
    ${If} $1 <> 0
      SetCtlColors $1 "3257F7" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1006
    ${If} $1 <> 0
      SetCtlColors $1 "4B5263" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1016
    ${If} $1 <> 0
      SetCtlColors $1 "4B5263" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1019
    ${If} $1 <> 0
      SetCtlColors $1 "111217" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1020
    ${If} $1 <> 0
      SetCtlColors $1 "4B5263" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1023
    ${If} $1 <> 0
      SetCtlColors $1 "4B5263" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1024
    ${If} $1 <> 0
      SetCtlColors $1 "4B5263" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1027
    ${If} $1 <> 0
      SetCtlColors $1 "111217" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1201
    ${If} $1 <> 0
      SetCtlColors $1 "111217" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1202
    ${If} $1 <> 0
      SetCtlColors $1 "4B5263" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1203
    ${If} $1 <> 0
      SetCtlColors $1 "111217" "FFFFFF"
    ${EndIf}
    GetDlgItem $1 $0 1204
    ${If} $1 <> 0
      SetCtlColors $1 "4B5263" "FFFFFF"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function MineTuneUsePreferredInstallDir
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/D=" $R1
  ${IfNot} ${Errors}
  ${AndIf} $R1 != ""
    StrCpy $INSTDIR "$R1"
  ${Else}
    Call MineTuneUseRegisteredInstallDir
    Pop $R2
    ${If} $R2 != "1"
      Call MineTuneUseFirstAvailableInstallDir
    ${EndIf}
  ${EndIf}
  Push "$INSTDIR"
  Call MineTuneNormalizeInstallDir
  Pop $INSTDIR
FunctionEnd

Function MineTuneUseFirstAvailableInstallDir
  IfFileExists "D:\*.*" driveD 0
  IfFileExists "E:\*.*" driveE 0
  IfFileExists "F:\*.*" driveF 0
  IfFileExists "G:\*.*" driveG 0
  IfFileExists "H:\*.*" driveH 0
  IfFileExists "I:\*.*" driveI 0
  IfFileExists "J:\*.*" driveJ 0
  IfFileExists "K:\*.*" driveK 0
  IfFileExists "L:\*.*" driveL 0
  IfFileExists "M:\*.*" driveM 0
  IfFileExists "N:\*.*" driveN 0
  IfFileExists "O:\*.*" driveO 0
  IfFileExists "P:\*.*" driveP 0
  IfFileExists "Q:\*.*" driveQ 0
  IfFileExists "R:\*.*" driveR 0
  IfFileExists "S:\*.*" driveS 0
  IfFileExists "T:\*.*" driveT 0
  IfFileExists "U:\*.*" driveU 0
  IfFileExists "V:\*.*" driveV 0
  IfFileExists "W:\*.*" driveW 0
  IfFileExists "X:\*.*" driveX 0
  IfFileExists "Y:\*.*" driveY 0
  IfFileExists "Z:\*.*" driveZ 0
  ; No non-system drive is available.  Keep the per-user install in
  ; LocalAppData instead of C:\MineTune: the per-user installer cannot
  ; reliably create a directory at the root of the system drive.
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${MINETUNE_INSTALL_DIR_NAME}"
  Return

  driveD:
    StrCpy $INSTDIR "D:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveE:
    StrCpy $INSTDIR "E:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveF:
    StrCpy $INSTDIR "F:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveG:
    StrCpy $INSTDIR "G:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveH:
    StrCpy $INSTDIR "H:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveI:
    StrCpy $INSTDIR "I:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveJ:
    StrCpy $INSTDIR "J:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveK:
    StrCpy $INSTDIR "K:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveL:
    StrCpy $INSTDIR "L:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveM:
    StrCpy $INSTDIR "M:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveN:
    StrCpy $INSTDIR "N:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveO:
    StrCpy $INSTDIR "O:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveP:
    StrCpy $INSTDIR "P:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveQ:
    StrCpy $INSTDIR "Q:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveR:
    StrCpy $INSTDIR "R:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveS:
    StrCpy $INSTDIR "S:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveT:
    StrCpy $INSTDIR "T:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveU:
    StrCpy $INSTDIR "U:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveV:
    StrCpy $INSTDIR "V:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveW:
    StrCpy $INSTDIR "W:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveX:
    StrCpy $INSTDIR "X:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveY:
    StrCpy $INSTDIR "Y:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
  driveZ:
    StrCpy $INSTDIR "Z:\${MINETUNE_INSTALL_DIR_NAME}"
    Return
FunctionEnd


Function MineTuneNormalizeInstallDir
  Exch $0
  Push "$0"
  Call MineTuneTrimInstallDir
  Pop $0
  StrLen $4 "${MINETUNE_INSTALL_DIR_NAME}"
  StrLen $1 "$0"
  ${If} $1 == 2
    StrCpy $2 "$0" 1 1
    ${If} $2 == ":"
      StrCpy $0 "$0\${MINETUNE_INSTALL_DIR_NAME}"
    ${EndIf}
  ${ElseIf} $1 == 3
    StrCpy $2 "$0" 1 1
    StrCpy $3 "$0" 1 2
    ${If} $2 == ":"
    ${AndIf} $3 == "\"
      StrCpy $0 "$0${MINETUNE_INSTALL_DIR_NAME}"
    ${EndIf}
  ${EndIf}

  StrLen $1 "$0"
  IntOp $5 $4 + 1
  StrCpy $2 "$0" $5 -$5
  ${If} $1 < $5
  ${OrIf} $2 != "\${MINETUNE_INSTALL_DIR_NAME}"
  ${AndIf} $2 != "\${MINETUNE_INSTALL_DIR_NAME_LOWER}"
    StrCpy $0 "$0\${MINETUNE_INSTALL_DIR_NAME}"
  ${EndIf}
  Exch $0
FunctionEnd

; NSIS calls .onVerifyInstDir whenever the directory page validates a path,
; including immediately after the Browse dialog returns. When only a drive
; root was picked (for example D:\ or D:), expand it to the dedicated
; MineTune folder right away so the visible path never stays at the drive
; root. Manual edits keep their normal flow and are normalized on leave.
!ifndef BUILD_UNINSTALLER
Function .onVerifyInstDir
  ${If} $MineTuneDirVerifyGuard == "1"
    Return
  ${EndIf}

  StrLen $0 "$INSTDIR"
  StrCpy $1 ""
  ${If} $0 == 2
    StrCpy $2 "$INSTDIR" 1 1
    ${If} $2 == ":"
      StrCpy $1 "1"
    ${EndIf}
  ${ElseIf} $0 == 3
    StrCpy $2 "$INSTDIR" 1 1
    StrCpy $3 "$INSTDIR" 1 2
    ${If} $2 == ":"
    ${AndIf} $3 == "\"
      StrCpy $1 "1"
    ${EndIf}
  ${EndIf}
  ${If} $1 != "1"
    Return
  ${EndIf}

  FindWindow $0 "#32770" "" $HWNDPARENT
  ${If} $0 == 0
    Return
  ${EndIf}
  GetDlgItem $1 $0 1019
  ${If} $1 == 0
    Return
  ${EndIf}
  System::Call 'user32::GetFocus() p.r2'
  ${If} $2 == $1
    Return
  ${EndIf}

  StrCpy $MineTuneDirVerifyGuard "1"
  Push "$INSTDIR"
  Call MineTuneNormalizeInstallDir
  Pop $INSTDIR
  SendMessage $1 ${WM_SETTEXT} 0 "STR:$INSTDIR"
  StrCpy $MineTuneDirVerifyGuard "0"
FunctionEnd
!endif

Function MineTuneTrimInstallDir
  Exch $0

  trim:
    StrLen $1 "$0"
    ${If} $1 > 3
      StrCpy $2 "$0" 1 -1
      ${If} $2 == "\"
        StrCpy $0 "$0" -1
        Goto trim
      ${EndIf}
    ${EndIf}

  Exch $0
FunctionEnd

Function MineTuneInstallDirLooksOwned
  Exch $0
  StrCpy $1 "0"

  IfFileExists "$0\${MINETUNE_INSTALL_MARKER}" 0 +2
    StrCpy $1 "1"

  StrCpy $0 "$1"
  Exch $0
FunctionEnd

Function MineTuneExistingInstallPathCanBeAdopted
  Exch $0
  Push $1
  Push $2
  Push $3
  Push $4

  StrCpy $MineTuneAdoptResult "0"

  ${If} $0 != ""
    Push "$0"
    Call MineTuneTrimInstallDir
    Pop $MineTuneAdoptPath
    ${If} $MineTuneAdoptPath != ""
      Push "$MineTuneAdoptPath"
      Call MineTuneNormalizeInstallDir
      Pop $MineTuneAdoptNormalized
      ${If} $MineTuneAdoptPath == $MineTuneAdoptNormalized
        IfFileExists "$MineTuneAdoptPath\*.*" 0 adopt_done
        IfFileExists "$MineTuneAdoptPath\${MINETUNE_INSTALL_MARKER}" adopt 0
        IfFileExists "$MineTuneAdoptPath\${PRODUCT_FILENAME}.exe" adopt 0
        IfFileExists "$MineTuneAdoptPath\resources\app.asar" adopt 0
        IfFileExists "$MineTuneAdoptPath\resources\app\package.json" adopt 0
        IfFileExists "$MineTuneAdoptPath\resources\app\server.js" adopt 0
        Goto adopt_done
      ${EndIf}
    ${EndIf}
  ${EndIf}

  Goto adopt_done

  adopt:
    StrCpy $MineTuneAdoptResult "1"

  adopt_done:
    StrCpy $0 "$MineTuneAdoptResult"
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Exch $0
FunctionEnd

Function MineTuneUseRegisteredInstallDir
  ReadRegStr $0 HKCU "${MINETUNE_STABLE_REGISTRY_KEY}" InstallLocation
  Push "$0"
  Call MineTuneExistingInstallPathCanBeAdopted
  Pop $1
  ${If} $1 == "1"
    Push "$0"
    Call MineTuneNormalizeInstallDir
    Pop $INSTDIR
    Push "1"
    Return
  ${EndIf}

  ReadRegStr $0 HKCU "Software\${APP_GUID}" InstallLocation
  Push "$0"
  Call MineTuneExistingInstallPathCanBeAdopted
  Pop $1
  ${If} $1 == "1"
    Push "$0"
    Call MineTuneNormalizeInstallDir
    Pop $INSTDIR
    Push "1"
    Return
  ${EndIf}

  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" InstallLocation
  Push "$0"
  Call MineTuneExistingInstallPathCanBeAdopted
  Pop $1
  ${If} $1 == "1"
    Push "$0"
    Call MineTuneNormalizeInstallDir
    Pop $INSTDIR
    Push "1"
    Return
  ${EndIf}

  ReadRegStr $0 HKLM "Software\${APP_GUID}" InstallLocation
  Push "$0"
  Call MineTuneExistingInstallPathCanBeAdopted
  Pop $1
  ${If} $1 == "1"
    Push "$0"
    Call MineTuneNormalizeInstallDir
    Pop $INSTDIR
    Push "1"
    Return
  ${EndIf}

  ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" InstallLocation
  Push "$0"
  Call MineTuneExistingInstallPathCanBeAdopted
  Pop $1
  ${If} $1 == "1"
    Push "$0"
    Call MineTuneNormalizeInstallDir
    Pop $INSTDIR
    Push "1"
    Return
  ${EndIf}

  Push "0"
FunctionEnd

Function MineTuneInstallDirIsEmpty
  Exch $0
  FindFirst $1 $2 "$0\*.*"
  StrCpy $3 "1"

  loop:
    StrCmp $2 "" done
    StrCmp $2 "." next
    StrCmp $2 ".." next
    StrCpy $3 "0"
    Goto done

  next:
    FindNext $1 $2
    Goto loop

  done:
    FindClose $1
    StrCpy $0 "$3"
    Exch $0
FunctionEnd

Function MineTuneOldInstallPathNeedsQuarantine
  Exch $0
  Push $1
  Push $2
  Push $3
  Push $4

  StrCpy $MineTuneQuarantineResult "0"

  ${If} $0 != ""
    Push "$0"
    Call MineTuneTrimInstallDir
    Pop $MineTuneQuarantinePath

    ; An owned install is safe to hand to its own uninstaller, even after
    ; the user moved or renamed the folder. The uninstaller verifies the
    ; same marker before touching anything.
    IfFileExists "$MineTuneQuarantinePath\${MINETUNE_INSTALL_MARKER}" quarantine_done 0

    Push "$MineTuneQuarantinePath"
    Call MineTuneNormalizeInstallDir
    Pop $MineTuneQuarantineNormalized
    ${If} $MineTuneQuarantinePath != $MineTuneQuarantineNormalized
      StrCpy $MineTuneQuarantineResult "1"
      Goto quarantine_done
    ${EndIf}

    Push "$MineTuneQuarantinePath"
    Call MineTuneExistingInstallPathCanBeAdopted
    Pop $4
    ${If} $4 != "1"
      StrCpy $MineTuneQuarantineResult "1"
    ${EndIf}
  ${EndIf}

  quarantine_done:
    StrCpy $0 "$MineTuneQuarantineResult"
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Exch $0
FunctionEnd

Function MineTuneDisableUnsafeOldUninstallers
  StrCpy $MineTuneOldInstallUnsafe "0"

  ReadRegStr $0 HKCU "Software\${APP_GUID}" InstallLocation
  Push "$0"
  Call MineTuneDeleteLegacyUninstallerFileIfMissingMarker
  Push "$0"
  Call MineTuneOldInstallPathNeedsQuarantine
  Pop $1
  ${If} $1 == "1"
    DetailPrint "Skip unsafe legacy MineTune uninstaller: $0"
    StrCpy $MineTuneOldInstallUnsafe "1"
  ${EndIf}

  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" InstallLocation
  Push "$0"
  Call MineTuneDeleteLegacyUninstallerFileIfMissingMarker
  Push "$0"
  Call MineTuneOldInstallPathNeedsQuarantine
  Pop $1
  ${If} $1 == "1"
    DetailPrint "Skip unsafe legacy MineTune uninstaller: $0"
    StrCpy $MineTuneOldInstallUnsafe "1"
  ${EndIf}

  ${If} $MineTuneOldInstallUnsafe == "1"
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}"
    DeleteRegKey HKCU "Software\${APP_GUID}"
  ${EndIf}

  StrCpy $MineTuneOldInstallUnsafe "0"

  ReadRegStr $0 HKLM "Software\${APP_GUID}" InstallLocation
  Push "$0"
  Call MineTuneDeleteLegacyUninstallerFileIfMissingMarker
  Push "$0"
  Call MineTuneOldInstallPathNeedsQuarantine
  Pop $1
  ${If} $1 == "1"
    DetailPrint "Skip unsafe legacy MineTune uninstaller: $0"
    StrCpy $MineTuneOldInstallUnsafe "1"
  ${EndIf}

  ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" InstallLocation
  Push "$0"
  Call MineTuneDeleteLegacyUninstallerFileIfMissingMarker
  Push "$0"
  Call MineTuneOldInstallPathNeedsQuarantine
  Pop $1
  ${If} $1 == "1"
    DetailPrint "Skip unsafe legacy MineTune uninstaller: $0"
    StrCpy $MineTuneOldInstallUnsafe "1"
  ${EndIf}

  ${If} $MineTuneOldInstallUnsafe == "1"
    DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}"
    DeleteRegKey HKLM "Software\${APP_GUID}"
  ${EndIf}
FunctionEnd

Function MineTuneDeleteLegacyUninstallerFileIfMissingMarker
  Pop $0
  ${If} $0 != ""
    Push "$0"
    Call MineTuneTrimInstallDir
    Pop $1
    ${If} $1 != ""
      IfFileExists "$1\${MINETUNE_INSTALL_MARKER}" done 0
      DetailPrint "Remove legacy MineTune uninstaller file: $1"
      Delete "$1\Uninstall ${PRODUCT_FILENAME}.exe"
    ${EndIf}
  ${EndIf}

  done:
FunctionEnd

Function MineTuneValidateInstallDir
  StrCpy $MineTuneDirCheckResult ""
  Push "$INSTDIR"
  Call MineTuneNormalizeInstallDir
  Pop $INSTDIR

  Push "$INSTDIR"
  Call MineTuneExistingInstallPathCanBeAdopted
  Pop $4

  StrLen $0 "$INSTDIR"
  StrLen $2 "${MINETUNE_INSTALL_DIR_NAME}"
  IntOp $2 $2 + 1
  StrCpy $1 "$INSTDIR" $2 -$2
  ${If} $0 < $2
  ${OrIf} $1 != "\${MINETUNE_INSTALL_DIR_NAME}"
  ${AndIf} $1 != "\${MINETUNE_INSTALL_DIR_NAME_LOWER}"
    !ifdef allowToChangeInstallationDirectory
      ${If} $MineTuneDirCheckOnly == "1"
        StrCpy $MineTuneDirCheckResult "1"
        Return
      ${EndIf}
    !endif
    ${If} ${Silent}
      SetErrorLevel 2
      Quit
    ${EndIf}
    MessageBox MB_ICONSTOP|MB_OK "安装目录必须是独立的 MineTune 文件夹。请选择一个上级目录，安装器会自动创建 MineTune 子文件夹。"
    Abort
  ${EndIf}

  IfFileExists "$INSTDIR\*.*" 0 valid

  Push "$INSTDIR"
  Call MineTuneInstallDirLooksOwned
  Pop $0
  ${If} $0 == "1"
    Goto valid
  ${EndIf}

  ${If} $4 == "1"
    Goto valid
  ${EndIf}

  Push "$INSTDIR"
  Call MineTuneInstallDirIsEmpty
  Pop $0
  ${If} $0 == "1"
    Goto valid
  ${EndIf}

  !ifdef allowToChangeInstallationDirectory
    ${If} $MineTuneDirCheckOnly == "1"
      StrCpy $MineTuneDirCheckResult "2"
      Return
    ${EndIf}
  !endif
  ${If} ${Silent}
    SetErrorLevel 2
    Quit
  ${EndIf}
  MessageBox MB_ICONSTOP|MB_OK "为避免卸载时误删其它文件，MineTune 不能安装到已有文件的非专属目录。请新建或选择一个空的 MineTune 文件夹。$\r$\n$\r$\n当前路径：$INSTDIR"
  Abort

  valid:
    StrCpy $MineTuneDirCheckResult "0"
FunctionEnd

; The native directory page appends the app folder name later in electron-builder's
; instFilesPre function. Validate the selected target here, but skip this page
; entirely when the result is usable so normal installs stay on the standard pages.
!macro customPageAfterChangeDir
  !ifdef allowToChangeInstallationDirectory
    Page custom MineTuneInstallDirConfirmPage
    Function MineTuneInstallDirConfirmPage
      StrCpy $MineTuneDirCheckOnly "1"
      Call MineTuneValidateInstallDir
      StrCpy $MineTuneDirCheckOnly "0"
      ${If} $MineTuneDirCheckResult == "0"
        Abort
      ${EndIf}
      ${If} ${Silent}
        SetErrorLevel 2
        Quit
      ${EndIf}
      !insertmacro MUI_HEADER_TEXT "安装位置不可用" "请返回上一步重新选择安装位置。"
      nsDialogs::Create 1018
      Pop $0
      ${If} $0 == error
        SetErrorLevel 2
        Quit
      ${EndIf}
      GetDlgItem $0 $HWNDPARENT 1
      EnableWindow $0 0
      ${If} $MineTuneDirCheckResult == "1"
        MessageBox MB_ICONSTOP|MB_OK "安装目录必须是独立的 MineTune 文件夹。请返回上一步重新选择安装位置。"
      ${Else}
        MessageBox MB_ICONSTOP|MB_OK "为避免卸载时误删其它文件，MineTune 不能安装到已有文件的非专属目录。请返回上一步，选择一个空的或已安装 MineTune 的 MineTune 文件夹。$\r$\n$\r$\n当前路径：$INSTDIR"
      ${EndIf}
      nsDialogs::Show
    FunctionEnd
  !endif
!macroend
!if 0
; Kept for reference; the page area is too short for a designed layout.
Function MineTuneWelcomeShow
  ${If} $MineTuneExplicitInstallDir == "0"
  ${AndIf} $MineTuneUserPickedDir == "0"
    Call MineTuneUsePreferredInstallDir
  ${EndIf}

  nsDialogs::Create 1018
  Pop $MineTuneWelcomePage
  ${If} $MineTuneWelcomePage == error
    Abort
  ${EndIf}

  SetCtlColors $MineTuneWelcomePage "111217" "FFFFFF"
  CreateFont $MineTuneHeroFont "Microsoft YaHei UI" 14 700
  CreateFont $MineTuneTitleFont "Microsoft YaHei UI" 9 400
  CreateFont $MineTuneBodyFont "Microsoft YaHei UI" 9 400
  CreateFont $MineTuneSmallFont "Microsoft YaHei UI" 8 400

  ${NSD_CreateLabel} 24u 2u 254u 6u "MINETUNE · WINDOWS 64-BIT"
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneSmallFont 1
  SetCtlColors $0 "3257F7" "FFFFFF"

  ${NSD_CreateLabel} 24u 9u 254u 12u "安装 MineTune"
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneHeroFont 1
  SetCtlColors $0 "111217" "FFFFFF"

  ${NSD_CreateLabel} 24u 23u 254u 6u "沉浸式桌面音乐播放器 · 网易云 / QQ / 汽水"
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneTitleFont 1
  SetCtlColors $0 "4B5263" "FFFFFF"

  ${NSD_CreateLabel} 24u 30u 254u 6u "$INSTDIR"
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneTitleFont 1
  SetCtlColors $0 "3257F7" "FFFFFF"

  ${NSD_CreateLabel} 24u 37u 254u 4u "v${VERSION} · 约需 600 MB"
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneSmallFont 1
  SetCtlColors $0 "6B7280" "FFFFFF"

  nsDialogs::Show
FunctionEnd
!endif

!if 0
Function MineTuneDirectoryBrowse
  nsDialogs::SelectFolderDialog "选择 ${PRODUCT_NAME} 安装文件夹" "$INSTDIR"
  Pop $0
  ${If} $0 != error
  ${AndIf} $0 != ""
    Push "$0"
    Call MineTuneNormalizeInstallDir
    Pop $0
    StrCpy $INSTDIR "$0"
    SendMessage $MineTuneDirectoryInput ${WM_SETTEXT} 0 "STR:$INSTDIR"
    StrCpy $MineTuneUserPickedDir "1"
  ${EndIf}
FunctionEnd

Function MineTuneDirectoryShow
  ${If} $MineTuneExplicitInstallDir == "0"
  ${AndIf} $MineTuneUserPickedDir == "0"
    Call MineTuneUsePreferredInstallDir
  ${EndIf}

  nsDialogs::Create 1018
  Pop $MineTuneDirectoryPage
  ${If} $MineTuneDirectoryPage == error
    Abort
  ${EndIf}

  SetCtlColors $MineTuneDirectoryPage "111217" "FFFFFF"
  CreateFont $MineTuneTitleFont "Microsoft YaHei UI" 16 700
  CreateFont $MineTuneBodyFont "Microsoft YaHei UI" 9 400
  CreateFont $MineTuneSmallFont "Microsoft YaHei UI" 8 500

  ${NSD_CreateLabel} 24u 12u 254u 9u "选择安装位置"
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneTitleFont 1
  SetCtlColors $0 "111217" "FFFFFF"

  ${NSD_CreateLabel} 24u 22u 254u 8u "可以使用默认路径，也可以选择其它磁盘或文件夹。"
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneBodyFont 1
  SetCtlColors $0 "4B5263" "FFFFFF"

  ${NSD_CreateText} 24u 29u 178u 9u "$INSTDIR"
  Pop $MineTuneDirectoryInput
  SendMessage $MineTuneDirectoryInput ${WM_SETFONT} $MineTuneBodyFont 1
  SetCtlColors $MineTuneDirectoryInput "111217" "FFFFFF"

  ${NSD_CreateBrowseButton} 206u 28u 50u 11u "浏览..."
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneSmallFont 1
  ${NSD_OnClick} $0 MineTuneDirectoryBrowse

  nsDialogs::Show
FunctionEnd

Function MineTuneDirectoryLeave
  ${NSD_GetText} $MineTuneDirectoryInput $0
  ${If} $0 == ""
    MessageBox MB_ICONEXCLAMATION|MB_OK "请选择安装文件夹。"
    Abort
  ${EndIf}
  Push "$0"
  Call MineTuneNormalizeInstallDir
  Pop $0
  StrCpy $INSTDIR "$0"
  SendMessage $MineTuneDirectoryInput ${WM_SETTEXT} 0 "STR:$INSTDIR"
  StrCpy $MineTuneUserPickedDir "1"
  Call MineTuneValidateInstallDir
FunctionEnd
!endif
!endif

!ifdef BUILD_UNINSTALLER
; The custom uninstall page is clipped by the same short page template, so the
; uninstaller uses the native MUI welcome page. Caches are always removed;
; personal config is kept.

!define MUI_CUSTOMFUNCTION_UNGUIINIT un.MineTuneUnGuiInit

Function un.MineTuneUnGuiInit
  System::Call 'user32::SetWindowText(p $HWNDPARENT, t "卸载 MineTune")'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 0, i 4) i .r0'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 19, *i 0, i 4) i .r0'
FunctionEnd

!if 0
Function un.MineTuneUnWelcomeShow
  StrCpy $MineTuneDeleteAppData "0"
  System::Call 'user32::SetWindowText(p $HWNDPARENT, t "卸载 MineTune")'

  nsDialogs::Create 1018
  Pop $MineTuneUnWelcomePage
  ${If} $MineTuneUnWelcomePage == error
    Abort
  ${EndIf}

  SetCtlColors $MineTuneUnWelcomePage "111217" "FFFFFF"
  CreateFont $MineTuneUnHeroFont "Microsoft YaHei UI" 14 700
  CreateFont $MineTuneUnTitleFont "Microsoft YaHei UI" 9 400
  CreateFont $MineTuneUnBodyFont "Microsoft YaHei UI" 9 400
  CreateFont $MineTuneUnSmallFont "Microsoft YaHei UI" 8 400

  ${NSD_CreateLabel} 24u 2u 254u 6u "MINETUNE · UNINSTALL"
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneUnSmallFont 1
  SetCtlColors $0 "3257F7" "FFFFFF"

  ${NSD_CreateLabel} 24u 8u 254u 12u "卸载 MineTune"
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneUnHeroFont 1
  SetCtlColors $0 "111217" "FFFFFF"

  ${NSD_CreateLabel} 24u 22u 254u 6u "移除应用、快捷方式与缓存，个人配置可自行选择。"
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneUnTitleFont 1
  SetCtlColors $0 "4B5263" "FFFFFF"

  ${NSD_CreateCheckBox} 24u 30u 254u 8u "同时删除本电脑上的个人配置"
  Pop $MineTuneDeleteCheckbox
  SendMessage $MineTuneDeleteCheckbox ${WM_SETFONT} $MineTuneUnTitleFont 1
  SetCtlColors $MineTuneDeleteCheckbox "111217" "FFFFFF"

  ${NSD_CreateLabel} 24u 37u 254u 4u "不勾选则保留设置、登录状态与自动存档。"
  Pop $0
  SendMessage $0 ${WM_SETFONT} $MineTuneUnSmallFont 1
  SetCtlColors $0 "6B7280" "FFFFFF"

  GetDlgItem $0 $HWNDPARENT 1
  ${If} $0 <> 0
    SendMessage $0 ${WM_SETTEXT} 0 "STR:卸载"
  ${EndIf}

  nsDialogs::Show
FunctionEnd

Function un.MineTuneUnWelcomeLeave
  ${NSD_GetState} $MineTuneDeleteCheckbox $0
  ${If} $0 == 1
    StrCpy $MineTuneDeleteAppData "1"
  ${Else}
    StrCpy $MineTuneDeleteAppData "0"
  ${EndIf}
FunctionEnd
!endif

Var /GLOBAL MineTuneRemoveFailure
Var /GLOBAL MineTuneBackupDir

!macro customUnInit
  StrCpy $MineTuneDeleteAppData "0"
  ReadRegStr $0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "InstallLocation"
  ${If} $0 != ""
    Push "$0"
    Call un.MineTuneInstallDirLooksOwned
    Pop $1
    ${If} $1 == "1"
      StrCpy $INSTDIR "$0"
    ${EndIf}
  ${EndIf}
  ReadEnvStr $0 "MINETUNE_UNINSTALL_DELETE_APPDATA"
  ${If} $0 == "1"
    StrCpy $MineTuneDeleteAppData "1"
  ${EndIf}
  Call un.MineTuneValidateUninstallDir
!macroend

Function un.MineTuneInstallDirLooksOwned
  Exch $0
  StrCpy $1 "0"

  IfFileExists "$0\${MINETUNE_INSTALL_MARKER}" 0 +2
    StrCpy $1 "1"

  StrCpy $0 "$1"
  Exch $0
FunctionEnd

Function un.MineTuneNormalizeInstallDir
  Exch $0
  Push "$0"
  Call un.MineTuneTrimInstallDir
  Pop $0
  StrLen $4 "${MINETUNE_INSTALL_DIR_NAME}"
  StrLen $1 "$0"
  ${If} $1 == 2
    StrCpy $2 "$0" 1 1
    ${If} $2 == ":"
      StrCpy $0 "$0\${MINETUNE_INSTALL_DIR_NAME}"
    ${EndIf}
  ${ElseIf} $1 == 3
    StrCpy $2 "$0" 1 1
    StrCpy $3 "$0" 1 2
    ${If} $2 == ":"
    ${AndIf} $3 == "\"
      StrCpy $0 "$0${MINETUNE_INSTALL_DIR_NAME}"
    ${EndIf}
  ${EndIf}

  StrLen $1 "$0"
  IntOp $5 $4 + 1
  StrCpy $2 "$0" $5 -$5
  ${If} $1 < $5
  ${OrIf} $2 != "\${MINETUNE_INSTALL_DIR_NAME}"
  ${AndIf} $2 != "\${MINETUNE_INSTALL_DIR_NAME_LOWER}"
    StrCpy $0 "$0\${MINETUNE_INSTALL_DIR_NAME}"
  ${EndIf}
  Exch $0
FunctionEnd

Function un.MineTuneTrimInstallDir
  Exch $0

  trim:
    StrLen $1 "$0"
    ${If} $1 > 3
      StrCpy $2 "$0" 1 -1
      ${If} $2 == "\"
        StrCpy $0 "$0" -1
        Goto trim
      ${EndIf}
    ${EndIf}

  Exch $0
FunctionEnd

Function un.MineTuneValidateUninstallDir
  Push "$INSTDIR"
  Call un.MineTuneInstallDirLooksOwned
  Pop $0

  ${If} $0 != "1"
    ReadRegStr $2 HKCU "${MINETUNE_STABLE_REGISTRY_KEY}" InstallLocation
    Push "$2"
    Call un.MineTuneInstallDirLooksOwned
    Pop $1
    ${If} $1 == "1"
      StrCpy $INSTDIR "$2"
      StrCpy $0 "1"
    ${EndIf}
  ${EndIf}

  ${If} $0 != "1"
    ReadRegStr $2 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" InstallLocation
    Push "$2"
    Call un.MineTuneInstallDirLooksOwned
    Pop $1
    ${If} $1 == "1"
      StrCpy $INSTDIR "$2"
      StrCpy $0 "1"
    ${EndIf}
  ${EndIf}

  ${If} $0 != "1"
    ${If} ${FileExists} "D:\${MINETUNE_INSTALL_DIR_NAME}\${MINETUNE_INSTALL_MARKER}"
      StrCpy $INSTDIR "D:\${MINETUNE_INSTALL_DIR_NAME}"
      StrCpy $0 "1"
    ${ElseIf} ${FileExists} "C:\${MINETUNE_INSTALL_DIR_NAME}\${MINETUNE_INSTALL_MARKER}"
      StrCpy $INSTDIR "C:\${MINETUNE_INSTALL_DIR_NAME}"
      StrCpy $0 "1"
    ${ElseIf} ${FileExists} "$LOCALAPPDATA\Programs\${MINETUNE_INSTALL_DIR_NAME}\${MINETUNE_INSTALL_MARKER}"
      StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${MINETUNE_INSTALL_DIR_NAME}"
      StrCpy $0 "1"
    ${ElseIf} ${FileExists} "$PROGRAMFILES64\${MINETUNE_INSTALL_DIR_NAME}\${MINETUNE_INSTALL_MARKER}"
      StrCpy $INSTDIR "$PROGRAMFILES64\${MINETUNE_INSTALL_DIR_NAME}"
      StrCpy $0 "1"
    ${ElseIf} ${FileExists} "$PROGRAMFILES\${MINETUNE_INSTALL_DIR_NAME}\${MINETUNE_INSTALL_MARKER}"
      StrCpy $INSTDIR "$PROGRAMFILES\${MINETUNE_INSTALL_DIR_NAME}"
      StrCpy $0 "1"
    ${EndIf}
  ${EndIf}

  ${If} $0 != "1"
    Push "$EXEDIR"
    Call un.MineTuneInstallDirLooksOwned
    Pop $0
    ${If} $0 == "1"
      StrCpy $INSTDIR "$EXEDIR"
    ${EndIf}
  ${EndIf}

  Push "$INSTDIR"
  Call un.MineTuneTrimInstallDir
  Pop $0
  Push "$0"
  Call un.MineTuneInstallDirLooksOwned
  Pop $2
  ${If} $2 != "1"
    Push "$0"
    Call un.MineTuneNormalizeInstallDir
    Pop $1
    ${If} $0 != $1
      ${If} ${Silent}
        SetErrorLevel 2
        Quit
      ${EndIf}
      MessageBox MB_OK|MB_ICONSTOP "当前卸载路径不是 MineTune 专属目录，已阻止卸载以避免误删其它文件。$\r$\n$\r$\n当前路径：$INSTDIR$\r$\n安全路径应为：$1"
      SetErrorLevel 2
      Quit
    ${EndIf}
    StrCpy $INSTDIR "$1"
  ${Else}
    ; A moved/renamed install still carries the ownership marker. Allow the
    ; folder name to differ from MineTune so relocation does not strand it.
    StrCpy $INSTDIR "$0"
  ${EndIf}

  Push "$INSTDIR"
  Call un.MineTuneInstallDirLooksOwned
  Pop $0
  ${If} $0 != "1"
    ${If} ${Silent}
      SetErrorLevel 2
      Quit
    ${EndIf}
    MessageBox MB_OK|MB_ICONSTOP "无法确认当前目录属于 MineTune，已阻止卸载以避免误删其它文件。$\r$\n$\r$\n当前路径：$INSTDIR"
    SetErrorLevel 2
    Quit
  ${EndIf}
FunctionEnd

Function un.MineTuneHasLeftovers
  ; Returns 1/0 directly in $0; callers must not Pop a stack result.
  StrCpy $1 "0"
  FindFirst $0 $2 "$INSTDIR\*.*"
  loop:
    StrCmp $2 "" done
    StrCmp $2 "." next
    StrCmp $2 ".." next
    StrCpy $1 "1"
    Goto done
  next:
    FindNext $0 $2
    Goto loop
  done:
    FindClose $0
  StrCpy $0 $1
FunctionEnd

Function un.MineTuneRemoveInstalledFiles
  ; The uninstaller and the ownership marker are the only files a retry needs.
  ; RMDir would delete them before we know whether the removal succeeded.
  ; A running copy keeps its exe/dlls locked; close it first (silent
  ; uninstalls have no prompt).
  nsExec::Exec `"$SYSDIR\cmd.exe" /C taskkill /F /IM "${PRODUCT_FILENAME}.exe" /T`
  Pop $0
  Sleep 1200
  StrCpy $MineTuneBackupDir "$TEMP\MineTuneUninstallBackup"
  CreateDirectory "$MineTuneBackupDir"
  Delete "$MineTuneBackupDir\*.*"
  CopyFiles /SILENT "$INSTDIR\Uninstall MineTune.exe" "$MineTuneBackupDir\"
  CopyFiles /SILENT "$INSTDIR\${MINETUNE_INSTALL_MARKER}" "$MineTuneBackupDir\"

  StrCpy $R1 0
  MineTuneRemoveRetry:
    IntOp $R1 $R1 + 1
    SetOutPath $TEMP
    RMDir /r "$INSTDIR"
    Call un.MineTuneHasLeftovers
    ${If} $0 == "1"
    ${AndIf} $R1 < 6
      ; A closing app or an antivirus scan often releases the files a moment
      ; later; retry for several seconds before declaring failure.
      Sleep 1000
      Goto MineTuneRemoveRetry
    ${EndIf}

  ${If} $0 == "1"
    CreateDirectory "$INSTDIR"
    CopyFiles /SILENT "$MineTuneBackupDir\Uninstall MineTune.exe" "$INSTDIR\"
    CopyFiles /SILENT "$MineTuneBackupDir\${MINETUNE_INSTALL_MARKER}" "$INSTDIR\"
    DetailPrint "部分文件被占用，已保留卸载入口以便重试。"
  ${EndIf}
  RMDir /r "$MineTuneBackupDir"
  StrCpy $MineTuneRemoveFailure "$0"
FunctionEnd

Function un.MineTuneRemoveCustomCache
  ; The cache root is configurable. Read cache-settings.json as UTF-8 only
  ; when its app marker matches this build, then delete only cache directories
  ; stamped at creation time. A pre-existing folder that merely shares a cache
  ; name (or an older-version directory with no per-directory marker) is kept.
  ; The verified root is passed as UTF-16LE so non-ASCII Windows paths survive
  ; both PowerShell's console encoding and NSIS's command-line encoding.
  Delete "$TEMP\minetune-cache-root-probe.txt"
  nsExec::ExecToStack `powershell.exe -NoProfile -NonInteractive -Command "try { $$ErrorActionPreference = 'Stop'; $$root = ((Get-Content -LiteralPath (Join-Path $$env:APPDATA '${MINETUNE_INSTALL_DIR_NAME}\cache-settings.json') -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json).rootPath); $$marker = Join-Path $$root '.minetune-cache-root'; $$line = (Get-Content -LiteralPath $$marker -TotalCount 1 -Encoding UTF8 -ErrorAction Stop).Trim(); if ($$line -eq 'appId=${MINETUNE_MARKER_APP_ID}') { Set-Content -LiteralPath (Join-Path $$env:TEMP 'minetune-cache-root-probe.txt') -Value $$root -Encoding Unicode -NoNewline } } catch {}"`
  Pop $0
  Pop $1
  IfFileExists "$TEMP\minetune-cache-root-probe.txt" mineTuneCustomCacheReadRoot mineTuneCustomCacheDone
  mineTuneCustomCacheReadRoot:
    StrCpy $MineTuneCustomCacheRoot ""
    FileOpen $0 "$TEMP\minetune-cache-root-probe.txt" r
    IfErrors mineTuneCustomCacheDone
    FileReadUTF16LE $0 $MineTuneCustomCacheRoot
    FileClose $0
    IfFileExists "$MineTuneCustomCacheRoot\.minetune-cache-root" mineTuneCustomCacheFound mineTuneCustomCacheDone
  mineTuneCustomCacheFound:
    StrLen $2 "$MineTuneCustomCacheRoot"
    ${If} $2 < 4
      Goto mineTuneCustomCacheDone
    ${EndIf}
    DetailPrint "正在清理自定义缓存目录..."
    ${If} ${FileExists} "$MineTuneCustomCacheRoot\lyrics\.minetune-cache-dir"
      RMDir /r "$MineTuneCustomCacheRoot\lyrics"
    ${EndIf}
    ${If} ${FileExists} "$MineTuneCustomCacheRoot\chromium\.minetune-cache-dir"
      RMDir /r "$MineTuneCustomCacheRoot\chromium"
    ${EndIf}
    ${If} ${FileExists} "$MineTuneCustomCacheRoot\beatmaps\.minetune-cache-dir"
      RMDir /r "$MineTuneCustomCacheRoot\beatmaps"
    ${EndIf}
    ${If} ${FileExists} "$MineTuneCustomCacheRoot\native-helper-temp\.minetune-cache-dir"
      RMDir /r "$MineTuneCustomCacheRoot\native-helper-temp"
    ${EndIf}
    Delete "$MineTuneCustomCacheRoot\.minetune-cache-root"
    RMDir "$MineTuneCustomCacheRoot"
  mineTuneCustomCacheDone:
    Delete "$TEMP\minetune-cache-root-probe.txt"
FunctionEnd
!endif
