// 純記憶體測試；不連線 Google，不接觸正式會員或獎券。
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const tables=new Map(),props=new Map();let held=false,blocked=false,failFlush=false;
const plain=v=>typeof v==='string'&&v.startsWith("'")?v.slice(1):v;
function create(name){const rows=[];const sheet={getName:()=>name,rows,setFrozenRows(){},getDataRange:()=>({getValues:()=>rows.map(r=>[...r])}),appendRow:r=>{assert.ok(held,'寫入必須持有鎖');rows.push(r.map(plain));},getRange:(r,c,h,w)=>({getValues:()=>Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>rows[r+i-1]?.[c+j-1]??'')),setValues:values=>values.forEach((row,i)=>{rows[r+i-1]||=[];row.forEach((v,j)=>rows[r+i-1][c+j-1]=plain(v));})})};tables.set(name,sheet);return sheet;}
const context=vm.createContext({console,Date,SpreadsheetApp:{openById:()=>({getSheetByName:n=>tables.get(n),insertSheet:create}),flush(){if(failFlush){failFlush=false;throw Error('模擬回應中斷');}}},LockService:{getScriptLock:()=>({waitLock(){assert.equal(held,false);held=true;},tryLock(){if(blocked||held)return false;held=true;return true;},releaseLock(){held=false;}})},PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)})},Utilities:{Charset:{UTF_8:'UTF-8'},getUuid:()=>crypto.randomUUID(),base64EncodeWebSafe:v=>Buffer.from(v).toString('base64url'),base64DecodeWebSafe:v=>Buffer.from(v,'base64url'),newBlob:v=>({getDataAsString:()=>Buffer.from(v).toString('utf8')}),computeHmacSha256Signature:(s,k)=>crypto.createHmac('sha256',k).update(s).digest()},ContentService:{MimeType:{JSON:'json'},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})}});
const source=fs.readFileSync('google-apps-script/Code.gs','utf8');
vm.runInContext(source+`\nfindSession=t=>['A','B'].includes(t)?t:null;findMember=id=>({row:[id,'','','','','','','','M-'+id]});`,context);
const run=s=>vm.runInContext(s,context),call=d=>{context.input=d;return run('cardClaim(input)');};
run('setupCardClaims()');run('setupCardClaims()');assert.equal(tables.size,3);
const activities=tables.get('刮卡活動').rows,prizes=tables.get('刮卡獎項').rows,claims=tables.get('刮卡領獎紀錄').rows;
activities.push(['TEST','測試活動','是']);prizes.push(['TEST','P5','刮卡5張',5,'是']);
assert.throws(()=>run(`issueCardCredential_('TEST','P5','${'a'.repeat(32)}')`),/SIGNING_KEY/);
props.set('CARD_CLAIM_SIGNING_KEY','c'.repeat(64));
const credential=run(`issueCardCredential_('TEST','P5','${'a'.repeat(32)}')`);
assert.equal(credential,run(`issueCardCredential_('TEST','P5','${'a'.repeat(32)}')`));assert.equal(claims.length,1);
const base={token:'A',credential,operation:'status'};
assert.equal(call(base).status,'available');assert.equal(claims.length,1);
assert.throws(()=>call({...base,token:'bad'}),/登入/);
assert.throws(()=>call({...base,credential:credential.slice(0,-3)+'AAA'}),/無效/);
const parts=credential.split('.');const payload=JSON.parse(Buffer.from(parts[0],'base64url'));payload[5]=999;
assert.throws(()=>call({...base,credential:Buffer.from(JSON.stringify(payload)).toString('base64url')+'.'+parts[1]}),/無效/);
blocked=true;assert.throws(()=>call({...base,operation:'claim'}),/稍後/);blocked=false;assert.equal(claims.length,1);
const first=call({...base,operation:'claim',memberCode:'FAKE',quantity:999});assert.equal(first.prize.quantity,5);assert.equal(claims.length,2);assert.equal(claims[1][5],'M-A');
assert.equal(call({...base,operation:'claim'}).claimId,first.claimId);assert.equal(call(base).claimId,first.claimId);
const other=call({...base,token:'B',operation:'claim'});assert.equal(other.status,'already_claimed');assert.deepEqual(Object.keys(other).sort(),['message','status']);assert.equal(claims.length,2);
activities[1][2]='否';assert.equal(call(base).status,'claimed');
activities[1][2]='是';
const next=run(`issueCardCredential_('TEST','P5','${'b'.repeat(32)}')`);activities[1][2]='否';assert.throws(()=>call({...base,credential:next,operation:'claim'}),/未開放/);activities[1][2]='是';
// 儲存已發生但回應失敗：重試只回傳既有紀錄，不新增第二筆。
failFlush=true;assert.throws(()=>call({...base,credential:next,operation:'claim'}),/回應中斷/);assert.equal(claims.length,3);assert.equal(call({...base,credential:next,operation:'claim'}).status,'claimed');assert.equal(claims.length,3);
assert.equal(held,false);
// 公開路由不能簽發券；GET 不會進入領取操作。
context.input={action:'issueCardCredential_',campaign:'TEST'};assert.equal(run('handleMember(input)').ok,false);
context.input={parameter:{action:'cardClaim',operation:'claim',credential}};assert.equal(run('doGet(input)').ok,true);assert.equal(claims.length,3);
const old= require('node:child_process').execFileSync('git',['show','HEAD:google-apps-script/Code.gs'],{encoding:'utf8'});
const section=s=>s.slice(s.indexOf('function issueShipmentPrizeLink()'),s.indexOf('function chooseShipmentPrize')).replace(/\r\n/g,'\n');
assert.equal(section(source),section(old),'原出貨抽獎簽發及領獎邏輯必須保留');
console.log('通過：初始化不覆寫、簽發不落表、預覽不寫入、簽章竄改拒絕、登入驗證、鎖競爭拒絕、同會員重試、跨會員拒絕與個資隔離、停用、寫入後回應中斷重試、GET不領獎、管理簽發不公開、原出貨抽獎程式保留。');
console.log('限制：使用記憶體與鎖替身；尚未在 Apps Script 雲端並發實測。');

// 匯入與序號同步整合測試，仍只使用記憶體資料。
let syncFailure=false;
function decorate(s){
 s.getLastRow=()=>s.rows.length;s.hideColumns=()=>{};s.setColumnWidths=()=>{};s.setColumnWidth=()=>{};
 const old=s.getRange;
 s.getRange=(r,c,h=1,w=1)=>{const range=old(r,c,h,w),set=range.setValues;range.setValues=values=>{if(c===6&&syncFailure){syncFailure=false;throw Error('模擬分頁同步中斷');}set(values);return range;};range.setValue=v=>range.setValues([[v]]);for(const name of ['setFontWeight','setBackground','setNumberFormat'])range[name]=()=>range;return range;};return s;
}
for(const s of tables.values())decorate(s);
context.SpreadsheetApp.openById=()=>({getSheetByName:n=>tables.get(n),insertSheet:n=>decorate(create(n))});
context.testHash=s=>crypto.createHash('sha256').update(s).digest('hex');run('sha256=s=>testHash(s)');
const importData=[{name:'Sheet1',values:[[40,1,28,'送同刮數(2張)'],[80,2,3,'送同刮數(5張)'],[40,1,48,'送同刮數(2張)']]}];
const invokeImport=(campaign,data=importData)=>{context.importData=data;context.campaign=campaign;return run('cardImportRows_(campaign,importData,"test.xlsx")');};
let imported=invokeImport('IMPORT_TEST');assert.equal(imported.inserted,3);assert.equal(imported.sheets.join(','),'40刮,80刮');
assert.equal(tables.get('40刮').rows[1][4],'40-1-28');assert.equal(tables.get('40刮').rows[2][4],'40-1-48');assert.equal(claims.length,3);
imported=invokeImport('IMPORT_TEST');assert.equal(imported.inserted,0);assert.equal(imported.skipped,3);
const countAll=()=>[...tables.values()].reduce((n,s)=>n+s.rows.length,0);const beforeInvalid=countAll();
assert.throws(()=>invokeImport('OTHER_ACTIVITY'),/已存在/);assert.equal(countAll(),beforeInvalid);
assert.throws(()=>invokeImport('IMPORT_TEST',[{name:'Sheet1',values:[[40,1,28,'送同刮數(5張)']]}]),/不同/);
assert.throws(()=>invokeImport('IMPORT_TEST',[{name:'Sheet1',values:[[40,1,99,'多送A4(2張)']]}]),/明確對應/);
assert.throws(()=>invokeImport('IMPORT_TEST',[{name:'Sheet1',values:[[40,1,99,'送同刮數(2張)'],[40,1,99,'送同刮數(2張)']]}]),/重複/);
assert.throws(()=>invokeImport('IMPORT_TEST',[{name:'Sheet1',values:[[40,1,99,'送同刮數(2張)','舊姓名']]}]),/額外資料/);assert.equal(countAll(),beforeInvalid);
const registeredCredential=run("issueRegisteredCardCredential_('IMPORT_TEST','40-1-28')");
const registered={token:'A',operation:'status',credential:registeredCredential};
assert.equal(call(registered).prize.name,'40刮刮卡2張');assert.equal(tables.get('40刮').rows[1][5],'未領獎');assert.equal(claims.length,3);
const got=call({...registered,operation:'claim',serial:'80-2-3'});assert.equal(got.status,'claimed');assert.equal(claims.length,4);
assert.equal(tables.get('40刮').rows[1][5],'已領獎');assert.equal(tables.get('40刮').rows[1][6],'M-A');assert.equal(tables.get('80刮').rows[1][5],'未領獎');
assert.equal(call({...registered,operation:'claim'}).claimId,got.claimId);assert.equal(call({...registered,token:'B',operation:'claim'}).status,'already_claimed');assert.equal(claims.length,4);
invokeImport('IMPORT_TEST');assert.equal(tables.get('40刮').rows[1][5],'已領獎');assert.equal(tables.get('40刮').rows[1][6],'M-A');
const secondRegistered=run("issueRegisteredCardCredential_('IMPORT_TEST','40-1-48')");syncFailure=true;
assert.throws(()=>call({token:'A',credential:secondRegistered,operation:'claim'}),/同步中斷/);assert.equal(claims.length,5);assert.equal(tables.get('40刮').rows[2][5],'未領獎');
call({token:'A',credential:secondRegistered,operation:'claim'});assert.equal(claims.length,5);assert.equal(tables.get('40刮').rows[2][5],'已領獎');
assert.equal(held,false);
console.log('通過：依刮數分頁、原組內列序、重匯去重、不覆寫兌獎狀態、活動／獎項衝突全檔拒絕、未知獎項拒絕、舊登記表拒絕、v2序號綁定、正確分頁更新、隱私及同步失敗後重試修復。');

// 獨立資料表設定：會員／訂單仍屬原表，刮卡讀寫跟隨設定，設定遺失不得靜默回舊表。
const realOpen=context.SpreadsheetApp.openById;let lastOpened='';
context.SpreadsheetApp.openById=id=>{lastOpened=id;return realOpen(id);};
props.set('CARD_DATA_SPREADSHEET_ID','isolated-register');run("cardRows_('刮卡領獎紀錄')");assert.equal(lastOpened,'isolated-register');
props.set('CARD_DATA_MIGRATED','yes');props.delete('CARD_DATA_SPREADSHEET_ID');assert.throws(()=>run('cardSpreadsheet_()'),/設定遺失/);
props.delete('CARD_DATA_MIGRATED');run('cardSpreadsheet_()');assert.notEqual(lastOpened,'isolated-register');context.SpreadsheetApp.openById=realOpen;
console.log('通過：獨立兌獎資料表路由、遷移後設定遺失停止處理、切換前相容。');
const links=tables.get('領獎網址').rows;assert.ok(links.length>1);const savedLinks=JSON.stringify(links);const oldClaimCount=claims.length;invokeImport('IMPORT_TEST');assert.equal(JSON.stringify(links),savedLinks);assert.equal(claims.length,oldClaimCount);const issuedUrl=links.find(r=>r[1]==='40-1-28')[5];context.linkCredential=issuedUrl.split('code=')[1];assert.equal(run('cardResolveEntry_(linkCredential).serial'),'40-1-28');assert.equal(run('cardResolveEntry_(linkCredential).quantity'),2);assert.equal(run("handleMember({action:'cardIssueLinks_'}).ok"),false);console.log('通過：匯入自動簽發網址、重匯網址及日期不變、對應序號獎項正確、簽發不新增領獎紀錄、公開 API 不可簽發。');
// 新表選單：電腦及 Drive 入口共用同一匯入程式庫。
const menuSource=fs.readFileSync('google-apps-script/card-register-menu/Code.gs','utf8'),menuItems=[];let activeId='1vWmUPsRmbgW-nWd5ZjMJEVs83hNDuvnAbAqyYoNb1Vo',libraryCalls=0,dialogs=0;
const uiMenu={addItem:(label,fn)=>{menuItems.push([label,fn]);return uiMenu;},addToUi:()=>{}};
const mc=vm.createContext({SpreadsheetApp:{getActiveSpreadsheet:()=>({getId:()=>activeId}),getUi:()=>({createMenu:()=>uiMenu,showModalDialog:()=>dialogs++})},HtmlService:{createHtmlOutputFromFile:()=>({setWidth(){return this;},setHeight(){return this;}})},LonglaiBackend:{importCardWinnerExcelFromRegister:()=>++libraryCalls,previewCardWinnerUpload:()=>++libraryCalls,previewCardWinnerDrive:()=>++libraryCalls}});
vm.runInContext(menuSource,mc);vm.runInContext('onOpen()',mc);assert.ok(menuItems.some(([label])=>label==='匯入刮卡中獎 Excel'));vm.runInContext('importCardWinnerExcel()',mc);assert.equal(dialogs,1);assert.equal(libraryCalls,0);vm.runInContext('importCardWinnerDriveLink()',mc);assert.equal(libraryCalls,1);vm.runInContext('previewWinnerExcel({campaign:"TEST",sourceMode:"local",winnerFile:{}})',mc);vm.runInContext('previewWinnerExcel({campaign:"TEST",sourceMode:"drive",driveLink:"test"})',mc);assert.equal(libraryCalls,3);activeId='wrong';assert.throws(()=>vm.runInContext('importCardWinnerExcel()',mc),/兌獎管理/);
const manifest=JSON.parse(fs.readFileSync('google-apps-script/card-register-menu/appsscript.json','utf8'));assert.equal(manifest.dependencies.libraries[0].version,'20');assert.equal(manifest.dependencies.libraries[0].developmentMode,false);
// 預覽使用私人暫存副本、綁定帳號及期限；確認前不改正式資料。
const previewFiles=new Map();let fileCounter=0,owner='ownerA';
context.Session={getTemporaryActiveUserKey:()=>owner};
context.PropertiesService.getScriptProperties=()=>({getProperty:k=>props.get(k),getProperties:()=>Object.fromEntries(props),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)});
context.MimeType={GOOGLE_SHEETS:'sheets'};
const blob={getName:()=> 'test.xlsx',getBytes:()=>[80,75,3,4,0]};context.uploadBlob=blob;
function addPreviewFile(name,values,mime='sheets'){const id='preview-file-'+(++fileCounter);const f={id,name,values,trashed:false,getName:()=>name,getMimeType:()=>mime,getSize:()=>5,getBlob:()=>blob,getId:()=>id,setTrashed:v=>f.trashed=v,makeCopy:n=>addPreviewFile(n,JSON.parse(JSON.stringify(values)))};previewFiles.set(id,f);return f;}
context.Drive={Files:{create:meta=>({id:addPreviewFile(meta.name,JSON.parse(JSON.stringify(importData))).id})}};
context.DriveApp={getFileById:id=>{assert.ok(previewFiles.has(id));return previewFiles.get(id);}};
const previousOpen=context.SpreadsheetApp.openById;
context.SpreadsheetApp.openById=id=>previewFiles.has(id)?{getSheets:()=>previewFiles.get(id).values.map(s=>({getName:()=>s.name,getDataRange:()=>({getValues:()=>s.values})}))}:previousOpen(id);
context.SpreadsheetApp.getActiveSpreadsheet=()=>({getId:()=>activeId});
// 原 mock 沒有 getId，補上實際兌獎表識別。
const openWithFiles=context.SpreadsheetApp.openById;context.SpreadsheetApp.openById=id=>{const ss=openWithFiles(id);ss.getId=()=>id;return ss;};activeId=run('SPREADSHEET_ID');
const formalSnapshot=()=>JSON.stringify([...tables].map(([k,v])=>[k,v.rows]));const beforePreview=formalSnapshot();
let preview=run("previewCardWinnerUpload('IMPORT_TEST',uploadBlob)");assert.equal(preview.total,3);assert.equal(formalSnapshot(),beforePreview);context.previewTicket=preview.ticket;
owner='ownerB';assert.throws(()=>run('confirmCardWinnerPreview(previewTicket)'),/不屬於/);owner='ownerA';
run('cancelCardWinnerPreview(previewTicket)');assert.equal(formalSnapshot(),beforePreview);assert.equal([...previewFiles.values()].filter(f=>!f.trashed).length,0);
preview=run("previewCardWinnerUpload('IMPORT_TEST',uploadBlob)");context.previewTicket=preview.ticket;const outcome=run('confirmCardWinnerPreview(previewTicket)');assert.equal(outcome.inserted,0);assert.equal(outcome.skipped,3);assert.equal(outcome.links.reused,3);assert.equal(formalSnapshot(),beforePreview);assert.throws(()=>run('confirmCardWinnerPreview(previewTicket)'),/預覽已結束/);
context.badBlob={getName:()=> 'bad.txt',getBytes:()=>[]};assert.throws(()=>run("previewCardWinnerUpload('IMPORT_TEST',badBlob)"),/xlsx/);context.badBlob={getName:()=> 'fake.xlsx',getBytes:()=>[1,2,3,4]};assert.throws(()=>run("previewCardWinnerUpload('IMPORT_TEST',badBlob)"),/有效/);context.badBlob={getName:()=> 'huge.xlsx',getBytes:()=>new Array(5*1024*1024+1)};assert.throws(()=>run("previewCardWinnerUpload('IMPORT_TEST',badBlob)"),/5 MB/);
preview=run("previewCardWinnerUpload('IMPORT_TEST',uploadBlob)");context.previewTicket=preview.ticket;const key='CARD_IMPORT_PREVIEW:'+preview.ticket,meta=JSON.parse(props.get(key));meta.expiresAt=0;props.set(key,JSON.stringify(meta));assert.throws(()=>run('confirmCardWinnerPreview(previewTicket)'),/15 分鐘/);assert.ok(previewFiles.get(meta.sourceId).trashed);
preview=run("previewCardWinnerUpload('IMPORT_TEST',uploadBlob)");context.previewTicket=preview.ticket;const changed=JSON.parse(props.get('CARD_IMPORT_PREVIEW:'+preview.ticket));previewFiles.get(changed.sourceId).values[0].values[0][2]=999;assert.throws(()=>run('confirmCardWinnerPreview(previewTicket)'),/已變更/);run('cancelCardWinnerPreview(previewTicket)');
// Drive 原檔不會被清理；只有本程式新建副本會移垃圾桶。
const original=addPreviewFile('original',JSON.parse(JSON.stringify(importData)));previewFiles.set('original-file-abcdefghijklmnop',original);context.driveInput='original-file-abcdefghijklmnop';preview=run("previewCardWinnerDrive('IMPORT_TEST',driveInput)");context.previewTicket=preview.ticket;run('cancelCardWinnerPreview(previewTicket)');assert.equal(original.trashed,false);assert.equal(formalSnapshot(),beforePreview);
for(const action of ['previewCardWinnerUpload','previewCardWinnerDrive','confirmCardWinnerPreview','cancelCardWinnerPreview']){context.testAction=action;assert.equal(run('handleMember({action:testAction}).ok'),false);}
const html=fs.readFileSync('google-apps-script/card-register-menu/ImportExcel.html','utf8');new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
console.log('通過：雙來源選單、預覽不寫入、取消清暫存、帳號隔離、逾時、內容變更拒絕、錯誤副檔名／偽檔／過大拒絕、重匯沿用、Drive 原檔保留、管理功能不公開。');
const simpleRows=[{name:'Sheet1',values:[[60,9,901,'送同刮數(2張)'],[60,9,902,'送同刮數(2張)']]}];
invokeImport('SIMPLE_TEST',simpleRows);
const simpleLinks=links.filter(r=>r[0]==='SIMPLE_TEST');assert.equal(simpleLinks.length,2);
const simpleCode=simpleLinks[0][5].split('code=')[1];assert.match(simpleCode,/^R3_[a-f0-9]{64}$/);assert.notEqual(simpleCode,simpleLinks[1][5].split('code=')[1]);
assert.ok(!simpleLinks[0][5].includes('60-9-901')); // 網址不放可讀序號或獎項
const status=call({token:'A',code:simpleCode,operation:'status'});assert.equal(status.serial,'60-9-901');assert.equal(status.prize.quantity,2);
const beforeSimple=claims.length;const simpleClaim=call({token:'A',code:simpleCode,operation:'claim',quantity:999});assert.equal(simpleClaim.prize.quantity,2);assert.equal(claims.length,beforeSimple+1);
const legacyForSame=run("issueRegisteredCardCredential_('SIMPLE_TEST','60-9-901')");
assert.equal(call({token:'A',credential:legacyForSame,operation:'claim'}).claimId,simpleClaim.claimId);assert.equal(call({token:'B',credential:legacyForSame,operation:'claim'}).status,'already_claimed');assert.equal(claims.length,beforeSimple+1);
const legacyFirst=run("issueRegisteredCardCredential_('SIMPLE_TEST','60-9-902')");call({token:'B',credential:legacyFirst,operation:'claim'});
assert.equal(call({token:'A',code:simpleLinks[1][5].split('code=')[1],operation:'claim'}).status,'already_claimed');
assert.throws(()=>call({token:'A',code:'R3_'+'0'.repeat(64),operation:'claim'}),/不存在/);
const oldExport=JSON.stringify(links);invokeImport('SIMPLE_TEST',simpleRows);assert.equal(JSON.stringify(links),oldExport);
// 匯出清單可刪，但永久對照和領獎紀錄留著；重匯仍是同一碼。
for(let i=links.length-1;i>0;i--)if(links[i][0]==='SIMPLE_TEST')links.splice(i,1);
const afterClaims=claims.length;invokeImport('SIMPLE_TEST',simpleRows);assert.equal(links.find(r=>r[0]==='SIMPLE_TEST'&&r[1]==='60-9-901')[5],simpleLinks[0][5]);assert.equal(claims.length,afterClaims);
// 既有舊版匯出網址不改寫。
const legacyRecord=links.find(r=>r[0]==='IMPORT_TEST'&&r[1]==='40-1-28');legacyRecord[5]='https://minihorsewang.github.io/longlaigua/#card-claim?credential='+registeredCredential;
const legacySaved=JSON.stringify(legacyRecord);invokeImport('IMPORT_TEST');assert.equal(JSON.stringify(legacyRecord),legacySaved);
assert.equal(run("handleMember({action:'cardIssueRandomCode_'}).ok"),false);assert.equal(held,false);
console.log('通過：簡化碼僅含隨機值、各券不同、後台查獎、無效碼拒絕、新舊碼雙向防重領、舊網址保留、重匯沿用及匯出清單刪除後仍沿用原碼；全程記憶體測試。');
