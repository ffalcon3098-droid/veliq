!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "veliq" '"$INSTDIR\veliq.exe"'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "WindowsDock"
  IfFileExists "$APPDATA\com.veliq.dock\dock_settings.json" +2 0
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "veliq"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  IfFileExists "$INSTDIR\veliq.exe" 0 +2
    ExecWait '"$INSTDIR\veliq.exe" --restore-taskbar'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "veliq"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "WindowsDock"
  Delete "$LOCALAPPDATA\veliq\taskbar_recovery.json"
!macroend
