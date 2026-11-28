// 所有試算表、登入與 Drive 均為記憶體替身，不呼叫正式 API。
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const tables = new Map(), files = new Map(), cache = new Map(), props = new Map();
const plain = v => typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v;
function sheet(name) {
  const rows = [];
  const s = { rows, getName:()=>name, getDataRange:()=>({getValues:()=>rows.map(r=>[...r])}),
    appendRow:r=>rows.push(r.map(plain)), setFrozenRows(){},
    getRange:(r,c,h=1,w=1)=>({getValues:()=>Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>rows[r+i-1]?.[c+j-1] ?? '')),
      setFontWeight(){return this;},setValue(v){rows[r-1][c-1]=plain(v);return this;},
      setValues(values){values.forEach((row,i)=>row.forEach((v,j)=>{ rows[r+i-1] ||= []; rows[r+i-1][c+j-1]=plain(v); }));return this;}}) };
  tables.set(name,s); return s;
}
const context = vm.createContext({console, Date, Set, Map,
  SpreadsheetApp:{openById:()=>({getSheetByName:n=>tables.get(n),insertSheet:sheet}),flush(){}},
  LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
  DriveApp:{Access:{ANYONE_WITH_LINK:'public',PRIVATE:'private'},Permission:{VIEW:'view'},
    createFolder:()=>({getId:()=> 'folder-test'}),getFileById:id=>files.get(id),
    getFolderById:()=>({createFile:()=>{const id='file_'+crypto.randomUUID();const file={getId:()=>id,setSharing:a=>{file.access=a;},setTrashed:v=>{file.trashed=v;}};files.set(id,file);return file;}})},
  Utilities:{getUuid:()=>crypto.randomUUID(),base64Decode:s=>[...Buffer.from(s,'base64')],newBlob:bytes=>bytes,formatDate:d=>d.toISOString().slice(0,10)},
  ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>JSON.parse(text)})},
  Maps:{newGeocoder:()=>({setLanguage(){return this;},setRegion(){return this;},geocode:()=>({status:'OK',results:[{geometry:{location:{lat:25.01,lng:121.46}}}]})})},
});
const backend=fs.readFileSync('google-apps-script/Code.gs','utf8');
vm.runInContext(backend+`\nfindSession=token=>['A','B'].includes(token)?token:null; findMember=id=>id?{row:[id,'測試LINE','私密姓名','0900000000','secret@example.com',0,'','','PRIVATE-CODE']}:null; sha256=text=>text;`,context);
const run = source=>vm.runInContext(source,context);
const invoke=(name,data)=>{context.input=data;return run(`${name}(input)`);};
run('setupStationMap()'); run('setupStationMap()'); assert.equal(tables.size,4);
assert.equal(props.get('STATION_PHOTO_FOLDER_ID'),'folder-test');
assert.equal(run(`stationKey('台北市 中山路１２號') === stationKey('臺北市中山路12號')`),true);
assert.notEqual(run(`stationKey('臺北市中山路12號1樓')`),run(`stationKey('臺北市中山路12號2樓')`));
const id=crypto.randomUUID(); const base={token:'A',postId:id,address:'台北市中山區測試路１２號',lat:25.01,lng:121.46,name:'',description:'測試分享',youtube:'https://youtu.be/test',photos:[],keepPhotos:[],consent:true};
assert.throws(()=>invoke('saveStationPost',{...base,token:'invalid'}),/請先登入/);
assert.throws(()=>invoke('saveStationPost',{...base,consent:false}),/同意/);
assert.throws(()=>invoke('saveStationPost',{...base,youtube:'https://youtube.com.evil.test/x'}),/YouTube/);
assert.throws(()=>invoke('saveStationPost',{...base,youtube:''}),/至少/);
assert.throws(()=>invoke('saveStationPost',{...base,lat:0}),/臺灣/);
assert.throws(()=>invoke('saveStationPost',{...base,photos:Array(6).fill('x')}),/5 張/);
assert.throws(()=>invoke('saveStationPost',{...base,photos:['data:image/jpeg;base64,YWJj']}),/JPEG/);
const first=invoke('saveStationPost',base); assert.ok(first.stationId);
assert.equal(tables.get('站點').rows.length,2); assert.equal(tables.get('站點').rows[1][1],'');
invoke('saveStationPost',base); assert.equal(tables.get('站點分享').rows.length,2,'重試不重複新增');
const second=invoke('saveStationPost',{...base,postId:crypto.randomUUID(),token:'B',address:'臺北市中山區測試路12號',name:'不覆寫共用店名'});
assert.equal(first.stationId,second.stationId); assert.equal(tables.get('站點').rows.length,2); assert.equal(tables.get('站點').rows[1][1],'');
assert.equal(invoke('resolveStation',{token:'B',address:'臺北市中山區測試路12號'}).exact.id,first.stationId);
assert.throws(()=>invoke('saveStationPost',{...base,token:'B',editing:true,stationId:first.stationId}),/自己的/);
assert.throws(()=>invoke('deleteStationPost',{token:'B',postId:id}),/自己的/);
const content=invoke('stationContent',{stationId:first.stationId}); assert.equal(content.posts.length,2);
assert.doesNotMatch(JSON.stringify(content),/私密姓名|secret@example|PRIVATE-CODE|0900000000|擁有者/);
assert.equal(run('publicStations()[0].count'),2);
assert.equal(invoke('myStationPosts',{token:'A'}).posts.length,1);
const jpeg='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,0,0,255,217]).toString('base64');
invoke('saveStationPost',{...base,editing:true,stationId:first.stationId,photos:[jpeg],description:'=公式當文字'});
assert.equal(files.size,1); assert.equal([...files.values()][0].access,'public');
assert.equal(tables.get('站點分享').rows[1][4],'=公式當文字');
assert.throws(()=>invoke('saveStationPost',{...base,editing:true,stationId:first.stationId,keepPhotos:['https://drive.google.com/thumbnail?id=other&sz=w800']}),/保留照片/);
invoke('reportStationPost',{token:'B',postId:id,reason:'測試檢舉'}); invoke('reportStationPost',{token:'B',postId:id,reason:'測試檢舉'});
assert.equal(tables.get('站點檢舉').rows.length,2);
invoke('deleteStationPost',{token:'A',postId:id}); assert.equal([...files.values()][0].access,'private');
assert.equal(invoke('stationContent',{stationId:first.stationId}).posts.length,1);
assert.equal(run('publicStations()[0].count'),1);
tables.get('站點').rows[1][7]='下架'; cache.clear();
assert.equal(run('publicStations().length'),0);
assert.throws(()=>invoke('stationContent',{stationId:first.stationId}),/下架/);
assert.throws(()=>invoke('saveStationPost',{...base,postId:crypto.randomUUID(),stationId:first.stationId}),/下架/);
// 失敗上傳不可留下已公開的孤立檔案。
const countBefore=files.size; const folder=context.DriveApp.getFolderById;
context.DriveApp.getFolderById=()=>({createFile:()=>{const f=folder().createFile();f.setSharing=()=>{throw new Error('sharing denied');};return f;}});
assert.throws(()=>invoke('saveStationPost',{...base,postId:crypto.randomUUID(),address:'新北市板橋區測試路99號',photos:[jpeg]}),/sharing denied/);
assert.equal(files.size,countBefore+1); assert.equal([...files.values()].at(-1).trashed,true);
// 前台網址驗證與 HTML 入口順序。
const client=fs.readFileSync('station-map.js','utf8');new vm.Script(client);
const clientContext=vm.createContext({URL});vm.runInContext(client,clientContext);
for(const value of ['javascript:alert(1)','https://youtube.com.evil.test/a','https://youtube.com@evil.test/a']) assert.equal(vm.runInContext(`stationYoutube(${JSON.stringify(value)})`,clientContext),'');
assert.match(vm.runInContext(`stationYoutube('https://www.youtube.com/@test')`,clientContext),/youtube/);
const cameras=[]; const visibility=[];
clientContext.document={querySelectorAll:()=>[]};
clientContext.cameraMap={easeTo:c=>cameras.push(c),getBearing:()=>27,getLayer:()=>true,setLayoutProperty:(...args)=>visibility.push(args)};
vm.runInContext(`stationView.map=cameraMap;stationSetMode('3d');stationSetMode('2d');`,clientContext);
assert.equal(cameras[0].pitch,55);assert.equal(cameras[0].bearing,27);assert.equal(cameras[1].pitch,0);assert.equal(cameras[1].bearing,0);
assert.equal(visibility[0][2],'visible');assert.equal(visibility[1][2],'none');
clientContext.sites=[{id:'one',name:'測試',lat:25,lng:121},{id:'bad',lat:NaN,lng:0}];
assert.equal(vm.runInContext('stationGeoJSON(sites).features.length',clientContext),1);
assert.equal(vm.runInContext('stationGeoJSON(sites).features[0].geometry.coordinates[0]',clientContext),121);
for(const file of ['index.html','liff.html']) {const html=fs.readFileSync(file,'utf8');assert.match(html,/id="page-locations"/);assert.ok(html.indexOf('station-map.js')<html.indexOf('src="app.js'));}
console.log('通過：地址共用、店名選填、會員權限、照片驗證與撤回、重送去重、檢舉去重、下架、個資隔離及原入口整合；未呼叫正式 API。');
console.log('通過：平面／3D 鏡頭角度、回正北、建築顯隱與地圖座標順序。');
clientContext.window={};vm.runInContext(fs.readFileSync('station-config.js','utf8'),clientContext);
const config=clientContext.window.STATION_MAP_CONFIG;
assert.equal(config.minZoom,5);assert.ok(config.maxBounds && config.overviewBounds);
function insideWindow(point,ring) {
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const a=ring[i],b=ring[j];
    if((a[1]>point[1])!==(b[1]>point[1]) && point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;
  }
  return inside;
}
for(const p of [[121.56,25.03],[120.3,22.63],[119.57,23.57],[121.55,22.05],[118.32,24.43],[118.42,24.52],[119.94,26.15],[119.98,26.23],[120.49,26.37],[119.45,24.99]])assert.ok(config.displayWindows.some(r=>insideWindow(p,r)),'臺灣與離島應保留 '+p);
for(const p of [[116.4,39.9],[121.47,31.23],[118.08,24.48],[118.32,24.55]])assert.ok(!config.displayWindows.some(r=>insideWindow(p,r)),'其他城市不應顯示 '+p);
clientContext.windows=config.displayWindows;
const mask=vm.runInContext('stationDisplayMask(windows)',clientContext);
assert.equal(mask.geometry.coordinates.length,config.displayWindows.length+1);
clientContext.bounds=config.centerBounds;
assert.equal(vm.runInContext('stationConstrainCenter(100,40,bounds).join(",")',clientContext),'117.9,26.6');
assert.equal(vm.runInContext('stationConstrainCenter(121,24,bounds).join(",")',clientContext),'121,24');
assert.equal(vm.runInContext('stationLabelFilter(null,windows)[0]',clientContext),'within');
assert.equal(vm.runInContext('stationLabelFilter(["==",["get","class"],"city"],windows)[0]',clientContext),'all');
for(const r of Object.values(config.regions)){assert.ok(config.displayWindows.some(w=>insideWindow(r.center,w)) || r.name==='馬祖','離島入口座標應位於保留窗口');assert.ok(r.bounds[0][0]<r.center[0] && r.bounds[1][0]>r.center[0] && r.bounds[0][1]<r.center[1] && r.bounds[1][1]>r.center[1],'離島範圍應涵蓋中心');}
console.log('通過：臺灣與離島顯示窗口、其他城市遮罩與鏡頭範圍設定。');

if(process.argv.includes('--preview')) {
  // 獨立、本機限定的記憶體預覽，所有 Apps Script 呼叫均被替換，不儲存登入憑證。
  const fixture = `
  if(!['localhost','127.0.0.1'].includes(location.hostname)) throw new Error('預覽僅限本機');
  const demoSites=[{id:'preview-taipei',name:'示範站點（非真實店家）',address:'臺北市中正區測試路1號',county:'臺北市',lat:25.0478,lng:121.517}, {id:'preview-taichung',name:'',address:'臺中市中區測試路2號',county:'臺中市',lat:24.137,lng:120.686}];
  let demoPosts=[{id:'preview-post',stationId:'preview-taipei',author:'分享會員',description:'這是本機測試內容，不會寫入正式後台。',youtube:'https://www.youtube.com/@YouTube',photos:[],updated:'2026-11-28'}];
  const previewFetch=window.fetch.bind(window);
  window.fetch=async(url,options)=>{if(!String(url).startsWith('https://script.google.com/'))return previewFetch(url,options);const data=options?.body?JSON.parse(options.body):{};const action=data.action||new URL(url,location.href).searchParams.get('action');let result;
    if(action==='stations')result={stations:demoSites.map(s=>({...s,count:demoPosts.filter(p=>p.stationId===s.id).length}))};
    else if(action==='stationContent')result={station:demoSites.find(s=>s.id===data.stationId),posts:demoPosts.filter(p=>p.stationId===data.stationId)};
    else if(action==='myStationPosts')result={posts:demoPosts.map(p=>({...p,station:demoSites.find(s=>s.id===p.stationId)}))};
    else if(action==='resolveStation')result={exact:demoSites.find(s=>s.address===data.address),matches:demoSites,location:{lat:25.04,lng:121.52}};
    else if(action==='saveStationPost'){const stationId=data.stationId||'preview-new';if(!demoSites.some(s=>s.id===stationId))demoSites.push({id:stationId,name:data.name,address:data.address,lat:data.lat,lng:data.lng,county:'臺北市'});const p={id:data.postId,stationId,author:'分享會員',description:data.description,youtube:data.youtube,photos:[],updated:'2026-11-28'};demoPosts=demoPosts.filter(p=>p.id!==data.postId).concat([p]);result={stationId};}
    else if(action==='deleteStationPost'){demoPosts=demoPosts.filter(p=>p.id!==data.postId);result={removed:true};}
    else if(action==='reportStationPost')result={reported:true};
    else if(action==='products')result={products:[]};else if(action==='ranking')result={months:[]};
    else result={ok:false,error:'本機預覽不提供此操作'};
    return new Response(JSON.stringify({ok:true,...result}),{headers:{'Content-Type':'application/json'}});};
  document.addEventListener('DOMContentLoaded',()=>{state.member={name:'本機測試會員'};state.sessionToken='preview-only';});`;
  fs.mkdirSync('output/stations-preview',{recursive:true});
  let html=fs.readFileSync('index.html','utf8').replace('<head>','<head>\n<base href="/">\n<script>'+fixture+'</script>').replace('<body>','<body>\n<div style="padding:8px;background:#fff1a8;text-align:center">本機預覽・虛構站點・不寫入正式資料</div>');
  fs.writeFileSync('output/stations-preview/index.html',html);
  console.log('本機預覽：http://127.0.0.1:5173/output/stations-preview/#locations（先啟動 python -m http.server 5173）');
}
