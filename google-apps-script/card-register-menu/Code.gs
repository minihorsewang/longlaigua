/** 綁定兌獎表；所有名單檢查、簽章與鎖仍由共用後台處理。 */
function onOpen(){
  SpreadsheetApp.getUi().createMenu('龍來刮')
    .addItem('匯入刮卡中獎 Excel','importCardWinnerExcel')
    .addItem('Google Drive 連結匯入（原視窗）','importCardWinnerDriveLink')
    .addItem('匯入使用說明','showCardImportHelp').addToUi();
}
function requireCardRegister_(){
  if(SpreadsheetApp.getActiveSpreadsheet().getId()!=='1vWmUPsRmbgW-nWd5ZjMJEVs83hNDuvnAbAqyYoNb1Vo')throw new Error('請在龍來刮－刮卡兌獎管理執行');
}
function importCardWinnerExcel(){
  requireCardRegister_();
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutputFromFile('ImportExcel').setWidth(600).setHeight(660),'匯入刮卡中獎 Excel');
}
function importCardWinnerDriveLink(){requireCardRegister_();return LonglaiBackend.importCardWinnerExcelFromRegister();}
function previewWinnerExcel(form){
  requireCardRegister_();if(!form)throw new Error('請選擇匯入來源');
  const campaign=String(form.campaign||'').trim();
  if(form.sourceMode==='local')return LonglaiBackend.previewCardWinnerUpload(campaign,form.winnerFile);
  if(form.sourceMode==='drive')return LonglaiBackend.previewCardWinnerDrive(campaign,form.driveLink);
  throw new Error('請選擇電腦檔案或 Google Drive');
}
function confirmWinnerExcel(ticket){requireCardRegister_();return LonglaiBackend.confirmCardWinnerPreview(ticket);}
function cancelWinnerExcel(ticket){requireCardRegister_();return LonglaiBackend.cancelCardWinnerPreview(ticket);}
function showCardImportHelp(){SpreadsheetApp.getUi().alert('匯入使用說明','選擇本表「龍來刮 → 匯入刮卡中獎 Excel」。輸入活動代碼，從電腦選取 .xlsx（最多 5 MB），或貼上 Google Drive 檔案連結。先預覽再確認匯入。預覽不會寫入正式名單，取消會清除私人暫存。匯入後在各刮數頁查看名單，「領獎網址」F 欄複製連結。同批重匯使用相同活動代碼，不會重設領獎狀態。',SpreadsheetApp.getUi().ButtonSet.OK);}
