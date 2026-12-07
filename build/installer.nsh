; Tampilan installer balBul (Bahasa Indonesia). Dipakai electron-builder lewat "nsis.include".

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    ; halaman terakhir setelah instal selesai
    !define MUI_FINISHPAGE_TITLE "balBul siap menemanimu!"
    !define MUI_FINISHPAGE_TEXT "balBul sudah terpasang di komputermu.$\r$\n$\r$\nMasuk dengan akun balBul supaya to-do, pengingat, dan chat tersinkron dengan HP.$\r$\n$\r$\nTips: klik 1x robot untuk ngobrol, klik 2x untuk buka Dashboard."
    !define MUI_FINISHPAGE_RUN_TEXT "Buka balBul sekarang"
  !endif
!macroend

; halaman sapaan pertama
!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Halo! Aku balBul"
  !define MUI_WELCOMEPAGE_TEXT "Asisten reminder kecil yang tinggal di desktopmu.$\r$\n$\r$\nNggak usah ribet setel alarm: cukup chat aku, nanti aku yang bikinin to-do dan pengingatnya.$\r$\n$\r$\nKlik Lanjut untuk mulai memasang balBul."
  !insertmacro MUI_PAGE_WELCOME
!macroend

; halaman sapaan saat menghapus balBul
!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Yah, mau pisah sama balBul?"
  !define MUI_WELCOMEPAGE_TEXT "Wizard ini akan menghapus balBul dari komputermu.$\r$\n$\r$\nTenang, to-do dan pengingat yang sudah tersinkron di akun balBul tetap aman dan bisa dibuka lagi dari web atau HP.$\r$\n$\r$\nKlik Lanjut untuk melanjutkan."
  !insertmacro MUI_UNPAGE_WELCOME
!macroend
