; PokeTide NSIS additions (electron-builder include, nsis.include in package.json).
; Uninstall removes the desktop and Start-menu shortcuts itself, before the program folder, so a silent uninstall never leaves a
; dangling shortcut (desktop stand run 45651940740). Skipped when an update runs the old uninstaller: the new installer
; recreates the shortcuts. User data is untouched (deleteAppDataOnUninstall stays false).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    WinShell::UninstShortcut "$DESKTOP\${SHORTCUT_NAME}.lnk"
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
    WinShell::UninstShortcut "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"
    Delete "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"
  ${endIf}
!macroend
