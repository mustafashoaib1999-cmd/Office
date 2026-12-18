; Qalam Office installer hooks (NSIS).
;
; 1. File-type icons: Tauri registers the file associations with the app's own icon; this gives
;    each document type its own icon in File Explorer: blue page for .docx, green grid for
;    .xlsx/.csv, red PDF for .pdf.
; 2. Right-click > New > "Document" / "Spreadsheet" (Desktop and File Explorer).
;    Explorer copies the blank template named in ShellNew\FileName into the folder and names it
;    after the type ("New Document.docx", "New Spreadsheet.xlsx"), adding " (2)" etc. itself so nothing is
;    overwritten. The entries live under our own ProgID (.docx\QalamOffice.Document\ShellNew), so
;    they only apply while Qalam Office is the registered handler; other applications' keys
;    (for example Microsoft Office's own ShellNew key) are never changed or removed.
;
; SHCTX is HKLM for a per-machine install and HKCU for a per-user one, like Tauri's own keys.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\QalamOffice.Document\DefaultIcon" "" "$INSTDIR\filetypes\docx.ico,0"
  WriteRegStr SHCTX "Software\Classes\QalamOffice.Workbook\DefaultIcon" "" "$INSTDIR\filetypes\xlsx.ico,0"
  WriteRegStr SHCTX "Software\Classes\QalamOffice.Csv\DefaultIcon" "" "$INSTDIR\filetypes\csv.ico,0"
  WriteRegStr SHCTX "Software\Classes\QalamOffice.Pdf\DefaultIcon" "" "$INSTDIR\filetypes\pdf.ico,0"

  ; Names shown in the New menu and used for new files.
  WriteRegStr SHCTX "Software\Classes\QalamOffice.Document" "FriendlyTypeName" "Document"
  WriteRegStr SHCTX "Software\Classes\QalamOffice.Workbook" "FriendlyTypeName" "Spreadsheet"
  WriteRegStr SHCTX "Software\Classes\.docx\QalamOffice.Document\ShellNew" "FileName" "$INSTDIR\templates\New Document.docx"
  WriteRegStr SHCTX "Software\Classes\.xlsx\QalamOffice.Workbook\ShellNew" "FileName" "$INSTDIR\templates\New Spreadsheet.xlsx"

  ; Tell Explorer to reload file types now (SHCNE_ASSOCCHANGED, SHCNF_FLUSH).
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey SHCTX "Software\Classes\.docx\QalamOffice.Document"
  DeleteRegKey SHCTX "Software\Classes\.xlsx\QalamOffice.Workbook"
  DeleteRegValue SHCTX "Software\Classes\QalamOffice.Document" "FriendlyTypeName"
  DeleteRegValue SHCTX "Software\Classes\QalamOffice.Workbook" "FriendlyTypeName"
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)"
!macroend
