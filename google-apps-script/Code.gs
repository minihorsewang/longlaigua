/**
 * 龍來刮：接收網站訂單，寫入這份 Google 試算表
 *
 * 使用方式（詳見 google-apps-script/說明.md）：
 *   1. 試算表 →「擴充功能」→「Apps Script」，把這個檔案的內容整個貼上
 *   2. 上方函式選單選 setup → 執行（第一次會要求授權）
 *   3. 「部署」→「新增部署作業」→ 類型「網頁應用程式」
 *      執行身分：我　／　誰可以存取：所有人
 *   4. 把「網頁應用程式網址」貼到網站 app.js 最上方的 ORDER_API_URL
 *
 * 安全重點：網頁傳來的金額一律不採用，由這裡依「商品」工作表的價格重新計算。
 */

// 固定使用指定試算表，網頁應用程式執行時也不會寫到其他檔案。
const SPREADSHEET_ID = '1gyDE1yfwX66Z3BvwrcM6QOAFf32unaTqAeVeB0iTeGE';
// 「商品」工作表：前 4 欄是收款用，後面是網站顯示用（2026-10-13 起網站直接讀這張表）
const PRODUCT_HEADERS = ['商品ID', '名稱', '價格', '上架', '分類', '角標', '熱銷', '圖示', '照片網址', '說明'];
const PRODUCT_CATEGORIES = ['刮刮卡', '禮盒組合', '周邊小物']; // 要和網站 app.js 的 CATEGORIES 名稱一致
const ORDER_SHEET = '訂單';
const PRODUCT_SHEET = '商品';
const TIME_ZONE = 'Asia/Taipei';

// 運費規則：要跟網站 app.js 的 SHIPPING_FEE、FREE_SHIPPING_THRESHOLD 一致
const SHIPPING_FEE = 80;
const FREE_SHIPPING_THRESHOLD = 1000;

// 7-11 取貨付款代收金額上下限（以 7-11 最新公告為準）
const COD_MIN = 50;
const COD_MAX = 20000;

const ORDER_HEADERS = [
  '訂單編號', '下單時間', '收件人姓名', '收件人手機', '門市店號', '門市名稱',
  '商品內容', '商品小計', '運費', '代收金額', '備註', '狀態', '會員編號',
];
const MY_ORDERS_LIMIT = 50; // 會員中心最多顯示最近幾筆

// 每月消費排名（2026-10-16）
const SHIPMENT_SHEET = '出貨檔';     // 從雲端硬碟匯入的 Excel「客戶名單」放這裡（也可手動貼上）
const SHIPMENT_FOLDER = '龍來刮出貨檔'; // 雲端硬碟資料夾：每月把最新的出貨檔 Excel 上傳到這裡
const SHIPMENT_SOURCE_SHEET = '客戶名單'; // 要讀取的 Excel 工作表名稱
const RANK_SHEET = '每月排行';
const RANK_DETAIL_SHEET = '排行明細';
const RANK_HEADERS = ['月份', '名次', '會員編號', '姓名', '消費合計', '網站', '蝦皮', '賣貨便', '訂單數', '公布'];
const RANK_DETAIL_HEADERS = ['月份', '來源', '訂單編號', '下單日', '售價合計', '買家識別', '對應結果', '會員編號'];
const RANK_PUBLIC_TOP = 10;          // 網站中獎頁每月顯示前幾名
const RANK_PUBLIC_MONTHS = 12;       // 網站中獎頁最多顯示幾個月
const RANK_EXCLUDED_STATUS = /取消|退貨|退款|測試/; // 網站訂單狀態含這些字就不計入
// 出貨檔要讀的欄位（依第 1 列欄名找，欄位順序變了也沒關係）
const SHIPMENT_COLUMNS = { date: '日期', name: '姓名', id: 'ID', orderNo: '訂單編號', price: '售價', shop: '賣場' };
const DAILY_ORDER_LIMIT = 5; // 防止惡意下單：同一位會員每天最多幾筆訂單

// LINE 會員登入：Channel ID 可公開；Channel secret 放在「專案設定 → 指令碼屬性」的 LINE_CHANNEL_SECRET
const LINE_CHANNEL_ID = '2011980723';
const LINE_REDIRECT_URI = 'https://minihorsewang.github.io/longlaigua/';
const MEMBER_SHEET = '會員';
const SESSION_SHEET = '登入憑證';
const MEMBER_HEADERS = ['LINE ID', 'LINE 名稱', '姓名', '手機', 'Email', '點數', '加入時間', '最後登入時間', '會員編號', '蝦皮帳號', '所在縣市'];
const MEMBER_COUNTIES = ['臺北市', '新北市', '基隆市', '桃園市', '新竹市', '新竹縣', '苗栗縣', '臺中市', '彰化縣', '南投縣', '雲林縣', '嘉義市', '嘉義縣', '臺南市', '高雄市', '屏東縣', '宜蘭縣', '花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣'];
const SHOPEE_COL = 10; // 「會員」工作表第 10 欄（J）：會員自填的蝦皮帳號，用來對應出貨檔的蝦皮訂單
const MEMBER_CODE_PREFIX = 'LM'; // 會員編號：LM + 加入年月(yyMM) + '-' + 當月流水號 4 碼，例如 LM2610-0001
const SESSION_HEADERS = ['憑證雜湊', 'LINE ID', '到期時間'];
const SESSION_DAYS = 30;
const SIGNUP_TICKET_SECONDS = 1800; // LINE 驗證通過後，30 分鐘內要填完註冊資料

// setup() 第一次建立「商品」工作表時填入的資料，之後直接在試算表改價格即可
const DEFAULT_PRODUCTS = [
  // [商品ID, 名稱, 價格, 分類, 角標, 熱銷, 圖示]
  ['p1', '幸運刮刮卡（單張）', 50, '刮刮卡', '熱銷', true, '🎫'],
  ['p2', '刮刮卡 10 張組', 450, '刮刮卡', '9 折', true, '🎟️'],
  ['p3', '黃金刮刮卡', 200, '刮刮卡', '', true, '🥇'],
  ['p4', '鑽石刮刮卡', 500, '刮刮卡', '新品', true, '💎'],
  ['p5', '節慶限定卡', 100, '刮刮卡', '', false, '🏮'],
  ['p6', '週年慶禮盒', 990, '禮盒組合', '限量', true, '🎁'],
  ['p7', '新春開運禮盒', 1280, '禮盒組合', '', true, '🧧'],
  ['p8', '好友分享組', 680, '禮盒組合', '', false, '🤝'],
  ['p9', '企業贈禮組', 2400, '禮盒組合', '', false, '🏢'],
  ['p10', '開運刮板', 30, '周邊小物', '', true, '🪙'],
  ['p11', '收藏卡冊', 280, '周邊小物', '', true, '📒'],
  ['p12', '幸運鑰匙圈', 150, '周邊小物', '', false, '🔑'],
  ['p13', '帆布托特包', 450, '周邊小物', '新品', false, '👜'],
];

/** 建立「訂單」「商品」「會員」「登入憑證」工作表（重複執行不會覆蓋既有資料） */
function setup() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const tables = [
    [ORDER_SHEET, ORDER_HEADERS], [PRODUCT_SHEET, PRODUCT_HEADERS],
    [MEMBER_SHEET, MEMBER_HEADERS], [SESSION_SHEET, SESSION_HEADERS],
  ];

  // 舊版「會員」表沒有「會員編號」欄：補上欄名，並依加入時間幫既有會員編號
  const oldMembers = ss.getSheetByName(MEMBER_SHEET);
  if (oldMembers) {
    addLastHeader(oldMembers, MEMBER_HEADERS);
    backfillMemberCodes(oldMembers);
  }
  // 舊版「訂單」表沒有「會員編號」欄：補上欄名；以前的訂單留空
  const oldOrders = ss.getSheetByName(ORDER_SHEET);
  if (oldOrders) addLastHeader(oldOrders, ORDER_HEADERS);
  // 舊版「商品」表只有前 4 欄：補上網站顯示用的欄位，並幫範例商品填好分類、圖示
  const oldProducts = ss.getSheetByName(PRODUCT_SHEET);
  if (oldProducts) upgradeProductSheet(oldProducts);

  // 先檢查既有表，欄位不符時停止，不覆蓋原資料。
  for (const [name, headers] of tables) {
    const existing = ss.getSheetByName(name);
    if (existing) checkHeaders(existing, headers);
  }

  // 每月排名用：出貨檔（空白，等店家貼上）、每月排行、排行明細
  if (!ss.getSheetByName(SHIPMENT_SHEET)) ss.insertSheet(SHIPMENT_SHEET);
  shipmentFolder(); // 建立雲端硬碟「龍來刮出貨檔」資料夾（已有就沿用）
  for (const [name, headers] of [[RANK_SHEET, RANK_HEADERS], [RANK_DETAIL_SHEET, RANK_DETAIL_HEADERS]]) {
    const existing = ss.getSheetByName(name);
    if (existing) { checkHeaders(existing, headers); continue; }
    const sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }

  for (const [name, headers] of [[MEMBER_SHEET, MEMBER_HEADERS], [SESSION_SHEET, SESSION_HEADERS]]) {
    if (ss.getSheetByName(name)) continue;
    const sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  let orders = ss.getSheetByName(ORDER_SHEET);
  if (!orders) {
    orders = ss.insertSheet(ORDER_SHEET);
    orders.appendRow(ORDER_HEADERS);
    orders.setFrozenRows(1);
    orders.getRange(1, 1, 1, ORDER_HEADERS.length).setFontWeight('bold');
  }

  let products = ss.getSheetByName(PRODUCT_SHEET);
  if (!products) {
    products = ss.insertSheet(PRODUCT_SHEET);
    products.appendRow(PRODUCT_HEADERS);
    products.setFrozenRows(1);
    products.getRange(1, 1, 1, PRODUCT_HEADERS.length).setFontWeight('bold');
    const rows = DEFAULT_PRODUCTS.map(([id, name, price, cat, tag, hot, emoji]) => [id, name, price, true, cat, tag, hot, emoji, '', '']);
    products.getRange(2, 1, rows.length, PRODUCT_HEADERS.length).setValues(rows);
    formatProductSheet(products);
  }
}

/** 舊「商品」表補欄位；既有商品若新欄位是空的，依範例資料補上（已有內容的格子不會改） */
function upgradeProductSheet(sheet) {
  checkHeaders(sheet, PRODUCT_HEADERS.slice(0, 4));
  const width = PRODUCT_HEADERS.length;
  const current = sheet.getRange(1, 1, 1, width).getValues()[0];
  if (current[width - 1] === '') {
    sheet.getRange(1, 5, 1, width - 4).setValues([PRODUCT_HEADERS.slice(4)]).setFontWeight('bold');
  }
  checkHeaders(sheet, PRODUCT_HEADERS);

  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const range = sheet.getRange(2, 1, lastRow - 1, width);
    const values = range.getValues();
    const defaults = {};
    DEFAULT_PRODUCTS.forEach(([id, , , cat, tag, hot, emoji]) => { defaults[id] = { cat, tag, hot, emoji }; });
    values.forEach((row) => {
      const d = defaults[String(row[0])];
      if (!d) return;
      if (row[4] === '') row[4] = d.cat;
      if (row[5] === '') row[5] = d.tag;
      if (row[6] === '') row[6] = d.hot;
      if (row[7] === '') row[7] = d.emoji;
    });
    range.setValues(values);
  }
  formatProductSheet(sheet);
}

/** 「上架」「熱銷」打勾框、「分類」下拉選單 */
function formatProductSheet(sheet) {
  // 只格式化到「現有商品 + 200 列」；以「商品ID」欄判斷有幾個商品（空白打勾框也算有值，不能用 getLastRow）
  const ids = sheet.getRange(1, 1, sheet.getMaxRows(), 1).getValues();
  let productCount = 0;
  ids.forEach(([id], i) => { if (i > 0 && id !== '') productCount = i; });
  const rows = Math.min(productCount + 200, sheet.getMaxRows() - 1);
  sheet.getRange(2, 4, rows, 1).insertCheckboxes();
  sheet.getRange(2, 7, rows, 1).insertCheckboxes();
  sheet.getRange(2, 5, rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(PRODUCT_CATEGORIES, true).setAllowInvalid(false).build()
  );
}

/** GET：?action=products 給網站讀商品、?action=ranking 讀已公布的每月排名；不帶參數可確認部署成功 */
function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'stations') {
    try { return json({ ok: true, stations: publicStations() }); }
    catch (err) { console.error(err); return json({ ok:false, error:'站點服務尚未設定或暫時無法使用，請稍後再試' }); }
  }
  if (e && e.parameter && e.parameter.action === 'ranking') {
    try {
      return json({ ok: true, months: publicRanking() });
    } catch (err) {
      console.error(err);
      return json({ ok: false, error: '排名暫時無法讀取' });
    }
  }
  if (e && e.parameter && e.parameter.action === 'products') {
    try {
      return json({ ok: true, products: listProducts() });
    } catch (err) {
      console.error(err);
      return json({ ok: false, error: '商品暫時無法讀取' });
    }
  }
  return json({ ok: true, message: '龍來刮訂單服務運作中' });
}

/** 網站顯示用的商品清單：只給已勾選上架、價格大於 0 的商品，依表上順序 */
function listProducts() {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(PRODUCT_SHEET);
  checkHeaders(sheet, PRODUCT_HEADERS);
  return sheet.getDataRange().getValues().slice(1)
    .filter(([id, name, price, listed]) => id && name && listed === true && Number(price) > 0)
    .map(([id, name, price, , category, tag, hot, emoji, image, desc]) => ({
      id: String(id),
      name: String(name),
      price: Number(price),
      category: String(category),
      tag: String(tag),
      hot: hot === true,
      emoji: String(emoji),
      image: toImageUrl(image),
      desc: String(desc),
    }));
}

/** 照片網址：Google 雲端硬碟分享連結轉成可直接顯示的圖片網址；只接受 https */
function toImageUrl(value) {
  const url = clean(value);
  if (!url) return '';
  const driveId = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:.*&)?id=)([\w-]{20,})/);
  if (driveId) return 'https://drive.google.com/thumbnail?id=' + driveId[1] + '&sz=w800';
  return /^https:\/\//.test(url) ? url : '';
}

/** 網站「送出訂單」與會員登入都會呼叫這裡；有 action 的是會員功能 */
function doPost(e) {
  let data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return json({ ok: false, error: '資料格式錯誤，請重新整理頁面' });
  }
  if (data.action) return handleMember(data);

  let order;
  try {
    order = buildOrder(data);
  } catch (err) {
    return json({ ok: false, error: err.message });
  }

  // 限會員下單：由這裡驗證登入憑證再查會員編號，不採用網頁傳來的編號
  let memberCode = '';
  try {
    const lineId = data.token ? findSession(clean(data.token)) : null;
    const member = lineId && findMember(lineId);
    if (member) memberCode = String(member.row[8] || '');
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: '會員服務暫時無法使用，請稍後再試' });
  }
  if (!memberCode) {
    return json({ ok: false, error: '請先登入會員再下單', needLogin: true });
  }

  // 同時有多筆訂單進來時排隊寫入，避免訂單編號重複
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return json({ ok: false, error: '目前下單人數較多，請稍後再試' });
  }
  try {
    const orderSheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(ORDER_SHEET);
    checkHeaders(orderSheet, ORDER_HEADERS);

    // 同一位會員今天已經下了幾筆（在鎖裡面算，避免同時送出多筆繞過上限）
    const today = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy/MM/dd');
    const todayCount = orderSheet.getDataRange().getValues().slice(1).filter((row) => {
      if (String(row[12]) !== memberCode) return false;
      const placed = row[1] instanceof Date ? Utilities.formatDate(row[1], TIME_ZONE, 'yyyy/MM/dd') : String(row[1]).slice(0, 10);
      return placed === today;
    }).length;
    if (todayCount >= DAILY_ORDER_LIMIT) {
      return json({ ok: false, error: `每位會員每天最多 ${DAILY_ORDER_LIMIT} 筆訂單，如需大量訂購請聯絡客服` });
    }

    order.id = newOrderId();
    orderSheet.appendRow([
      order.id,
      Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy/MM/dd HH:mm:ss'),
      asText(order.name),
      asText(order.phone),
      asText(order.storeCode),
      asText(order.storeName),
      asText(order.productText),
      order.subtotal,
      order.shipping,
      order.total,
      asText(order.note),
      '待出貨',
      memberCode,
    ]);
  } catch (err) {
    return json({ ok: false, error: '訂單無法儲存，請聯絡店家確認試算表設定' });
  } finally {
    lock.releaseLock();
  }

  return json({
    ok: true,
    id: order.id,
    subtotal: order.subtotal,
    shipping: order.shipping,
    total: order.total,
    memberCode,
  });
}

/** 檢查欄位（規則參考快速建單），並依試算表價格計算金額；有問題就丟出給客人看的錯誤訊息 */
function buildOrder(data) {
  const name = clean(data.name);
  const phone = clean(data.phone);
  const storeCode = clean(data.storeCode);
  const storeName = clean(data.storeName);
  const note = clean(data.note);

  if (name.length < 2 || name.length > 10) throw new Error('收件人姓名須為 2～10 個字');
  if (!/^09\d{8}$/.test(phone)) throw new Error('手機須為 09 開頭的 10 碼數字');
  if (!/^\d{6}$/.test(storeCode)) throw new Error('門市店號須為 6 碼數字');
  if (!storeName || storeName.length > 20) throw new Error('請填寫門市名稱（20 字以內）');
  if (note.length > 60) throw new Error('備註請在 60 字以內');

  const items = Array.isArray(data.items) ? data.items : [];
  if (!items.length || items.length > 50) throw new Error('購物車內容有誤');

  const products = loadProducts();
  let subtotal = 0;
  const parts = [];
  items.forEach((item) => {
    const product = products[String(item.id)];
    const qty = Number(item.qty);
    if (!product) throw new Error('有商品已下架或不存在，請重新整理頁面');
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw new Error('商品數量有誤');
    subtotal += product.price * qty;
    parts.push(`${product.name}×${qty}`);
  });

  const shipping = subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
  const total = subtotal + shipping;
  if (total < COD_MIN || total > COD_MAX) {
    throw new Error(`7-11 取貨付款金額須在 NT$${COD_MIN}～NT$${COD_MAX} 之間`);
  }

  // 快速建單的商品欄位上限 40 字，超過就截短
  let productText = parts.join('、');
  if (productText.length > 40) productText = productText.slice(0, 39) + '…';

  return { name, phone, storeCode, storeName, note, productText, subtotal, shipping, total };
}

/* =========================================================
   會員：LINE 登入
   流程：網站轉到 LINE 同意頁 → LINE 帶著授權碼回到網站 → 網站把授權碼送來這裡
        → 這裡用 Channel secret 向 LINE 換身分證明並驗證 → 查「會員」工作表
   Channel secret 只存在指令碼屬性，不會出現在網站或 GitHub。
   ========================================================= */

const MEMBER_ACTIONS = { lineLogin, liffLogin, signup, updateMember, me, logout, myOrders, setShopee, shipmentPrize, cardClaim,
  stationContent, resolveStation, saveStationPost, myStationPosts, deleteStationPost, reportStationPost };

function handleMember(data) {
  const action = Object.prototype.hasOwnProperty.call(MEMBER_ACTIONS, data.action) ? MEMBER_ACTIONS[data.action] : null;
  if (!action) return json({ ok: false, error: '不支援的操作' });
  try {
    return json(Object.assign({ ok: true }, action(data)));
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: err.userMessage || '會員服務暫時無法使用，請稍後再試', expired: !!err.expired });
  }
}

/** 給客人看的錯誤訊息；其他未預期的錯誤只顯示通用訊息 */
function fail(message, extra) {
  const err = new Error(message);
  err.userMessage = message;
  Object.assign(err, extra);
  throw err;
}

/** { code, nonce } → 老會員回傳 { token, member }；新朋友回傳 { needSignup, ticket, lineName } */
function lineLogin(data) {
  const code = clean(data.code);
  const nonce = clean(data.nonce);
  if (!code || !nonce) fail('登入資料不完整，請重新登入');
  const secret = PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_SECRET');
  if (!secret) throw new Error('缺少指令碼屬性 LINE_CHANNEL_SECRET');

  const tokenRes = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/token', {
    method: 'post',
    payload: {
      grant_type: 'authorization_code',
      code,
      redirect_uri: LINE_REDIRECT_URI,
      client_id: LINE_CHANNEL_ID,
      client_secret: secret,
    },
    muteHttpExceptions: true,
  });
  if (tokenRes.getResponseCode() !== 200) {
    console.warn('LINE token', tokenRes.getResponseCode(), tokenRes.getContentText());
    fail('LINE 登入已逾時，請重新登入');
  }
  const idToken = JSON.parse(tokenRes.getContentText()).id_token;

  // 由 LINE 驗證身分證明的簽章、對象（本頻道）、有效期限與 nonce
  const verifyRes = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post',
    payload: { id_token: idToken, client_id: LINE_CHANNEL_ID, nonce },
    muteHttpExceptions: true,
  });
  if (verifyRes.getResponseCode() !== 200) {
    console.warn('LINE verify', verifyRes.getResponseCode(), verifyRes.getContentText());
    fail('LINE 身分驗證失敗，請重新登入');
  }
  const profile = JSON.parse(verifyRes.getContentText());
  return finishLineLogin(profile);
}

/** LIFF SDK 傳來的 ID token 必須交由 LINE 驗證，不信任前台傳來的姓名或 LINE ID。 */
function liffLogin(data) {
  const idToken = clean(data.idToken);
  if (!idToken || idToken.length > 12000) fail('LINE 登入資料不完整，請重新開啟會員頁');
  const response = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post',
    payload: { id_token: idToken, client_id: LINE_CHANNEL_ID },
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) fail('LINE 登入已失效，請重新開啟會員頁');
  const profile = JSON.parse(response.getContentText());
  // 除了 LINE 官方驗證，再確認頻道、發行者及到期時間。
  if (String(profile.aud) !== String(LINE_CHANNEL_ID) || profile.iss !== 'https://access.line.me' ||
      !Number.isFinite(Number(profile.exp)) || Number(profile.exp) <= Date.now() / 1000 ||
      typeof profile.sub !== 'string' || !profile.sub) fail('LINE 身分驗證失敗');
  return finishLineLogin(profile);
}

// OAuth 與 LIFF 使用同一個 channel，沿用原會員與註冊流程，不另建一套帳號。
function finishLineLogin(profile) {
  const lineId = String(profile.sub);
  const lineName = clean(profile.name).slice(0, 50);

  const found = findMember(lineId);
  if (!found) {
    const ticket = Utilities.getUuid();
    CacheService.getScriptCache().put('signup:' + ticket, JSON.stringify({ lineId, lineName }), SIGNUP_TICKET_SECONDS);
    return { needSignup: true, ticket, lineName };
  }
  found.sheet.getRange(found.rowNumber, 8).setValue(new Date());
  return { token: createSession(lineId), member: toMember(found.row) };
}

/** { ticket, name, phone, email, shopee? } → 寫入「會員」工作表 → { token, member } */
function signup(data) {
  const county = clean(data.county);
  if (!MEMBER_COUNTIES.includes(county)) fail('請先選擇所在縣市，再完成註冊');
  const name = clean(data.name);
  const phone = clean(data.phone);
  const email = clean(data.email);
  const shopee = normalizeShopee(data.shopee);
  if (name.length < 1 || name.length > 20) fail('姓名請填 1～20 個字');
  if (!/^09\d{8}$/.test(phone)) fail('手機須為 09 開頭的 10 碼數字');
  if (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Email 格式不正確');
  if (shopee) checkShopeeFormat(shopee);

  const cache = CacheService.getScriptCache();
  const cacheKey = 'signup:' + clean(data.ticket);
  const pending = cache.get(cacheKey);
  if (!pending) fail('註冊時間已逾時，請重新用 LINE 登入', { expired: true });
  const { lineId, lineName } = JSON.parse(pending);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let row;
  try {
    const found = findMember(lineId);
    if (found) {
      row = found.row; // 同一個人重複送出：直接登入，不重複建立
    } else {
      const now = new Date();
      const sheet = memberSheet();
      if (shopee && findMemberByShopee(sheet, shopee)) fail('這個蝦皮帳號已被其他會員綁定，如有疑問請聯絡客服');
      const code = nextMemberCode(sheet, now);
      row = [lineId, lineName, name, phone, email, 0, now, now, code, shopee, county];
      sheet.appendRow([asText(lineId), asText(lineName), asText(name), asText(phone), asText(email), 0, now, now, code, asText(shopee), asText(county)]);
    }
  } finally {
    lock.releaseLock();
  }
  cache.remove(cacheKey);
  return { token: createSession(lineId), member: toMember(row) };
}

/** 只允許憑證所屬會員修改 C～E 欄，不動 LINE ID、點數、編號及訂單。 */
function updateMember(data) {
  const lineId = findSession(clean(data.token));
  if (!lineId) fail('登入已過期，請重新登入', { expired: true });
  const name = clean(data.name);
  const phone = clean(data.phone);
  const email = clean(data.email);
  if (name.length < 1 || name.length > 20) fail('姓名請填 1～20 個字');
  if (!/^09\d{8}$/.test(phone)) fail('手機須為 09 開頭的 10 碼數字');
  if (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Email 格式不正確');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const found = findMember(lineId);
    if (!found) fail('登入已過期，請重新登入', { expired: true });
    found.sheet.getRange(found.rowNumber, 3, 1, 3).setValues([[asText(name), asText(phone), asText(email)]]);
    found.row[2] = name;
    found.row[3] = phone;
    found.row[4] = email;
    return { member: toMember(found.row) };
  } finally { lock.releaseLock(); }
}

/** { token } → { member }：網站開啟時用來確認登入狀態、更新點數 */
function me(data) {
  const lineId = findSession(clean(data.token));
  const found = lineId && findMember(lineId);
  if (!found) fail('登入已過期，請重新登入', { expired: true });
  return { member: toMember(found.row) };
}

/** { token } → { orders }：這位會員自己的訂單（依會員編號），新的在前 */
function myOrders(data) {
  const lineId = findSession(clean(data.token));
  const found = lineId && findMember(lineId);
  if (!found) fail('登入已過期，請重新登入', { expired: true });
  const code = String(found.row[8] || '');
  if (!code) return { orders: [] };

  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(ORDER_SHEET);
  checkHeaders(sheet, ORDER_HEADERS);
  const orders = sheet.getDataRange().getValues().slice(1)
    .filter((row) => String(row[12]) === code)
    .reverse()
    .slice(0, MY_ORDERS_LIMIT)
    .map((row) => ({
      id: String(row[0]),
      date: row[1] instanceof Date ? Utilities.formatDate(row[1], TIME_ZONE, 'yyyy-MM-dd') : String(row[1]).slice(0, 10),
      store: String(row[5]),
      product: String(row[6]),
      total: Number(row[9]) || 0,
      status: String(row[11]),
    }));
  return { orders };
}

/** { token, shopee } → 會員補填蝦皮帳號（只能填一次；要修改請聯絡客服，由店家直接改試算表） */
function setShopee(data) {
  const shopee = normalizeShopee(data.shopee);
  if (!shopee) fail('請輸入蝦皮帳號');
  checkShopeeFormat(shopee);

  const lineId = findSession(clean(data.token));
  if (!lineId) fail('登入已過期，請重新登入', { expired: true });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const found = findMember(lineId);
    if (!found) fail('登入已過期，請重新登入', { expired: true });
    if (String(found.row[SHOPEE_COL - 1] || '')) fail('已綁定蝦皮帳號，如需修改請聯絡客服');
    const owner = findMemberByShopee(found.sheet, shopee);
    if (owner) fail('這個蝦皮帳號已被其他會員綁定，如有疑問請聯絡客服');
    found.sheet.getRange(found.rowNumber, SHOPEE_COL).setValue(asText(shopee));
    found.row[SHOPEE_COL - 1] = shopee;
    return { member: toMember(found.row) };
  } finally {
    lock.releaseLock();
  }
}

/** 蝦皮帳號：去掉空白與開頭的 @，統一小寫（蝦皮帳號不分大小寫） */
function normalizeShopee(value) {
  return clean(value).replace(/^@/, '').toLowerCase();
}

function checkShopeeFormat(shopee) {
  if (!/^[a-z0-9._]{3,30}$/.test(shopee)) fail('蝦皮帳號格式不正確（只能有英文、數字、底線、句點，3～30 個字）');
}

function findMemberByShopee(sheet, shopee) {
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][SHOPEE_COL - 1] || '').toLowerCase() === shopee) return { row: values[i], rowNumber: i + 1 };
  }
  return null;
}

/** { token } → 刪除這組登入憑證 */
function logout(data) {
  const hash = sha256(clean(data.token));
  const sheet = sessionSheet();
  const values = sheet.getDataRange().getValues();
  for (let i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === hash) sheet.deleteRow(i + 1);
  }
  return {};
}

function memberSheet() {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(MEMBER_SHEET);
  if (!sheet) throw new Error('缺少會員工作表，請店家先執行 setup');
  if (sheet.getMaxColumns() < 11) sheet.insertColumnsAfter(sheet.getMaxColumns(), 11 - sheet.getMaxColumns());
  // 僅在原有 A～J 欄完全符合時追加 K 欄，避免移動或覆寫既有會員資料。
  const headers = sheet.getRange(1, 1, 1, 11).getValues()[0];
  if (!headers[10] && MEMBER_HEADERS.slice(0, 10).every((header, index) => headers[index] === header)) {
    sheet.getRange(1, 11).setValue('所在縣市');
  }
  checkHeaders(sheet, MEMBER_HEADERS);
  return sheet;
}

function sessionSheet() {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SESSION_SHEET);
  checkHeaders(sheet, SESSION_HEADERS);
  return sheet;
}

function findMember(lineId) {
  const sheet = memberSheet();
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === lineId) return { sheet, row: values[i], rowNumber: i + 1 };
  }
  return null;
}

function toMember(row) {
  const joined = row[6] instanceof Date ? Utilities.formatDate(row[6], TIME_ZONE, 'yyyy-MM-dd') : String(row[6]);
  return {
    provider: 'line',
    lineName: String(row[1]),
    name: String(row[2]),
    phone: String(row[3]),
    email: String(row[4]),
    points: Number(row[5]) || 0,
    joined,
    memberCode: String(row[8] || ''),
    shopee: String(row[SHOPEE_COL - 1] || ''),
    county: String(row[10] || ''),
    prizes: [],
  };
}

/** 依加入月份取下一個會員編號；呼叫端要先拿到 LockService 鎖，避免同時註冊拿到同一號 */
function nextMemberCode(sheet, joinedAt) {
  const prefix = MEMBER_CODE_PREFIX + Utilities.formatDate(joinedAt, TIME_ZONE, 'yyMM') + '-';
  const codes = sheet.getRange(2, 9, Math.max(sheet.getLastRow() - 1, 1), 1).getValues();
  let max = 0;
  codes.forEach(([code]) => {
    const text = String(code);
    if (text.startsWith(prefix)) max = Math.max(max, Number(text.slice(prefix.length)) || 0);
  });
  return prefix + String(max + 1).padStart(4, '0');
}

/** 幫還沒有會員編號的會員補編號（依加入時間先後），已有編號的不會變動 */
function backfillMemberCodes(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const values = sheet.getRange(2, 1, lastRow - 1, MEMBER_HEADERS.length).getValues();
  const missing = values
    .map((row, i) => ({ rowNumber: i + 2, joinedAt: row[6] instanceof Date ? row[6] : new Date(), code: row[8] }))
    .filter((m) => !m.code)
    .sort((a, b) => a.joinedAt - b.joinedAt);
  missing.forEach((m) => {
    sheet.getRange(m.rowNumber, 9).setValue(nextMemberCode(sheet, m.joinedAt));
  });
}

/** 登入憑證：網站只拿到原始亂數，試算表只存雜湊值，表被看到也無法冒用 */
function createSession(lineId) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  sessionSheet().appendRow([sha256(token), asText(lineId), expires]);
  return token;
}

function findSession(token) {
  if (!token) return null;
  const hash = sha256(token);
  const values = sessionSheet().getDataRange().getValues();
  const now = new Date();
  for (let i = 1; i < values.length; i++) {
    if (values[i][0] === hash && values[i][2] instanceof Date && values[i][2] > now) return String(values[i][1]);
  }
  return null;
}

function sha256(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map((b) => ((b + 256) % 256).toString(16).padStart(2, '0'))
    .join('');
}

/** 讀「商品」工作表：{ 商品ID: { name, price } }，只收已勾選上架的商品 */
function loadProducts() {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(PRODUCT_SHEET);
  checkHeaders(sheet, PRODUCT_HEADERS);
  const rows = sheet.getDataRange().getValues().slice(1);
  const products = {};
  rows.forEach(([id, name, price, listed]) => {
    if (id && listed === true && Number(price) > 0) {
      products[String(id)] = { name: String(name), price: Number(price) };
    }
  });
  return products;
}

/** 訂單編號：LL + 年月日時分秒 + 2 碼亂數，例如 LL26101014302507 */
function newOrderId() {
  const stamp = Utilities.formatDate(new Date(), TIME_ZONE, 'yyMMddHHmmss');
  const rand = String(Math.floor(Math.random() * 100)).padStart(2, '0');
  return 'LL' + stamp + rand;
}

function clean(value) {
  return value == null ? '' : String(value).trim();
}

/**
 * 前面加 ' 讓試算表當成純文字：
 * 手機、店號開頭的 0 不會被吃掉，客人輸入 = 開頭的內容也不會被當成公式執行
 */
function asText(value) {
  return value ? "'" + value : '';
}

function json(body) {
  return ContentService.createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

/* 站點地圖：共用地址、各自分享。執行 setupStationMap 後才啟用，既有表不變。 */
const STATION_HEADERS = ['站點ID','店名','完整地址','地址比對鍵','緯度','經度','縣市','狀態','建立時間','更新時間'];
const STATION_POST_HEADERS = ['分享ID','站點ID','擁有者LINE ID','公開名稱','介紹','YouTube網址','照片網址JSON','狀態','建立時間','更新時間'];
const STATION_LOG_HEADERS = ['時間','操作者LINE ID','操作','分享ID','說明'];
const STATION_REPORT_HEADERS = ['時間','檢舉者LINE ID','分享ID','原因','處理狀態'];

function setupStationMap() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  [['站點',STATION_HEADERS],['站點分享',STATION_POST_HEADERS],['站點操作紀錄',STATION_LOG_HEADERS],['站點檢舉',STATION_REPORT_HEADERS]].forEach(function(entry) {
    let sheet = ss.getSheetByName(entry[0]);
    if (sheet) { checkHeaders(sheet,entry[1]); return; }
    sheet = ss.insertSheet(entry[0]); sheet.appendRow(entry[1]); sheet.setFrozenRows(1);
    sheet.getRange(1,1,1,entry[1].length).setFontWeight('bold');
  });
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('STATION_PHOTO_FOLDER_ID')) {
    const folder = DriveApp.createFolder('龍來刮－站點公開照片');
    props.setProperty('STATION_PHOTO_FOLDER_ID',folder.getId());
  }
  // 資料夾保持私人；只有會員確認要公開的照片個別設定連結分享。
}
function stationTable(name,headers) {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(name);
  if (!sheet) fail('站點後台尚未設定，請管理員執行 setupStationMap');
  checkHeaders(sheet,headers); return sheet;
}
function stationRows() { return stationTable('站點',STATION_HEADERS).getDataRange().getValues().slice(1); }
function stationPostRows() { return stationTable('站點分享',STATION_POST_HEADERS).getDataRange().getValues().slice(1); }
function stationKey(value) {
  // 保留樓層、巷弄及門牌差異，避免不同店家被錯誤合併。
  return clean(value).normalize('NFKC').replace(/台/g,'臺').replace(/[\s,，、。]/g,'').toLowerCase();
}
function stationLocation(lat,lng) {
  if (lat === '' || lng === '' || lat == null || lng == null) fail('請先確認地圖位置');
  lat = Number(lat); lng = Number(lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 20 || lat > 27 || lng < 117 || lng > 123) fail('站點位置須在臺灣及離島範圍內');
  return {lat:lat,lng:lng};
}
function stationPublicRow(row) {
  return {id:String(row[0]),name:String(row[1]),address:String(row[2]),lat:Number(row[4]),lng:Number(row[5]),county:String(row[6])};
}
function stationPhotoList(value) {
  try { const a = JSON.parse(value || '[]'); return Array.isArray(a) ? a.filter(function(url) { return /^https:\/\/drive\.google\.com\/thumbnail\?id=[\w-]+&sz=w800$/.test(url); }).slice(0,5) : []; }
  catch (error) { return []; }
}
function stationPublicPost(row) {
  return { id:String(row[0]),stationId:String(row[1]),author:String(row[3]),description:String(row[4]),youtube:stationSafeYoutube(row[5]),photos:stationPhotoList(row[6]),updated:row[9] instanceof Date ? row[9].toISOString() : String(row[9]) };
}
function stationSafeYoutube(value) {
  const text = clean(value);
  // Apps Script 不依賴瀏覽器 URL 類別；限制主機、協定，不接受帳密、port 或相似網域。
  return /^https:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\/[A-Za-z0-9_~.!$&'()*+,;=:@%/?#-]{0,470}$/.test(text) && text.length <= 500 ? text : '';
}
function stationMember(data) {
  const lineId = findSession(clean(data.token)); const member = lineId && findMember(lineId);
  if (!member) fail('請先登入會員', {expired:true});
  return {lineId:lineId,member:member};
}
function publicStations() {
  const cache = CacheService.getScriptCache(); const cached = cache.get('station-public-v1');
  if (cached) return JSON.parse(cached);
  const counts = {}; stationPostRows().forEach(function(row) { if (row[7] === '公開') counts[row[1]] = (counts[row[1]] || 0)+1; });
  const result = stationRows().filter(function(row) { return row[0] && row[7] === '公開'; }).map(function(row) { return Object.assign(stationPublicRow(row), {count:counts[row[0]] || 0}); });
  const text = JSON.stringify(result); if (text.length < 80000) cache.put('station-public-v1',text,60);
  return result;
}
function stationContent(data) {
  const site = stationRows().find(function(row) { return row[0] === clean(data.stationId) && row[7] === '公開'; });
  if (!site) fail('站點不存在或已下架');
  return {station:stationPublicRow(site),posts:stationPostRows().filter(function(row) { return row[1] === site[0] && row[7] === '公開'; }).reverse().slice(0,100).map(stationPublicPost)};
}
function resolveStation(data) {
  const owner = stationMember(data);
  const address = clean(data.address); if (address.length < 6 || address.length > 180) fail('請填寫 6～180 字的完整地址');
  const key = stationKey(address);
  const rows = stationRows().filter(function(row) { return row[7] === '公開'; });
  const exact = rows.find(function(row) { return row[3] === key; });
  if (exact) return {exact:stationPublicRow(exact),matches:[],location:null};
  const matches = rows.filter(function(row) { return String(row[3]).includes(key) || key.includes(String(row[3])); }).slice(0,8).map(stationPublicRow);
  const cache = CacheService.getScriptCache();
  const rateKey = 'station-geocode-'+sha256(owner.lineId);
  if (cache.get(rateKey)) fail('地址查詢太頻繁，請稍等 5 秒再試'); cache.put(rateKey,'1',5);
  const response = Maps.newGeocoder().setLanguage('zh-TW').setRegion('tw').geocode(address);
  if (response.status !== 'OK' || !response.results.length) fail('找不到此地址，請補上縣市、路名與門牌');
  const loc = response.results[0].geometry.location; const location = stationLocation(loc.lat,loc.lng);
  return {matches:matches,exact:null,location:location};
}
function myStationPosts(data) {
  const owner = stationMember(data); const sites = stationRows();
  return {posts:stationPostRows().filter(function(row) { return row[2] === owner.lineId && row[7] === '公開'; }).reverse().map(function(row) {
    const site = sites.find(function(s) { return s[0] === row[1]; });
    return Object.assign(stationPublicPost(row), {station:site ? stationPublicRow(site) : null});
  }).filter(function(p) { return p.station; })};
}
function stationLog(owner,action,id,note) {
  stationTable('站點操作紀錄',STATION_LOG_HEADERS).appendRow([new Date(),asText(owner),asText(action),asText(id),asText(note || '')]);
}
function stationInvalidate() { CacheService.getScriptCache().remove('station-public-v1'); }
function stationPhotoBytes(value) {
  if (typeof value !== 'string' || value.length > 700000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value)) fail('照片格式或容量不符，請重新選擇照片');
  const bytes = Utilities.base64Decode(value.slice(23));
  if (bytes.length < 4 || (bytes[0]&255) !== 255 || (bytes[1]&255) !== 216 || (bytes[2]&255) !== 255) fail('照片必須是有效的 JPEG 圖片');
  return bytes;
}
function saveStationPost(data) {
  const owner = stationMember(data);
  if (data.consent !== true) fail('請先同意公開分享內容');
  const id = clean(data.postId); if (!/^[\w-]{20,64}$/.test(id)) fail('分享編號無效，請重新開啟表單');
  const name = clean(data.name),address = clean(data.address),description = clean(data.description),rawYoutube = clean(data.youtube),youtube = stationSafeYoutube(rawYoutube);
  if (name.length > 80 || description.length > 500) fail('店名最多 80 字，介紹最多 500 字');
  if (rawYoutube && !youtube) fail('請填寫有效的 https YouTube 頻道或影片網址');
  const uploads = data.photos || [],keep = data.keepPhotos || [];
  if (!Array.isArray(uploads) || !Array.isArray(keep) || uploads.length+keep.length > 5) fail('每則分享最多 5 張照片');
  if (!uploads.length && !keep.length && !youtube) fail('請至少提供照片或 YouTube 網址');
  const images = uploads.map(stationPhotoBytes); // 寫檔前一次檢查所有圖片，避免部分格式錯誤。
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  const created = []; let committed = false;
  try {
    const sheet = stationTable('站點分享',STATION_POST_HEADERS); const posts = sheet.getDataRange().getValues().slice(1);
    const index = posts.findIndex(function(row) { return row[0] === id; }); const old = index >= 0 && posts[index];
    if (old && old[2] !== owner.lineId) fail('只能修改自己的分享');
    // 同一張表單重試不會重複新增或再次上傳照片。
    if (old && !data.editing) return {postId:id,stationId:String(old[1])};
    if (data.editing && (!old || old[7] !== '公開')) fail('原分享不存在或已移除');
    const oldPhotos = old ? stationPhotoList(old[6]) : [];
    if (keep.some(function(url) { return !oldPhotos.includes(url); }) || new Set(keep).size !== keep.length) fail('保留照片資料不符');
    const logs = stationTable('站點操作紀錄',STATION_LOG_HEADERS).getDataRange().getValues().slice(1);
    const today = Utilities.formatDate(new Date(),TIME_ZONE,'yyyy-MM-dd');
    if (logs.filter(function(row) { return row[1] === owner.lineId && row[2] === '儲存' && row[0] instanceof Date && Utilities.formatDate(row[0],TIME_ZONE,'yyyy-MM-dd') === today; }).length >= 20) fail('每日最多儲存 20 次分享，請明天再試');
    const sites = stationRows(); let site;
    if (data.stationId) site = sites.find(function(row) { return row[0] === clean(data.stationId); });
    else {
      if (address.length < 6 || address.length > 180) fail('請填寫完整地址');
      site = sites.find(function(row) { return row[3] === stationKey(address); });
    }
    if (site && site[7] !== '公開') fail('此站點已下架，請聯絡管理員');
    if (data.stationId && !site) fail('找不到站點，請重新選擇');
    if (old && (!site || old[1] !== site[0])) fail('修改分享時不可變更所屬站點');
    const location = site ? stationLocation(site[4],site[5]) : stationLocation(data.lat,data.lng);
    const now = new Date();
    if (images.length) {
      const folderId = PropertiesService.getScriptProperties().getProperty('STATION_PHOTO_FOLDER_ID');
      if (!folderId) fail('照片儲存尚未設定，請管理員執行 setupStationMap');
      const folder = DriveApp.getFolderById(folderId);
      images.forEach(function(bytes,i) {
        const file = folder.createFile(Utilities.newBlob(bytes,'image/jpeg',id+'-'+i+'.jpg')); created.push(file);
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK,DriveApp.Permission.VIEW);
      });
    }
    if (!site) {
      const county = address.replace(/台/g,'臺').match(/^(臺北市|新北市|桃園市|臺中市|臺南市|高雄市|基隆市|新竹市|嘉義市|新竹縣|苗栗縣|彰化縣|南投縣|雲林縣|嘉義縣|屏東縣|宜蘭縣|花蓮縣|臺東縣|澎湖縣|金門縣|連江縣)/);
      site = [Utilities.getUuid(),asText(name),asText(address),asText(stationKey(address)),location.lat,location.lng,county ? county[0] : '', '公開',now,now];
      stationTable('站點',STATION_HEADERS).appendRow(site);
      // appendRow 使用純文字轉義，記憶體中的資料仍用原文。
      site[1] = name; site[2] = address; site[3] = stationKey(address);
    }
    const urls = keep.concat(created.map(function(file) { return 'https://drive.google.com/thumbnail?id='+file.getId()+'&sz=w800'; }));
    const values = [id,site[0],owner.lineId,'分享會員',description,youtube,JSON.stringify(urls),'公開',old ? old[8] : now,now];
    const safe = values.map(function(value) { return typeof value === 'string' ? asText(value) : value; });
    if (old) sheet.getRange(index+2,1,1,STATION_POST_HEADERS.length).setValues([safe]); else sheet.appendRow(safe);
    SpreadsheetApp.flush(); committed = true; stationInvalidate();
    stationLog(owner.lineId,'儲存',id,old ? '修改分享' : '新增分享');
    oldPhotos.filter(function(url) { return !keep.includes(url); }).forEach(stationRevokePhoto);
    return {postId:id,stationId:String(site[0])};
  } finally {
    if (!committed) created.forEach(function(file) { try { file.setTrashed(true); } catch (error) { console.error(error); } });
    lock.releaseLock();
  }
}
function stationRevokePhoto(url) {
  // 只處理由伺服器讀取的本人舊照片，不接受客戶端指定任意 Drive 檔案。
  const id = String(url).match(/thumbnail\?id=([\w-]+)&/);
  if (!id) return;
  try { DriveApp.getFileById(id[1]).setSharing(DriveApp.Access.PRIVATE,DriveApp.Permission.VIEW); }
  catch (error) { console.error('撤回照片公開權限失敗：'+id[1]); }
}
function deleteStationPost(data) {
  const owner = stationMember(data); const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const sheet = stationTable('站點分享',STATION_POST_HEADERS); const rows = sheet.getDataRange().getValues().slice(1);
    const index = rows.findIndex(function(row) { return row[0] === clean(data.postId); });
    if (index < 0 || rows[index][2] !== owner.lineId) fail('只能移除自己的分享');
    sheet.getRange(index+2,8).setValue('下架'); sheet.getRange(index+2,10).setValue(new Date());
    SpreadsheetApp.flush(); stationInvalidate(); stationLog(owner.lineId,'移除',clean(data.postId),'');
    stationPhotoList(rows[index][6]).forEach(stationRevokePhoto);
    return {removed:true};
  } finally { lock.releaseLock(); }
}
function reportStationPost(data) {
  const owner = stationMember(data); const reason = clean(data.reason); const id = clean(data.postId);
  if (!reason || reason.length > 200) fail('檢舉原因請填 1～200 字');
  if (!stationPostRows().some(function(row) { return row[0] === id && row[7] === '公開'; })) fail('分享不存在或已下架');
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const sheet = stationTable('站點檢舉',STATION_REPORT_HEADERS);
    const existing = sheet.getDataRange().getValues().slice(1);
    if (existing.some(function(row) { return row[1] === owner.lineId && row[2] === id && row[4] === '待處理'; })) return {reported:true};
    const today = Utilities.formatDate(new Date(),TIME_ZONE,'yyyy-MM-dd');
    if (existing.filter(function(row) { return row[1] === owner.lineId && row[0] instanceof Date && Utilities.formatDate(row[0],TIME_ZONE,'yyyy-MM-dd') === today; }).length >= 10) fail('每日最多檢舉 10 次');
    sheet.appendRow([new Date(),asText(owner.lineId),asText(id),asText(reason),'待處理']); return {reported:true};
  } finally { lock.releaseLock(); }
}

/** 舊表少了最後一欄時補上欄名（前面的欄位必須完全相同才會補，否則停止） */
function addLastHeader(sheet, headers) {
  const lastCol = headers.length;
  if (sheet.getRange(1, lastCol).getValue() !== '') return;
  checkHeaders(sheet, headers.slice(0, lastCol - 1));
  sheet.getRange(1, lastCol).setValue(headers[lastCol - 1]).setFontWeight('bold');
}

/** 第 1 列是欄位名稱、第 2 列起是資料；欄位不符時停止，保留原表。 */
function checkHeaders(sheet, expected) {
  if (!sheet) throw new Error('缺少必要工作表，請店家先執行 setup');
  const actual = sheet.getRange(1, 1, 1, expected.length).getValues()[0];
  if (expected.some((header, index) => actual[index] !== header)) {
    throw new Error('工作表「' + sheet.getName() + '」欄位不符，請店家確認第 1 列欄位與順序');
  }
}

/* =========================================================
   每月消費排名
   規則：只有網站會員參加；網站、蝦皮、賣貨便的消費合併計算，金額用售價（不含運費、優惠券折抵前）
   - 網站：「訂單」的會員編號；金額用商品小計；狀態含 取消／退貨／退款／測試 的不算
   - 蝦皮：出貨檔的 ID（蝦皮買家帳號）＝會員綁定的蝦皮帳號
   - 賣貨便：出貨檔的 ID（遮罩手機 0913***353）＝會員手機的前 4 碼＋末 3 碼，且姓氏相同
   - 出貨檔 ID 欄不是帳號／手機（例如「龍蛋*10張」）的訂單略過
   使用：Excel 上傳到雲端硬碟「龍來刮出貨檔」→ 試算表選單「龍來刮」→ 匯入並計算 → 檢查「每月排行」「排行明細」→ 勾選「公布」
   需要在 Apps Script「服務」加入 Drive API（把 Excel 轉成試算表來讀取）
   ========================================================= */

/** 打開試算表時加上「龍來刮」選單 */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('龍來刮')
    .addItem('匯入出貨檔並計算上個月排名', 'rankLastMonth')
    .addItem('匯入出貨檔並計算指定月份排名…', 'rankChosenMonth')
    .addSeparator()
    .addItem('只匯入出貨檔（不計算）', 'importShipmentOnly')
    .addItem('使用說明', 'showRankingHelp')
    .addSeparator()
    .addItem('初始化刮卡領獎工作表', 'setupCardClaims')
    .addItem('開啟獨立兌獎管理表', 'openCardRegister')
    .addItem('初始化出貨抽獎工作表', 'setupShipmentPrize')
    .addItem('產生或重印出貨抽獎連結', 'issueShipmentPrizeLink')
    .addToUi();
}

function rankLastMonth() {
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 15);
  runRanking(Utilities.formatDate(last, TIME_ZONE, 'yyyy-MM'));
}

function rankChosenMonth() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt('計算指定月份排名', '請輸入月份，例如 2026-07', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const ym = res.getResponseText().trim().replace(/\//g, '-').replace(/^(\d{4})-(\d)$/, '$1-0$2');
  if (!/^\d{4}-\d{2}$/.test(ym)) {
    ui.alert('月份格式不正確，請輸入像 2026-07 這樣的格式');
    return;
  }
  runRanking(ym);
}

function importShipmentOnly() {
  const ui = SpreadsheetApp.getUi();
  try {
    const info = importShipmentFile();
    ui.alert('出貨檔匯入完成', importSummary(info), ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('出貨檔匯入失敗', err.message, ui.ButtonSet.OK);
  }
}

function importSummary(info) {
  return `檔案：${info.fileName}（${info.updated} 上傳／修改）
匯入 ${info.rows} 列到「${SHIPMENT_SHEET}」工作表`;
}

function runRanking(ym) {
  const ui = SpreadsheetApp.getUi();
  try {
    const info = importShipmentFile();
    const r = computeRanking(ym);
    const top = r.ranked[0];
    ui.alert(`${ym} 排名計算完成`, [
      importSummary(info),
      '',
      `參加排名的會員：${r.ranked.length} 位`,
      top ? `第 1 名：${top.code} ${top.name}，消費 ${top.total} 元` : '這個月沒有會員的消費紀錄',
      r.tied ? '⚠️ 第 1 名有同分，請到「每月排行」確認' : '',
      '',
      `當月訂單：網站 ${r.count.website} 筆、出貨檔 ${r.count.shipment} 筆`,
      `已對應到會員：${r.count.matched} 筆`,
      `未對應（不是會員或沒綁蝦皮帳號）：${r.count.unmatched} 筆`,
      r.count.ambiguous ? `⚠️ 無法確定是哪位會員：${r.count.ambiguous} 筆（請看「排行明細」）` : '',
      r.count.skipped ? `略過：${r.count.skipped} 筆` : '',
      '',
      '請檢查「每月排行」與「排行明細」，確認無誤後勾選「公布」，網站中獎頁就會顯示。',
    ].filter((line) => line !== null && line !== undefined).join('\n').replace(/\n{3,}/g, '\n\n'), ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('排名計算失敗', err.message, ui.ButtonSet.OK);
  }
}

function showRankingHelp() {
  SpreadsheetApp.getUi().alert('每月排名使用說明', [
    `1. 把最新的出貨檔 Excel 上傳到 Google 雲端硬碟「${SHIPMENT_FOLDER}」資料夾（可以覆蓋舊檔，或直接放新檔）`,
    '2. 上方選單「龍來刮」→「匯入出貨檔並計算上個月排名」（或指定月份）',
    `3. 程式會讀資料夾裡最新的檔案的「${SHIPMENT_SOURCE_SHEET}」工作表，放到「${SHIPMENT_SHEET}」後計算`,
    '4. 檢查「每月排行」名次，以及「排行明細」每筆訂單的對應結果',
    '5. 確認無誤後，在「每月排行」把要公布的列勾選「公布」，網站中獎頁就會顯示',
    '',
    '已公布的月份不能重算；要重算請先取消勾選「公布」。',
  ].join('\n'), SpreadsheetApp.getUi().ButtonSet.OK);
}

/** 雲端硬碟「龍來刮出貨檔」資料夾（沒有就建立） */
function shipmentFolder() {
  const folders = DriveApp.getFoldersByName(SHIPMENT_FOLDER);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(SHIPMENT_FOLDER);
}

/** 讀資料夾裡最新的 Excel（或 Google 試算表）的「客戶名單」，整張覆蓋到「出貨檔」工作表 */
function importShipmentFile() {
  const folder = shipmentFolder();
  let latest = null;
  const files = folder.getFiles();
  while (files.hasNext()) {
    const file = files.next();
    const isExcel = /\.xls[xm]?$/i.test(file.getName());
    const isSheet = file.getMimeType() === MimeType.GOOGLE_SHEETS && !file.getName().startsWith('（暫存）');
    if (!isExcel && !isSheet) continue;
    if (!latest || file.getLastUpdated() > latest.getLastUpdated()) latest = file;
  }
  if (!latest) throw new Error(`雲端硬碟「${SHIPMENT_FOLDER}」資料夾裡沒有 Excel 檔，請先上傳出貨檔`);

  // Excel 要先轉成 Google 試算表才能讀；轉出來的暫存檔用完就丟到垃圾桶
  let tempId = null;
  let sourceId = latest.getId();
  if (latest.getMimeType() !== MimeType.GOOGLE_SHEETS) {
    const converted = Drive.Files.create(
      { name: '（暫存）' + latest.getName(), mimeType: MimeType.GOOGLE_SHEETS, parents: [folder.getId()] },
      latest.getBlob());
    tempId = sourceId = converted.id;
  }
  try {
    const source = SpreadsheetApp.openById(sourceId).getSheetByName(SHIPMENT_SOURCE_SHEET);
    if (!source) throw new Error(`「${latest.getName()}」裡找不到「${SHIPMENT_SOURCE_SHEET}」工作表`);
    // 文字前面加 ' 保持原樣（避免 045、長數字訂單編號被試算表轉成數字）；日期、數字照原值
    const values = source.getDataRange().getValues()
      .map((row) => row.map((v) => (typeof v === 'string' && v !== '' ? "'" + v : v)));
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const target = ss.getSheetByName(SHIPMENT_SHEET) || ss.insertSheet(SHIPMENT_SHEET);
    target.clearContents();
    target.getRange(1, 1, values.length, values[0].length).setValues(values);
    SpreadsheetApp.flush();
    return {
      fileName: latest.getName(),
      updated: Utilities.formatDate(latest.getLastUpdated(), TIME_ZONE, 'yyyy/MM/dd HH:mm'),
      rows: values.length - 1,
    };
  } finally {
    if (tempId) DriveApp.getFileById(tempId).setTrashed(true);
  }
}

/** 計算某個月份（yyyy-MM）的排名，寫入「每月排行」「排行明細」 */
function computeRanking(ym) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const rankSheet = ss.getSheetByName(RANK_SHEET);
  const detailSheet = ss.getSheetByName(RANK_DETAIL_SHEET);
  checkHeaders(rankSheet, RANK_HEADERS);
  checkHeaders(detailSheet, RANK_DETAIL_HEADERS);

  const rankValues = rankSheet.getDataRange().getValues();
  if (rankValues.slice(1).some((row) => String(row[0]) === ym && row[9] === true)) {
    throw new Error(`${ym} 已有勾選「公布」的名次，請先取消勾選再重新計算`);
  }

  // 會員：依會員編號、蝦皮帳號、手機前 4＋末 3 碼建立對照
  const members = memberSheet().getDataRange().getValues().slice(1)
    .filter((row) => row[8])
    .map((row) => ({ code: String(row[8]), name: String(row[2]), phone: String(row[3]), shopee: String(row[SHOPEE_COL - 1] || '').toLowerCase() }));
  const byCode = {}, byShopee = {}, byMaskedPhone = {};
  members.forEach((m) => {
    byCode[m.code] = m;
    if (m.shopee) byShopee[m.shopee] = m;
    if (/^09\d{8}$/.test(m.phone)) {
      const key = m.phone.slice(0, 4) + m.phone.slice(-3);
      (byMaskedPhone[key] = byMaskedPhone[key] || []).push(m);
    }
  });

  const details = []; // [來源, 訂單編號, 下單日, 金額, 買家識別, 對應結果, 會員]
  const count = { website: 0, shipment: 0, matched: 0, unmatched: 0, ambiguous: 0, skipped: 0 };
  const totals = {}; // 會員編號 → { 網站, 蝦皮, 賣貨便, orders }
  const add = (member, source, amount) => {
    const t = totals[member.code] = totals[member.code] || { member, 網站: 0, 蝦皮: 0, 賣貨便: 0, orders: 0 };
    t[source] += amount;
    t.orders++;
  };

  // 1) 網站訂單
  const orderRows = ss.getSheetByName(ORDER_SHEET).getDataRange().getValues().slice(1);
  orderRows.forEach((row) => {
    const day = toDay(row[1]);
    if (!day || day.slice(0, 7) !== ym) return;
    count.website++;
    const code = String(row[12] || '');
    const status = String(row[11] || '');
    const amount = Number(row[7]) || 0;
    let result;
    if (!code) { result = '未對應（下單時未登入會員）'; count.unmatched++; }
    else if (RANK_EXCLUDED_STATUS.test(status)) { result = `略過（狀態：${status}）`; count.skipped++; }
    else if (!byCode[code]) { result = '未對應（找不到這個會員編號）'; count.unmatched++; }
    else { result = '已對應（網站會員）'; count.matched++; add(byCode[code], '網站', amount); }
    details.push(['網站', String(row[0]), day, amount, code || '—', result, code]);
  });

  // 2) 出貨檔（蝦皮、賣貨便）
  readShipmentOrders(ss).forEach((o) => {
    if (!o.day || o.day.slice(0, 7) !== ym) return;
    count.shipment++;
    let result, member = null, source = '';
    if (o.duplicate) {
      result = '略過（訂單編號重複，只計第一筆）'; count.skipped++;
    } else if (/蝦皮/.test(o.shop)) {
      source = '蝦皮';
      const account = o.id.toLowerCase();
      if (!/^[a-z0-9._]+$/.test(account)) { result = '略過（ID 不是蝦皮帳號）'; count.skipped++; }
      else if (byShopee[account]) { member = byShopee[account]; result = '已對應（蝦皮帳號）'; }
      else { result = '未對應（沒有會員綁定這個蝦皮帳號）'; count.unmatched++; }
    } else if (/賣貨便/.test(o.shop)) {
      source = '賣貨便';
      const m = o.id.match(/^(09\d{2})\*+(\d{3})$/);
      if (!m) { result = '略過（ID 不是遮罩手機）'; count.skipped++; }
      else {
        const surname = o.name && o.name[0] !== '*' ? o.name[0] : '';
        const candidates = (byMaskedPhone[m[1] + m[2]] || []).filter((c) => !surname || c.name[0] === surname);
        if (candidates.length === 1) { member = candidates[0]; result = '已對應（遮罩手機＋姓氏）'; }
        else if (candidates.length > 1) { result = `無法確定（${candidates.map((c) => c.code).join('、')} 都符合）`; count.ambiguous++; }
        else { result = '未對應（沒有符合的會員手機）'; count.unmatched++; }
      }
    } else {
      result = `略過（未知賣場：${o.shop || '空白'}）`; count.skipped++;
    }
    if (member) { count.matched++; add(member, source, o.total); }
    details.push([source || o.shop || '出貨檔', o.orderNo, o.day, o.total, o.id || '—', result, member ? member.code : '']);
  });

  // 3) 排名（同分同名次）
  const ranked = Object.values(totals)
    .map((t) => ({ code: t.member.code, name: t.member.name, total: t.網站 + t.蝦皮 + t.賣貨便, t }))
    .sort((a, b) => b.total - a.total || a.code.localeCompare(b.code));
  let lastTotal = null, lastRank = 0;
  ranked.forEach((r, i) => {
    r.rank = r.total === lastTotal ? lastRank : i + 1;
    lastTotal = r.total;
    lastRank = r.rank;
  });
  const tied = ranked.length > 1 && ranked[1].rank === 1;

  // 4) 寫入：先移除這個月份的舊結果，再加上新結果
  replaceMonthRows(rankSheet, ym, ranked.map((r) => [
    ym, r.rank, r.code, maskName(r.name), r.total, r.t.網站, r.t.蝦皮, r.t.賣貨便, r.t.orders, false,
  ]), RANK_HEADERS.length, 10);
  replaceMonthRows(detailSheet, ym, details.map((d) => [ym].concat(d.map((v, i) => (i === 3 ? v : String(v))))),
    RANK_DETAIL_HEADERS.length, 0);

  return { ranked, tied, count };
}

/** 讀「出貨檔」工作表：一筆訂單可能有好幾列（只有第一列有訂單編號），售價加總 */
function readShipmentOrders(ss) {
  const sheet = ss.getSheetByName(SHIPMENT_SHEET);
  if (!sheet) throw new Error('找不到「出貨檔」工作表，請先執行 setup');
  const values = sheet.getDataRange().getValues();
  const headerRow = values.findIndex((row, i) => i < 5 && row.some((c) => String(c).trim() === SHIPMENT_COLUMNS.orderNo));
  if (headerRow < 0) throw new Error('「出貨檔」是空的，或第 1 列沒有「訂單編號」等欄名。請把 Excel「客戶名單」整張（含第 1 列欄名）貼到 A1');
  const header = values[headerRow].map((c) => String(c).trim());
  const col = {};
  for (const [key, label] of Object.entries(SHIPMENT_COLUMNS)) {
    col[key] = header.indexOf(label);
    if (col[key] < 0) throw new Error(`「出貨檔」找不到「${label}」欄，請確認貼上的是 Excel 的「客戶名單」工作表`);
  }

  const orders = [];
  const seen = {};
  let current = null;
  values.slice(headerRow + 1).forEach((row) => {
    const orderNo = String(row[col.orderNo]).trim();
    if (orderNo) {
      current = {
        orderNo, day: toDay(row[col.date]), name: String(row[col.name]).trim(),
        id: String(row[col.id]).trim(), shop: String(row[col.shop]).trim(), total: 0, duplicate: !!seen[orderNo],
      };
      seen[orderNo] = true;
      orders.push(current);
    }
    if (current) current.total += Number(row[col.price]) || 0;
  });
  return orders;
}

/** 日期轉成 yyyy-MM-dd：支援試算表日期、Excel 日期序號、文字 2026/7/1 或 2026-07-01 */
function toDay(value) {
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return isNaN(value.getTime()) ? '' : Utilities.formatDate(value, TIME_ZONE, 'yyyy-MM-dd');
  }
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    return Utilities.formatDate(new Date(Math.round((value - 25569) * 86400000)), 'UTC', 'yyyy-MM-dd');
  }
  const m = String(value).trim().match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}

/** 王小明 → 王*明；王明 → 王* */
function maskName(name) {
  const n = String(name).trim();
  if (n.length <= 1) return n;
  if (n.length === 2) return n[0] + '*';
  return n[0] + '*'.repeat(n.length - 2) + n[n.length - 1];
}

/** 刪掉某月份的舊列、加上新列；checkboxCol（1 起算）有值時加上打勾框 */
function replaceMonthRows(sheet, ym, newRows, width, checkboxCol) {
  const values = sheet.getDataRange().getValues();
  const kept = values.slice(1).filter((row) => row[0] !== '' && String(row[0]) !== ym).map((row) => row.slice(0, width));
  // 文字一律加 ' 存成純文字，避免月份、訂單編號被試算表自動轉成日期或數字
  const all = kept.concat(newRows).map((row) => row.map((v) => (typeof v === 'string' && v !== '' ? "'" + v : v)));
  if (values.length > 1) sheet.getRange(2, 1, values.length - 1, Math.max(width, sheet.getLastColumn())).clearContent().removeCheckboxes();
  if (!all.length) return;
  sheet.getRange(2, 1, all.length, width).setValues(all);
  if (checkboxCol) sheet.getRange(2, checkboxCol, all.length, 1).insertCheckboxes();
}

/** 網站中獎頁：已勾選「公布」的名次（前 RANK_PUBLIC_TOP 名，只給遮罩姓名，不給金額與會員編號） */
function publicRanking() {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(RANK_SHEET);
  if (!sheet) return [];
  const byMonth = {};
  sheet.getDataRange().getValues().slice(1).forEach((row) => {
    if (row[9] !== true) return;
    const month = String(row[0]);
    const rank = Number(row[1]);
    if (!/^\d{4}-\d{2}$/.test(month) || !(rank >= 1) || rank > RANK_PUBLIC_TOP) return;
    (byMonth[month] = byMonth[month] || []).push({ rank, name: String(row[3]) });
  });
  return Object.keys(byMonth).sort().reverse().slice(0, RANK_PUBLIC_MONTHS)
    .map((month) => ({ month, entries: byMonth[month].sort((a, b) => a.rank - b.rank) }));
}

/* 出貨抽獎：每張出貨單一列；抽獎與領獎各只寫一次。 */
const SHIPMENT_PRIZE_SHEET = '出貨抽獎與領獎';
const SHIPMENT_PRIZE_POOL = '出貨獎項';
const SHIPMENT_PRIZE_HEADERS = ['出貨單號', '抽獎碼', '發行時間', '抽獎時間', 'LINE ID', '獎品', '領獎單號', '會員編號', '領獎時間', '處理狀態'];
const SHIPMENT_POOL_HEADERS = ['獎品名稱', '權重', '啟用'];
const SHIPMENT_DRAW_LINK = 'https://liff.line.me/2011980723-3dySl95Q?draw=';

function setupShipmentPrize() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  for (const [name, headers] of [[SHIPMENT_PRIZE_SHEET, SHIPMENT_PRIZE_HEADERS], [SHIPMENT_PRIZE_POOL, SHIPMENT_POOL_HEADERS]]) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    }
    checkHeaders(sheet, headers);
  }
}

function issueShipmentPrizeLink() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt('產生出貨抽獎連結', '請輸入唯一出貨單號，例如 WEB-12345 或 SHOPEE-12345。相同單號會取回原連結。', ui.ButtonSet.OK_CANCEL);
  if (response.getSelectedButton() !== ui.Button.OK) return;
  const reference = clean(response.getResponseText()).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{0,79}$/.test(reference)) {
    ui.alert('請使用 1 至 80 個英數、底線或連字號，並以英數開頭。');
    return;
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let code;
  try {
    const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHIPMENT_PRIZE_SHEET);
    checkHeaders(sheet, SHIPMENT_PRIZE_HEADERS);
    const existing = sheet.getDataRange().getValues().slice(1).find(row => String(row[0]) === reference);
    if (existing) {
      code = String(existing[1]);
    } else {
      code = Utilities.getUuid().replace(/-/g, '');
      sheet.appendRow([asText(reference), asText(code), new Date()]);
      SpreadsheetApp.flush();
    }
  } finally {
    lock.releaseLock();
  }
  if (!/^[a-f0-9]{32}$/.test(code)) throw new Error('抽獎碼欄位不正確，請檢查原工作表');
  const template = HtmlService.createTemplateFromFile('ShipmentQr');
  template.link = SHIPMENT_DRAW_LINK + code;
  template.reference = reference;
  ui.showModalDialog(template.evaluate().setWidth(450).setHeight(540), '出貨抽獎 QR Code');
}

function shipmentPrize(data) {
  const code = clean(data.code);
  const operation = data.operation;
  if (!/^[a-f0-9]{32}$/.test(code) || !['status', 'draw', 'claim'].includes(operation)) fail('請掃描包裹內的有效抽獎碼');
  // 新客用現有 LINE 驗證後發的註冊憑證，會員用既有登入憑證。
  const ticket = data.ticket && CacheService.getScriptCache().get('signup:' + clean(data.ticket));
  const lineId = data.token ? findSession(clean(data.token)) : ticket && JSON.parse(ticket).lineId;
  if (!lineId) fail('LINE 驗證已逾時，請重新掃描包裹上的抽獎碼', { expired: true });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHIPMENT_PRIZE_SHEET);
    if (!sheet) fail('出貨抽獎尚未開放，請聯絡店家');
    checkHeaders(sheet, SHIPMENT_PRIZE_HEADERS);
    const rows = sheet.getDataRange().getValues().slice(1);
    const index = rows.findIndex(row => String(row[1]) === code);
    if (index < 0) fail('查不到此抽獎碼，請確認包裹上的連結');
    const row = rows[index];
    if (row[4] && row[4] !== lineId) fail('此抽獎碼已由其他 LINE 帳號使用');
    if (operation === 'draw' && !row[4]) {
      const prize = chooseShipmentPrize(ss);
      sheet.getRange(index + 2, 4, 1, 3).setValues([[new Date(), asText(lineId), asText(prize)]]);
      SpreadsheetApp.flush();
      row[4] = lineId;
      row[5] = prize;
    }
    if (operation === 'claim' && !row[6]) {
      if (!row[5]) fail('請先完成抽獎');
      const member = data.token && findMember(lineId);
      if (!member || !member.row[8]) fail('請先完成會員註冊，再確認領獎');
      row[6] = 'PR-' + Utilities.getUuid().toUpperCase();
      row[9] = '待處理';
      sheet.getRange(index + 2, 7, 1, 4).setValues([[row[6], asText(String(member.row[8])), new Date(), row[9]]]);
      SpreadsheetApp.flush();
    }
    return { prize: String(row[5] || ''), claimId: String(row[6] || ''), status: String(row[9] || '') };
  } finally {
    lock.releaseLock();
  }
}

function chooseShipmentPrize(ss) {
  const pool = ss.getSheetByName(SHIPMENT_PRIZE_POOL);
  if (!pool) fail('店家尚未設定抽獎獎項');
  checkHeaders(pool, SHIPMENT_POOL_HEADERS);
  const prizes = pool.getDataRange().getValues().slice(1)
    .map(([name, weight, enabled]) => ({ name: clean(name), weight: Number(weight), enabled }))
    .filter(prize => prize.name && prize.name.length <= 100 && Number.isInteger(prize.weight) &&
      prize.weight > 0 && prize.weight <= 1000000 && (prize.enabled === true || prize.enabled === '是'));
  const total = prizes.reduce((sum, prize) => sum + prize.weight, 0);
  if (!total) fail('店家尚未啟用抽獎獎項');
  let pick = Math.floor(Math.random() * total);
  for (const prize of prizes) {
    pick -= prize.weight;
    if (pick < 0) return prize.name;
  }
}

/* 實體刮卡領獎：與出貨隨機抽獎分開；新隨機碼建立永久對照，簽發不建立領獎紀錄。 */
const CARD_TABLES = {
  '刮卡活動': ['活動代碼', '活動名稱', '啟用'],
  '刮卡獎項': ['活動代碼', '獎項代碼', '獎項名稱', '刮卡張數', '啟用'],
  '刮卡領獎紀錄': ['活動代碼', '獎券代碼', '獎項代碼', '獎項名稱', '刮卡張數', '會員編號', '領取時間', '狀態', '領獎單號'],
};

/** 只建立缺少的表，不填入範例、不覆寫既有資料，也不自動產生密鑰。 */
function setupCardClaims() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = cardSpreadsheet_();
    for (const name of Object.keys(CARD_TABLES)) {
      let sheet = ss.getSheetByName(name);
      if (!sheet) {
        sheet = ss.insertSheet(name);
        sheet.getRange(1, 1, 1, CARD_TABLES[name].length).setValues([CARD_TABLES[name]]);
        sheet.setFrozenRows(1);
      }
      checkHeaders(sheet, CARD_TABLES[name]);
    }
  } finally { lock.releaseLock(); }
}

function cardRows_(name) {
  const sheet = cardSpreadsheet_().getSheetByName(name);
  checkHeaders(sheet, CARD_TABLES[name]);
  return { sheet, rows: sheet.getDataRange().getValues().slice(1).filter(r => r.some(v => v !== '')) };
}
function cardEnabled_(value) { return value === true || value === '是'; }
function cardId_(value) { return typeof value === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(value); }
function cardPrize_(campaign, prize) {
  const activities = cardRows_('刮卡活動').rows.filter(r => String(r[0]) === campaign);
  const prizes = cardRows_('刮卡獎項').rows.filter(r => String(r[0]) === campaign && String(r[1]) === prize);
  if (activities.length !== 1 || prizes.length !== 1) fail('活動或獎項設定不存在或重複，請聯絡店家');
  const a = activities[0], p = prizes[0];
  if (!cardEnabled_(a[2]) || !cardEnabled_(p[4])) fail('此活動或獎項目前未開放領取');
  if (!String(p[2]).trim() || String(p[2]).length > 100 || !Number.isSafeInteger(Number(p[3])) || Number(p[3]) < 1) fail('獎項設定不完整，請聯絡店家');
  return { name: String(p[2]), quantity: Number(p[3]) };
}
function cardSecret_() {
  const secret = PropertiesService.getScriptProperties().getProperty('CARD_CLAIM_SIGNING_KEY');
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) throw new Error('請設定 CARD_CLAIM_SIGNING_KEY：32 bytes 隨機金鑰的 64 位十六進位字串');
  return secret;
}
function cardSignature_(body) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body, cardSecret_(), Utilities.Charset.UTF_8)).replace(/=+$/, '');
}

/** 僅供受信任的 Apps Script 管理端呼叫；不註冊為公開 API。
 * 呼叫者須持久保存 campaign/prize/ticket 對照；重跑必須使用相同 ticket。
 * 回傳憑證暫不組網址，等領獎入口完成再提供正式可印刷網址。
 */
function issueCardCredential_(campaign, prize, ticket) {
  if (!cardId_(campaign) || !cardId_(prize) || !/^[a-f0-9]{32}$/.test(ticket)) throw new Error('簽發參數不正確');
  const p = cardPrize_(campaign, prize);
  const payload = JSON.stringify([1, campaign, ticket, prize, p.name, p.quantity]);
  const body = Utilities.base64EncodeWebSafe(payload, Utilities.Charset.UTF_8).replace(/=+$/, '');
  return body + '.' + cardSignature_(body);
}
function verifyCardCredential_(credential) {
  if (typeof credential !== 'string' || credential.length > 1500 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(credential)) fail('領獎憑證無效，請重新掃描');
  const parts = credential.split('.'), expected = cardSignature_(parts[0]);
  // 固定長度比較，不因第一個不同字元提早結束。
  let mismatch = expected.length ^ parts[1].length;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ parts[1].charCodeAt(i);
  if (mismatch) fail('領獎憑證無效，請重新掃描');
  let p;
  try { p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString('UTF-8')); }
  catch (_) { fail('領獎憑證無效，請重新掃描'); }
  if (!Array.isArray(p) || !((p[0]===1&&p.length===6)||(p[0]===2&&p.length===7&&typeof p[6]==='string'&&/^\d{1,12}-\d{1,12}-\d{1,12}$/.test(p[6]))) || !cardId_(p[1]) || !/^[a-f0-9]{32}$/.test(p[2]) || !cardId_(p[3]) || typeof p[4] !== 'string' || !p[4] || p[4].length > 100 || !Number.isSafeInteger(p[5]) || p[5] < 1) fail('領獎憑證內容無效');
  return { campaign:p[1], ticket:p[2], prize:p[3], name:p[4], quantity:p[5], serial:p[0]===2?p[6]:null };
}

/** POST action=cardClaim，operation=status 或 claim。
 * 身分只採用現有登入憑證；不使用瀏覽器傳來的會員編號或獎項。
 * 不使用 Cookie 驗證，故跨站表單無法代替會員送出有效操作。
 */
function cardClaim(data) {
  if (!['status', 'claim'].includes(data.operation)) fail('不支援的領獎操作');
  const lineId = typeof data.token === 'string' && findSession(data.token);
  const member = lineId && findMember(lineId);
  const memberCode = member && String(member.row[8] || '');
  if (!memberCode) fail('請先登入並完成會員註冊', { expired:true });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) fail('領獎人數較多，請稍後重試');
  try {
    // 新舊入口共用同一把鎖與同一筆獎券識別，不能各領一次。
    const p = cardResolveEntry_(data.code || data.credential);
    const registered = cardFindRegistered_(p);
    const table = cardRows_('刮卡領獎紀錄');
    const matches = table.rows.filter(r => String(r[0]) === p.campaign && String(r[1]) === p.ticket);
    if (matches.length > 1) fail('領獎紀錄異常，請聯絡店家');
    if (matches.length) {
      const r = matches[0];
      if (String(r[5]) !== memberCode) return { status:'already_claimed', message:'此獎券已領取' };
      if (data.operation === 'claim') cardSyncRegistered_(registered,r,String(member.row[2]||memberCode));
      return { status:'claimed', serial:p.serial, claimId:String(r[8]), prize:{id:String(r[2]),name:String(r[3]),quantity:Number(r[4])} };
    }
    // 已領紀錄優先回傳，後續停用不會讓成功重試變成失敗。
    cardPrize_(p.campaign, p.prize);
    if (registered && String(registered.row[5])!=='未領獎') fail('此序號已有兌獎註記，請聯絡店家核對');
    const result = { status:'available', serial:p.serial, prize:{ id:p.prize, name:p.name, quantity:p.quantity } };
    if (data.operation === 'status') return result;
    const claimId = 'CC-' + Utilities.getUuid();
    const claimedAt=new Date();
    table.sheet.appendRow([asText(p.campaign), asText(p.ticket), asText(p.prize), asText(p.name), p.quantity, asText(memberCode), claimedAt, '已領取', asText(claimId)]);
    SpreadsheetApp.flush();
    // 正式紀錄先落表；分頁同步失敗時，同會員重試會修復顯示，不會再次發獎。
    cardSyncRegistered_(registered,[p.campaign,p.ticket,p.prize,p.name,p.quantity,memberCode,claimedAt],String(member.row[2]||memberCode));
    // 只建立紀錄；不增加點數、不扣庫存、不建立出貨單。
    return { ...result, status:'claimed', claimId };
  } finally { lock.releaseLock(); }
}

/* 中獎名單匯入與依刮數查閱。正式領獎紀錄是唯一判斷依據，分頁是可修復的顯示。 */
// 切換時由管理員遷移工具在同一把鎖內設定；已遷移後缺少目標時停止，避免回寫舊領獎表。
function cardSpreadsheet_() {
  const props=PropertiesService.getScriptProperties();
  const id=props.getProperty('CARD_DATA_SPREADSHEET_ID');
  if (!id && props.getProperty('CARD_DATA_MIGRATED')==='yes') throw new Error('獨立兌獎試算表設定遺失，請店家檢查 CARD_DATA_SPREADSHEET_ID；不會回寫舊表');
  return SpreadsheetApp.openById(id || SPREADSHEET_ID);
}
const CARD_REGISTER_HEADERS = ['刮數','中間碼','編號','中獎獎項','完整序號','兌獎狀態','領獎人','領獎日期','備註','活動代碼','獎券代碼','獎項代碼','來源檔案','來源列','匯入時間'];
function cardNumber_(value) {
  const s = String(value).trim();
  if (!/^\d{1,12}$/.test(s)) fail('刮數、中間碼及編號必須為 Excel 中的非負整數，不含分隔符號');
  const n = Number(s);
  if (!Number.isSafeInteger(n)) fail('序號數字超出可處理範圍');
  return String(n);
}
function cardSerial_(a,b,c) { return [a,b,c].map(cardNumber_).join('-'); }
function cardTicket_(campaign, serial) { return sha256(JSON.stringify(['card-register-v1',campaign,serial])).slice(0,32); }
function cardRegisterName_(count) { return cardNumber_(count)+'刮'; }
function cardParseImport_(sources) {
  const records = [], seen = new Set();
  for (const source of sources) {
    const rows = source.values;
    const header = rows.length && rows[0][0]==='刮數' && rows[0][1]==='中間碼' && rows[0][2]==='編號';
    for (let i=header?1:0; i<rows.length; i++) {
      const row=rows[i];
      if (row.every(v=>v==='' || v===null)) continue;
      if (row.slice(4).some(v=>v!=='' && v!==null)) fail('工作表「'+source.name+'」第 '+(i+1)+' 列含額外資料；請提供只有 A～D 四欄的中獎原始檔，勿匯入舊兌獎登記表');
      if (row.length<4 || row.slice(0,4).some(v=>v==='' || v===null || v===undefined)) fail('工作表「'+source.name+'」第 '+(i+1)+' 列缺少 A～D 資料');
      const a=cardNumber_(row[0]),b=cardNumber_(row[1]),c=cardNumber_(row[2]);
      if (Number(a)<1) fail('刮數必須大於 0');
      const text=String(row[3]).trim();
      const match=text.match(/^送同刮數\s*[（(]?\s*(\d+)\s*張\s*[）)]?$/);
      if (!match || Number(match[1])<1 || !Number.isSafeInteger(Number(match[1]))) fail('工作表「'+source.name+'」第 '+(i+1)+' 列獎項「'+text+'」尚無明確對應，未匯入任何資料');
      const serial=[a,b,c].join('-');
      if (seen.has(serial)) fail('匯入檔案內出現重複序號：'+serial);
      seen.add(serial);
      records.push({a,b,c,serial,text,quantity:Number(match[1]),prize:'CARD_'+a+'_'+Number(match[1]),name:a+'刮刮卡'+Number(match[1])+'張',source:source.name,row:i+1});
      if (records.length>10000) fail('單次最多處理 10000 筆，請拆分檔案後再匯入');
    }
  }
  if (!records.length) fail('檔案內沒有中獎資料');
  return records;
}
function cardRegisterRows_(sheet) {
  checkHeaders(sheet,CARD_REGISTER_HEADERS);
  return sheet.getDataRange().getValues().slice(1).map((row,i)=>({row,index:i+2})).filter(x=>x.row.some(v=>v!==''));
}
function cardFindRegistered_(p) {
  if (!p.serial) return null; // 舊版未綁序號的券仍照舊處理。
  const count=p.serial.split('-')[0];
  const sheet=cardSpreadsheet_().getSheetByName(cardRegisterName_(count));
  if (!sheet) fail('此序號尚未匯入，請聯絡店家');
  const found=cardRegisterRows_(sheet).filter(x=>String(x.row[4])===p.serial);
  if (found.length!==1) fail('序號資料不存在或重複，請聯絡店家');
  const item=found[0],r=item.row;
  if (cardSerial_(r[0],r[1],r[2])!==p.serial || String(r[9])!==p.campaign || String(r[10])!==p.ticket || String(r[11])!==p.prize) fail('領獎憑證與序號不一致');
  return {sheet,index:item.index,row:r};
}
function cardSyncRegistered_(registered,claim,displayName) {
  if (!registered) return;
  registered.sheet.getRange(registered.index,6,1,3).setValues([['已領獎',asText(displayName || String(claim[5])),claim[6]]]);
  SpreadsheetApp.flush();
}
/** 僅受信任管理端簽發 v2；序號納入簽章，前端不能替換序號。 */
function issueRegisteredCardCredential_(campaign,serial) {
  if (!cardId_(campaign) || !/^\d{1,12}-\d{1,12}-\d{1,12}$/.test(serial)) fail('活動或序號格式不正確');
  const ticket=cardTicket_(campaign,serial);
  const sheet=cardSpreadsheet_().getSheetByName(cardRegisterName_(serial.split('-')[0]));
  if (!sheet) fail('查不到此序號');
  const matches=cardRegisterRows_(sheet).filter(x=>String(x.row[4])===serial && String(x.row[9])===campaign);
  if (matches.length!==1) fail('序號不存在或重複');
  const prize=String(matches[0].row[11]);
  const p=cardPrize_(campaign,prize);
  cardFindRegistered_({campaign,ticket,serial,prize});
  const body=Utilities.base64EncodeWebSafe(JSON.stringify([2,campaign,ticket,prize,p.name,p.quantity,serial]),Utilities.Charset.UTF_8).replace(/=+$/,'');
  return body+'.'+cardSignature_(body);
}
/** 全檔驗證後，在與領獎相同的鎖內追加；不清空資料、不重設狀態。 */
function cardImportRows_(campaign,sources,fileName) {
  if (!cardId_(campaign)) fail('活動代碼請用 1～40 個英數、底線或連字號');
  const records=cardParseImport_(sources);
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try {
    const ss=cardSpreadsheet_(),activity=cardRows_('刮卡活動'),prizes=cardRows_('刮卡獎項');
    const activities=activity.rows.filter(r=>String(r[0])===campaign);
    if (activities.length>1) fail('活動代碼重複，請先整理設定');
    const groups=new Map(),plannedPrizes=new Map();let skipped=0;
    // 先檢查所有衝突，資料錯誤時不寫入；服務中斷時可重跑續匯。
    for (const r of records) {
      const name=cardRegisterName_(r.a);
      if (!groups.has(name)) {
        const sheet=ss.getSheetByName(name);
        groups.set(name,{sheet,existing:sheet?cardRegisterRows_(sheet):[],append:[]});
      }
      const group=groups.get(name),existing=group.existing.filter(x=>String(x.row[4])===r.serial);
      if (existing.length>1) fail('分頁內出現重複序號：'+r.serial);
      if (existing.length) {
        const e=existing[0].row;
        if (cardSerial_(e[0],e[1],e[2])!==r.serial || String(e[3])!==r.text || String(e[9])!==campaign || String(e[10])!==cardTicket_(campaign,r.serial) || String(e[11])!==r.prize) fail('序號 '+r.serial+' 已存在，但活動或獎項不同；未覆寫原資料');
        skipped++;
      } else group.append.push(r);
      const matching=prizes.rows.filter(p=>String(p[0])===campaign && String(p[1])===r.prize);
      if (matching.length>1 || (matching.length===1&&(String(matching[0][2])!==r.name||Number(matching[0][3])!==r.quantity))) fail('獎項設定衝突：'+r.prize);
      if (!matching.length)plannedPrizes.set(r.prize,r);
    }
    if (!activities.length)activity.sheet.appendRow([asText(campaign),asText(campaign),'是']);
    for (const [id,r] of plannedPrizes)prizes.sheet.appendRow([asText(campaign),asText(id),asText(r.name),r.quantity,'是']);
    let inserted=0;
    for (const [name,group] of groups) {
      let sheet=group.sheet;
      if (!sheet) {
        sheet=ss.insertSheet(name);
        sheet.getRange(1,1,1,CARD_REGISTER_HEADERS.length).setValues([CARD_REGISTER_HEADERS]);sheet.setFrozenRows(1);
        sheet.getRange(1,1,1,9).setFontWeight('bold').setBackground('#f2f2f2');
        sheet.setColumnWidths(1,3,85);sheet.setColumnWidth(4,190);sheet.setColumnWidth(5,150);sheet.setColumnWidths(6,4,140);
        sheet.hideColumns(10,6);
      }
      if (group.append.length) {
        const now=new Date(),values=group.append.map(r=>[Number(r.a),Number(r.b),Number(r.c),asText(r.text),asText(r.serial),'未領獎','','','',asText(campaign),asText(cardTicket_(campaign,r.serial)),asText(r.prize),asText(fileName+' / '+r.source),r.row,now]);
        sheet.getRange(sheet.getLastRow()+1,1,values.length,CARD_REGISTER_HEADERS.length).setValues(values);
        sheet.getRange(2,8,Math.max(1,sheet.getLastRow()-1),1).setNumberFormat('yyyy/mm/dd hh:mm');inserted+=values.length;
      }
    }
    SpreadsheetApp.flush();
    const links=cardIssueLinks_(campaign,records);
    return {inserted,skipped,total:records.length,sheets:Array.from(groups.keys()),links};
  } finally {lock.releaseLock();}
}
/** 管理員選單入口：輸入 Google Drive 中 XLSX 或 Google 試算表網址。 */
function importCardWinnerExcel() {
  const ui=SpreadsheetApp.getUi();
  const activity=ui.prompt('匯入中獎 Excel','輸入活動代碼（英數、底線或連字號）。新代碼會建立啟用活動；同一批重匯請使用相同代碼。',ui.ButtonSet.OK_CANCEL);
  if(activity.getSelectedButton()!==ui.Button.OK)return;
  const campaign=activity.getResponseText().trim();
  if(!cardId_(campaign)){ui.alert('活動代碼格式不正確');return;}
  const file=ui.prompt('選擇中獎檔案','請先將 Excel 上傳 Google Drive，再貼入該檔案網址或 ID。只接受 A～D 欄原始中獎名單；不支援舊版橫向多組兌獎表。',ui.ButtonSet.OK_CANCEL);
  if(file.getSelectedButton()!==ui.Button.OK)return;
  const input=file.getResponseText().trim(),match=input.match(/\/d\/([A-Za-z0-9_-]{20,})/)||input.match(/[?&]id=([A-Za-z0-9_-]{20,})/);
  const id=match?match[1]:input;
  if(!/^[A-Za-z0-9_-]{20,}$/.test(id)){ui.alert('檔案網址或 ID 不正確');return;}
  try {
    const result=cardImportDriveFile_(id,campaign,summary=>ui.alert('確認匯入','活動：'+campaign+'\n筆數：'+summary.total+'\n刮數分頁：'+summary.sheets.join('、')+'\n重複資料略過，既有狀態不覆寫。',ui.ButtonSet.OK_CANCEL)===ui.Button.OK);
    if(result)ui.alert('匯入完成：新增 '+result.inserted+' 筆，略過相同資料 '+result.skipped+' 筆。\n專屬網址：新增 '+result.links.issued+' 筆、沿用 '+result.links.reused+' 筆、暫不簽發 '+result.links.pending+' 筆。\n請到獨立兌獎檔的「領獎網址」查看。網站已接上，正式印刷前請完成手機測試。');
  } catch(e){ui.alert(e.userMessage||e.message||'匯入暫時失敗，可使用相同檔案及活動代碼重試');}
}
function cardImportDriveFile_(id,campaign,confirm) {
  const file=DriveApp.getFileById(id);let temp=null,sourceId=id;
  if(file.getMimeType()!==MimeType.GOOGLE_SHEETS) {
    if(!/\.xlsx$/i.test(file.getName()))fail('請使用 XLSX 或 Google 試算表');
    const converted=Drive.Files.create({name:'（暫存中獎匯入）'+file.getName(),mimeType:MimeType.GOOGLE_SHEETS},file.getBlob());sourceId=temp=converted.id;
  }
  try {
    const source=SpreadsheetApp.openById(sourceId);
    const sources=source.getSheets().map(sheet=>({name:sheet.getName(),values:sheet.getDataRange().getValues()}));
    const records=cardParseImport_(sources);
    if(confirm&&!confirm({total:records.length,sheets:Array.from(new Set(records.map(r=>cardRegisterName_(r.a))))}))return null;
    return cardImportRows_(campaign,sources,file.getName());
  } finally {if(temp)DriveApp.getFileById(temp).setTrashed(true);}
}


/** 原訂單後台保留匯入選單；兌獎資料另外存放，不建立第二套鎖或登入系統。 */
function openCardRegister() {
  const ss=cardSpreadsheet_();
  const html=HtmlService.createHtmlOutput('<p>兌獎管理資料表</p><p><a target="_blank" rel="noopener" href="'+ss.getUrl()+'">開啟龍來刮兌獎管理</a></p>');
  SpreadsheetApp.getUi().showModalDialog(html,'開啟兌獎管理表');
}


/** 僅在持有 ScriptLock 的匯入流程執行。網址含可領獎憑證，僅限管理員存取。
 * 使用 fragment 避免兌獎碼進入一般伺服器請求；舊入口驗章，新入口查永久對照。
 * 分開儲存網址，不改既有 A～O 欄；重匯沿用已簽發內容。
 */
const CARD_LINK_HEADERS=['活動代碼','完整序號','獎項代碼','獎項名稱','刮卡張數','專屬網址','簽發時間','入口狀態'];
const CARD_CLAIM_URL_BASE='https://minihorsewang.github.io/longlaigua/';
// 永久對照表不是匯出清單；清空「領獎網址」後仍須保留本表。
const CARD_CODE_SHEET='兌獎碼對照';
const CARD_CODE_HEADERS=['隨機兌獎碼','活動代碼','完整序號','獎券代碼','獎項代碼','建立時間'];
function cardCodeRows_() {
  const sheet=cardSpreadsheet_().getSheetByName(CARD_CODE_SHEET);
  if(!sheet)return {sheet:null,rows:[]};
  checkHeaders(sheet,CARD_CODE_HEADERS);
  return {sheet,rows:sheet.getDataRange().getValues().slice(1)};
}
function cardResolveEntry_(entry) {
  if(typeof entry!=='string' || !/^R3_[a-f0-9]{64}$/.test(entry))return verifyCardCredential_(entry);
  const found=cardCodeRows_().rows.filter(r=>String(r[0])===entry);
  if(found.length!==1)fail('兌獎碼不存在或資料異常，請重新掃描或聯絡店家');
  const r=found[0],p={campaign:String(r[1]),serial:String(r[2]),ticket:String(r[3]),prize:String(r[4])};
  // 不採用網址上的序號／獎品，且仍核對原始登記表。
  cardFindRegistered_(p);
  const table=cardRows_('刮卡獎項').rows.filter(x=>String(x[0])===p.campaign&&String(x[1])===p.prize);
  if(table.length!==1)fail('獎項設定不存在或重複，請聯絡店家');
  p.name=String(table[0][2]);p.quantity=Number(table[0][3]);
  if(!p.name.trim()||p.name.length>100||!Number.isSafeInteger(p.quantity)||p.quantity<1)fail('獎項設定不完整');
  return p;
}
/** 僅在匯入既有 ScriptLock 內呼叫；重匯沿用碼，不變動領獎紀錄。 */
function cardIssueRandomCode_(campaign,serial) {
  const ticket=cardTicket_(campaign,serial),table=cardCodeRows_();
  const found=table.rows.filter(r=>String(r[1])===campaign&&String(r[2])===serial);
  if(found.length>1)fail('兌獎碼對照重複，請聯絡店家');
  if(found.length){cardResolveEntry_(String(found[0][0]));return String(found[0][0]);}
  const sheet=cardSpreadsheet_().getSheetByName(cardRegisterName_(serial.split('-')[0]));
  if(!sheet)fail('查不到此序號');
  const registered=cardRegisterRows_(sheet).filter(x=>String(x.row[4])===serial&&String(x.row[9])===campaign);
  if(registered.length!==1)fail('序號不存在或重複');
  const prize=String(registered[0].row[11]);cardPrize_(campaign,prize);cardFindRegistered_({campaign,serial,ticket,prize});
  let code;
  do {code='R3_'+Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');}
  while(table.rows.some(r=>String(r[0])===code));
  let codes=table.sheet;
  if(!codes){codes=cardSpreadsheet_().insertSheet(CARD_CODE_SHEET);codes.getRange(1,1,1,CARD_CODE_HEADERS.length).setValues([CARD_CODE_HEADERS]);codes.setFrozenRows(1);}
  codes.appendRow([code,asText(campaign),asText(serial),asText(ticket),asText(prize),new Date()]);
  SpreadsheetApp.flush();return code;
}
function cardIssueLinks_(campaign,records) {
  const ss=cardSpreadsheet_();let sheet=ss.getSheetByName('領獎網址');
  if(!sheet){sheet=ss.insertSheet('領獎網址');sheet.getRange(1,1,1,CARD_LINK_HEADERS.length).setValues([CARD_LINK_HEADERS]);sheet.setFrozenRows(1);}
  checkHeaders(sheet,CARD_LINK_HEADERS);
  const rows=sheet.getDataRange().getValues().slice(1);let issued=0,reused=0,pending=0;
  for(const r of records){
    const found=rows.filter(x=>String(x[0])===campaign&&String(x[1])===r.serial);
    if(found.length>1)fail('領獎網址出現重複序號，請聯絡管理員：'+r.serial);
    if(found.length){
      const old=found[0],legacy=CARD_CLAIM_URL_BASE+'#card-claim?credential=',simple=CARD_CLAIM_URL_BASE+'#card-claim?code=';
      const prefix=String(old[5]).startsWith(simple)?simple:legacy;
      if(!String(old[5]).startsWith(prefix))fail('既有領獎網址格式不符，未覆寫：'+r.serial);
      const p=cardResolveEntry_(String(old[5]).slice(prefix.length));
      if(p.campaign!==campaign||p.serial!==r.serial||p.ticket!==cardTicket_(campaign,r.serial)||p.prize!==r.prize||p.name!==r.name||p.quantity!==r.quantity||String(old[2])!==p.prize||String(old[3])!==p.name||Number(old[4])!==p.quantity)fail('既有領獎網址與獎項不符，未覆寫：'+r.serial);
      reused++;continue;
    }
    // 停用設定不被重匯重新啟用，也不替停用活動簽發新券。
    const a=cardRows_('刮卡活動').rows.filter(x=>String(x[0])===campaign);
    const prizes=cardRows_('刮卡獎項').rows.filter(x=>String(x[0])===campaign&&String(x[1])===r.prize);
    if(a.length===1&&!cardEnabled_(a[0][2])||prizes.length===1&&!cardEnabled_(prizes[0][4])){pending++;continue;}
    const code=cardIssueRandomCode_(campaign,r.serial);
    const row=[asText(campaign),asText(r.serial),asText(r.prize),asText(r.name),r.quantity,CARD_CLAIM_URL_BASE+'#card-claim?code='+code,new Date(),'簡化兌獎碼，請保留兌獎碼對照表'];
    sheet.appendRow(row);rows.push(row);issued++;
  }
  SpreadsheetApp.flush();return {issued,reused,pending};
}

/** 新兌獎管理表的資料庫入口；沿用本專案屬性與同一把 ScriptLock。 */
function importCardWinnerExcelFromRegister() {
  const active=SpreadsheetApp.getActiveSpreadsheet();
  if(!active || active.getId()!==cardSpreadsheet_().getId()) throw new Error("請從龍來刮－刮卡兌獎管理的選單執行匯入");
  return importCardWinnerExcel();
}


// 匯入預覽只保存本程式建立的私人轉檔，確認前不寫正式名單。
const CARD_PREVIEW_PREFIX='CARD_IMPORT_PREVIEW:';
const CARD_UPLOAD_MAX=5*1024*1024;
function cardRequireRegister_() {
  const active=SpreadsheetApp.getActiveSpreadsheet();
  if(!active || active.getId()!==cardSpreadsheet_().getId()) throw new Error('請從龍來刮－刮卡兌獎管理執行匯入');
}
function cardPreviewOwner_(){return Session.getTemporaryActiveUserKey();}
function cardPreviewSources_(id){return SpreadsheetApp.openById(id).getSheets().map(s=>({name:s.getName(),values:s.getDataRange().getValues()}));}
function cardDiscardPreview_(key,record){
  // 只清除由伺服器保存的自建轉檔 ID，絕不採用前端傳來的檔案 ID 刪檔。
  DriveApp.getFileById(record.sourceId).setTrashed(true);
  PropertiesService.getScriptProperties().deleteProperty(key);
}
function cardCleanupPreviews_(){
  const props=PropertiesService.getScriptProperties(),all=props.getProperties(),now=Date.now();
  for(const key of Object.keys(all).filter(k=>k.startsWith(CARD_PREVIEW_PREFIX))){
    try {const r=JSON.parse(all[key]);if(r.expiresAt<now)cardDiscardPreview_(key,r);}catch(e){/* 暫存清理失敗不刪來源，也不阻擋其他預覽。 */}
  }
}
function cardCreatePreview_(campaign,name,sourceId){
  let saved=false;
  try {
    const sources=cardPreviewSources_(sourceId),records=cardParseImport_(sources),prizes={};
    for(const r of records)prizes[r.name]=(prizes[r.name]||0)+1;
    const ticket=Utilities.getUuid(),record={campaign,name,sourceId,owner:cardPreviewOwner_(),expiresAt:Date.now()+15*60*1000,hash:sha256(JSON.stringify(sources))};
    PropertiesService.getScriptProperties().setProperty(CARD_PREVIEW_PREFIX+ticket,JSON.stringify(record));saved=true;
    return {ticket,campaign,fileName:name,total:records.length,sheets:Array.from(new Set(records.map(r=>cardRegisterName_(r.a)))),prizes:Object.keys(prizes).map(name=>({name,count:prizes[name]})),serials:records.slice(0,10).map(r=>r.serial)};
  } finally {if(!saved)DriveApp.getFileById(sourceId).setTrashed(true);}
}
/** 程式庫管理端：表單檔案 Blob，非公開網站 API。 */
function previewCardWinnerUpload(campaign,blob){
  cardRequireRegister_();if(!cardId_(campaign))fail('活動代碼請用 1～40 個英數、底線或連字號');
  if(!blob || typeof blob.getBytes!=='function' || !/\.xlsx$/i.test(blob.getName()))fail('請選擇 .xlsx 格式的 Excel');
  const bytes=blob.getBytes();
  if(bytes.length<4 || bytes.length>CARD_UPLOAD_MAX)fail('Excel 必須非空白，且檔案大小不可超過 5 MB');
  if((bytes[0]&255)!==80 || (bytes[1]&255)!==75 || (bytes[2]&255)!==3 || (bytes[3]&255)!==4)fail('檔案不是有效的 XLSX，請重新另存為 .xlsx');
  cardCleanupPreviews_();
  const file=Drive.Files.create({name:'（暫存中獎預覽）'+blob.getName(),mimeType:MimeType.GOOGLE_SHEETS},blob);
  return cardCreatePreview_(campaign,blob.getName(),file.id);
}
/** Drive 路徑也建立私人副本，防止預覽後原檔被改、或清理時刪掉原檔。 */
function previewCardWinnerDrive(campaign,input){
  cardRequireRegister_();if(!cardId_(campaign))fail('活動代碼格式不正確');
  input=String(input||'').trim();const match=input.match(/\/d\/([A-Za-z0-9_-]{20,})/)||input.match(/[?&]id=([A-Za-z0-9_-]{20,})/),id=match?match[1]:input;
  if(!/^[A-Za-z0-9_-]{20,}$/.test(id))fail('Google Drive 檔案網址或 ID 不正確，請勿貼資料夾網址');
  const original=DriveApp.getFileById(id);let copy;
  if(original.getMimeType()===MimeType.GOOGLE_SHEETS){cardCleanupPreviews_();copy=original.makeCopy('（暫存中獎預覽）'+original.getName());}
  else {
    if(!/\.xlsx$/i.test(original.getName()))fail('請提供 XLSX 或 Google 試算表');
    if(original.getSize()>CARD_UPLOAD_MAX)fail('Excel 檔案大小不可超過 5 MB');
    cardCleanupPreviews_();copy=Drive.Files.create({name:'（暫存中獎預覽）'+original.getName(),mimeType:MimeType.GOOGLE_SHEETS},original.getBlob());
  }
  return cardCreatePreview_(campaign,original.getName(),typeof copy.getId==='function'?copy.getId():copy.id);
}
function cardGetPreview_(ticket){
  if(typeof ticket!=='string'||!/^[A-Za-z0-9-]{20,80}$/.test(ticket))fail('預覽資料無效，請重新選檔');
  const key=CARD_PREVIEW_PREFIX+ticket,raw=PropertiesService.getScriptProperties().getProperty(key);
  if(!raw)fail('預覽已結束，請重新選檔；如剛才已確認匯入，請先查看資料表');
  const record=JSON.parse(raw);
  if(record.owner!==cardPreviewOwner_())fail('預覽不屬於目前帳號，請重新選檔');
  if(record.expiresAt<Date.now()){cardDiscardPreview_(key,record);fail('預覽超過 15 分鐘，請重新選檔');}
  return {key,record};
}
function confirmCardWinnerPreview(ticket){
  cardRequireRegister_();const {key,record}=cardGetPreview_(ticket);
  const sources=cardPreviewSources_(record.sourceId);
  if(sha256(JSON.stringify(sources))!==record.hash)fail('預覽檔案內容已變更，請取消後重新選檔');
  // 匯入本體仍使用同一專案 ScriptLock，與網站領獎互斥，重送亦去重。
  const result=cardImportRows_(record.campaign,sources,record.name);
  let warning='';try{cardDiscardPreview_(key,record);}catch(e){warning='匯入已完成，暫存清理稍後會重試。';}
  return {...result,warning};
}
function cancelCardWinnerPreview(ticket){
  cardRequireRegister_();const {key,record}=cardGetPreview_(ticket);cardDiscardPreview_(key,record);return {cancelled:true};
}
