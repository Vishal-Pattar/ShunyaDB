!macro NSIS_HOOK_POSTINSTALL
  ; Notify Windows Shell to refresh cached shortcut/executable icons immediately after install/upgrade.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
