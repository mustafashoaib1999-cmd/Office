; Qalam Office installer hooks (NSIS). Tauri registers the file associations with the
; app's own icon; this gives each document type its own icon in File Explorer, like a
; desktop office suite: blue page for .docx, green grid for .xlsx/.csv, red PDF for .pdf.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\QalamOffice.Document\DefaultIcon" "" "$INSTDIR\filetypes\docx.ico,0"
  WriteRegStr SHCTX "Software\Classes\QalamOffice.Workbook\DefaultIcon" "" "$INSTDIR\filetypes\xlsx.ico,0"
  WriteRegStr SHCTX "Software\Classes\QalamOffice.Csv\DefaultIcon" "" "$INSTDIR\filetypes\csv.ico,0"
  WriteRegStr SHCTX "Software\Classes\QalamOffice.Pdf\DefaultIcon" "" "$INSTDIR\filetypes\pdf.ico,0"
  ; Tell Explorer to redraw file icons now (SHCNE_ASSOCCHANGED, SHCNF_FLUSH).
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)"
!macroend
