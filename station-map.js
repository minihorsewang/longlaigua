'use strict';

// 獨立模組，只在站點分頁運作；不介入會員註冊地圖或購物流程。
const stationView = { sites: [], filtered: [], map: null, pinMap: null, selected: null, resolved: null, request: 0, mode:'2d' };
const stationEscape = value => escapeHtml(value == null ? '' : value);
function stationYoutube(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(u.hostname) && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
}
function stationCreateMap(container, center, zoom, editor = false) {
  const config = window.STATION_MAP_CONFIG;
  if (!config || !window.maplibregl) throw new Error('地圖服務尚未載入，仍可使用站點清單，請稍後重試。');
  const map = new maplibregl.Map({container, style:config.styleUrl, center, zoom, minZoom:config.minZoom || 5, maxZoom:config.maxZoom || 19, maxBounds:config.maxBounds, renderWorldCopies:false, maxPitch:65, pitch:!editor && stationView.mode === '3d' ? 55 : 0, bearing:0});
  if (!editor) stationOverview(map, false);
  map.on('moveend', () => {
    const current = map.getCenter(); const bounded = stationConstrainCenter(current.lng,current.lat,config.centerBounds);
    if (bounded[0] !== current.lng || bounded[1] !== current.lat) map.jumpTo({center:bounded});
  });
  map.addControl(new maplibregl.NavigationControl({visualizePitch:true}),'top-right');
  map.on('load', () => {
    // 以來源圖層類型調整成深藍雷達風格，保留路名與圖資出處。
    map.getStyle().layers.forEach(layer => {
      if (layer.type === 'background') map.setPaintProperty(layer.id,'background-color','#081521');
      else if (layer.type === 'fill' && layer['source-layer'] === 'water') map.setPaintProperty(layer.id,'fill-color','#0c2a40');
      else if (layer.type === 'fill' && ['landcover','landuse','park'].includes(layer['source-layer'])) map.setPaintProperty(layer.id,'fill-color','#122737');
      else if (layer.type === 'line' && layer['source-layer'] === 'transportation') map.setPaintProperty(layer.id,'line-color','#354f6b');
      else if (layer.type === 'symbol' && layer.layout?.['text-field']) {
        map.setPaintProperty(layer.id,'text-color','#c4d6e3');
        map.setPaintProperty(layer.id,'text-halo-color','#091622');
        // 先過濾地名的座標，避免廈門等外部地名文字延伸進金門顯示窗口。
        if (config.displayWindows?.length) map.setFilter(layer.id,stationLabelFilter(map.getFilter(layer.id),config.displayWindows));
      }
    });
    // 覆蓋底圖與地名，避免全台／3D 視角露出其他國家的地圖。
    // 各窗口保持不重疊，避免產生無效的 GeoJSON 洞。
    if (config.displayWindows?.length) {
      map.addSource('taiwan-display-mask',{type:'geojson',data:stationDisplayMask(config.displayWindows)});
      map.addLayer({id:'taiwan-display-mask',type:'fill',source:'taiwan-display-mask',paint:{'fill-color':'#0c2a40','fill-opacity':1,'fill-antialias':false}});
    }
  });
  let shown = false;
  map.on('error', () => { if (!shown) { shown = true; const el = document.getElementById('station-status'); if (el) el.textContent = '部分地圖資料暫時無法載入，仍可使用站點清單。'; } });
  return map;
}
function stationConstrainCenter(lng,lat,bounds) {
  if (!bounds) return [lng,lat];
  return [Math.max(bounds[0][0],Math.min(bounds[1][0],lng)),Math.max(bounds[0][1],Math.min(bounds[1][1],lat))];
}
function stationLabelFilter(original,windows) {
  const within = ['within',{type:'MultiPolygon',coordinates:windows.map(ring => [ring])}];
  return original ? ['all',original,within] : within;
}
function stationOverview(map, animate = true) {
  map.fitBounds(window.STATION_MAP_CONFIG.overviewBounds,{padding:40,bearing:0,pitch:stationView.mode === '3d' ? 55 : 0,duration:animate ? 600 : 0});
}
function stationDisplayMask(windows) {
  // 顯示窗口互不相交；洞的方向與外圈相反。
  const signedArea = ring => ring.reduce((sum,p,i) => { const next = ring[(i+1)%ring.length]; return sum+p[0]*next[1]-next[0]*p[1]; },0);
  const holes = windows.map(ring => signedArea(ring) > 0 ? [...ring].reverse() : ring);
  return {type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[
    [[-180,-85],[180,-85],[180,85],[-180,85],[-180,-85]],...holes,
  ]}};
}
function stationGeoJSON(sites) {
  return {type:'FeatureCollection',features:sites.filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lng)).map(s => ({type:'Feature',properties:{id:s.id,name:s.name || s.address},geometry:{type:'Point',coordinates:[s.lng,s.lat]}}))};
}
function stationMapLayers(map) {
  map.addSource('station-points',{type:'geojson',data:stationGeoJSON(stationView.filtered),cluster:true,clusterMaxZoom:15,clusterRadius:45});
  map.addLayer({id:'station-glow',type:'circle',source:'station-points',paint:{'circle-color':'#23c5ed','circle-radius':['case',['has','point_count'],30,19],'circle-blur':1,'circle-opacity':.65}});
  map.addLayer({id:'station-clusters',type:'circle',source:'station-points',filter:['has','point_count'],paint:{'circle-color':'#134b64','circle-radius':21,'circle-stroke-color':'#77e4ff','circle-stroke-width':2}});
  map.addLayer({id:'station-count',type:'symbol',source:'station-points',filter:['has','point_count'],layout:{'text-field':['get','point_count_abbreviated'],'text-font':['Noto Sans Regular'],'text-size':14},paint:{'text-color':'#ffffff'}});
  map.addLayer({id:'station-dots',type:'circle',source:'station-points',filter:['!', ['has','point_count']],paint:{'circle-color':'#f7fbff','circle-radius':8,'circle-stroke-color':'#3cc9ef','circle-stroke-width':3}});
  map.addLayer({id:'station-names',type:'symbol',source:'station-points',filter:['!', ['has','point_count']],minzoom:12,layout:{'text-field':['get','name'],'text-font':['Noto Sans Regular'],'text-size':13,'text-offset':[0,1.5],'text-anchor':'top','text-max-width':10},paint:{'text-color':'#fff2d1','text-halo-color':'#071421','text-halo-width':2}});
  const source = window.STATION_MAP_CONFIG.buildingSource;
  if (source && map.getSource(source)) {
    const label = map.getStyle().layers.find(l => l.type === 'symbol');
    map.addLayer({id:'station-buildings',type:'fill-extrusion',source,'source-layer':'building',minzoom:14,layout:{visibility:stationView.mode === '3d' ? 'visible' : 'none'},paint:{'fill-extrusion-color':'#39516a','fill-extrusion-height':['coalesce',['get','render_height'],8],'fill-extrusion-base':['coalesce',['get','render_min_height'],0],'fill-extrusion-opacity':.75}},label?.id);
  }
  map.on('click','station-dots', e => { const id = e.features?.[0]?.properties?.id; if (id) stationDetail(id); });
  map.on('click','station-clusters', async e => {
    try { const feature = e.features[0]; const zoom = await map.getSource('station-points').getClusterExpansionZoom(feature.properties.cluster_id); map.easeTo({center:feature.geometry.coordinates,zoom}); }
    catch { /* 站點篩選更新期間舊群聚可能已失效，保留目前視角。 */ }
  });
  ['station-dots','station-clusters'].forEach(layer => { map.on('mouseenter',layer,()=>{map.getCanvas().style.cursor='pointer';});map.on('mouseleave',layer,()=>{map.getCanvas().style.cursor='';}); });
}
function stationSetMode(mode) {
  stationView.mode = mode;
  document.querySelectorAll('[data-station-mode]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.stationMode === mode)));
  const map = stationView.map; if (!map) return;
  map.easeTo({pitch:mode === '3d' ? 55 : 0,bearing:mode === '3d' ? map.getBearing() : 0,duration:600});
  if (map.getLayer('station-buildings')) map.setLayoutProperty('station-buildings','visibility',mode === '3d' ? 'visible' : 'none');
}
async function renderStationMap() {
  const version = ++stationView.request;
  stationView.filtered = [];
  stationView.map?.remove(); stationView.pinMap?.remove(); stationView.map = null; stationView.pinMap = null;
  const root = document.getElementById('page-locations');
  root.innerHTML = `<div class="station-shell">
    <header class="station-heading"><div><span class="station-eyebrow">LUCKY STATIONS</span><h1>找一站，夾一點好運</h1><p>探索娃娃機場，看看大家分享的機台與影片。</p></div><div class="station-actions"><button class="btn btn-primary" id="station-share">分享機台</button><button class="btn btn-outline" id="station-mine">我的分享</button></div></header>
    <div class="station-tools"><input id="station-search" type="search" placeholder="搜尋店名或完整地址" aria-label="搜尋店名或地址"><select id="station-county" aria-label="篩選縣市"><option value="">全部縣市</option></select><select id="station-region" aria-label="切換本島與離島"><option value="">本島與離島</option>${Object.entries(window.STATION_MAP_CONFIG.regions || {}).map(([key,r]) => `<option value="${key}">${stationEscape(r.name)}</option>`).join('')}</select><button class="btn btn-light" id="station-near">找附近</button><button class="btn btn-light" id="station-reset">看全台</button></div>
    <div class="station-mode" role="group" aria-label="地圖視角"><button type="button" data-station-mode="2d" aria-pressed="${stationView.mode === '2d'}">平面</button><button type="button" data-station-mode="3d" aria-pressed="${stationView.mode === '3d'}">3D</button><span>縮放看站點 · 3D 可旋轉，放大查看圖資涵蓋的立體建築</span></div>
    <p id="station-status" class="station-notice" role="status">正在讀取站點…</p>
    <div class="station-layout"><div id="station-map" class="station-map" role="region" aria-label="娃娃機站點地圖"></div><div id="station-list" class="station-list" aria-label="站點清單"></div></div>
    <div id="station-detail"></div><div id="station-editor"></div></div>`;
  try {
    stationView.map = stationCreateMap('station-map',[121,23.7],6.5);
    const map = stationView.map;
    map.on('load', () => { if (stationView.map === map) stationMapLayers(map); });
  } catch (error) { document.getElementById('station-status').textContent = error.message; }
  document.getElementById('station-share').onclick = () => stationEditor();
  document.getElementById('station-mine').onclick = stationMine;
  document.getElementById('station-search').oninput = stationFilter;
  document.getElementById('station-county').onchange = stationFilter;
  document.getElementById('station-region').onchange = event => {
    const region = window.STATION_MAP_CONFIG.regions?.[event.target.value];
    if (region) stationView.map?.fitBounds(region.bounds,{padding:24,maxZoom:region.zoom,duration:600,pitch:stationView.mode === '3d' ? 55 : 0,bearing:0});
  };
  document.querySelectorAll('[data-station-mode]').forEach(b => { b.onclick = () => stationSetMode(b.dataset.stationMode); });
  document.getElementById('station-reset').onclick = () => { document.getElementById('station-search').value = ''; document.getElementById('station-county').value = ''; document.getElementById('station-region').value = ''; stationFilter(); stationSetMode('2d'); if (stationView.map) stationOverview(stationView.map); };
  document.getElementById('station-near').onclick = () => {
    if (!navigator.geolocation) { toast('此瀏覽器不支援定位，請搜尋地址'); return; }
    navigator.geolocation.getCurrentPosition(pos => {
      if (root.hidden || version !== stationView.request) return;
      stationView.map?.easeTo({center:[pos.coords.longitude,pos.coords.latitude],zoom:14});
      toast('已移到附近，可點選標記查看站點');
    }, () => toast('無法取得位置，請用店名或地址搜尋'), { timeout:10000, maximumAge:60000 });
  };
  try {
    const res = await fetch(`${ORDER_API_URL}?action=stations`);
    const result = await res.json();
    if (!result.ok || !Array.isArray(result.stations)) throw new Error(result.error || '站點後台尚未部署，請依 README 完成設定');
    if (version !== stationView.request || root.hidden) return;
    stationView.sites = result.stations;
    const counties = [...new Set(result.stations.map(s => s.county).filter(Boolean))].sort();
    document.getElementById('station-county').innerHTML = '<option value="">全部縣市</option>' + counties.map(c => `<option>${stationEscape(c)}</option>`).join('');
    stationFilter();
  } catch (error) { if (version === stationView.request) document.getElementById('station-status').textContent = error.message; }
}
function stationFilter() {
  const q = document.getElementById('station-search').value.trim().replace(/台/g, '臺');
  const county = document.getElementById('station-county').value;
  const sites = stationView.sites.filter(s => (!county || s.county === county) && `${s.name} ${s.address}`.replace(/台/g, '臺').includes(q));
  document.getElementById('station-status').textContent = `共 ${sites.length} 個站點 · 照片與影片由會員分享`;
  stationView.filtered = sites;
  stationView.map?.getSource('station-points')?.setData(stationGeoJSON(sites));
  const list = document.getElementById('station-list'); list.replaceChildren();
  if (!sites.length) list.innerHTML = '<p>尚無符合的站點，歡迎分享第一台機台。</p>';
  sites.forEach(s => {
    const button = document.createElement('button'); button.className = 'station-item';
    button.innerHTML = `<strong>${stationEscape(s.name || s.address)}</strong><small>${stationEscape(s.address)}</small><small>${Number(s.count) || 0} 則機台分享</small>`;
    button.onclick = () => stationDetail(s.id); list.append(button);
  });
  if ((q || county) && sites.length && stationView.map) {
    const bounds = new maplibregl.LngLatBounds(); sites.forEach(s => bounds.extend([s.lng,s.lat]));
    stationView.map.fitBounds(bounds,{maxZoom:15,padding:45});
  }
}
function stationLogin() {
  if (currentMember() && state.sessionToken) return true;
  toast('請先完成 LINE 會員登入，再回站點地圖分享'); location.hash = '#member'; return false;
}
async function stationDetail(id) {
  stationView.selected = id;
  const target = document.getElementById('station-detail');
  target.innerHTML = '<p role="status">正在讀取分享…</p>';
  try {
    const result = await callApi({ action:'stationContent', stationId:id });
    if (stationView.selected !== id || document.getElementById('page-locations').hidden) return;
    const s = result.station;
    stationView.map?.easeTo({center:[s.lng,s.lat],zoom:16});
    target.innerHTML = `<section class="station-panel"><h2>${stationEscape(s.name || s.address)}</h2><p>${stationEscape(s.address)}</p><div class="station-actions"><a class="btn btn-outline" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.lat+','+s.lng)}">開啟導航</a><button class="btn btn-primary" id="station-add-here">在這裡分享機台</button></div><div id="station-posts"></div></section>`;
    document.getElementById('station-add-here').onclick = () => stationEditor(s);
    const posts = document.getElementById('station-posts');
    if (!result.posts.length) posts.textContent = '目前還沒有分享。';
    result.posts.forEach(p => posts.append(stationPostCard(p, false)));
    target.scrollIntoView({ block:'nearest', behavior:'smooth' });
  } catch (error) { if (stationView.selected === id) target.textContent = error.message; }
}
function stationPostCard(p, mine) {
  const article = document.createElement('article'); article.className = 'station-contribution';
  const yt = stationYoutube(p.youtube);
  article.innerHTML = `<strong>${stationEscape(p.author || '分享會員')}</strong><small> · ${stationEscape(String(p.updated || '').slice(0,10))}</small><p>${stationEscape(p.description)}</p><div class="station-photos"></div>${yt ? `<p><a target="_blank" rel="noopener noreferrer" href="${stationEscape(yt)}">觀看 YouTube 影片／頻道</a></p>` : ''}`;
  (p.photos || []).filter(u => /^https:\/\/drive\.google\.com\/thumbnail\?id=[\w-]+&sz=w800$/.test(u)).forEach(url => {
    const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    const img = document.createElement('img'); img.src = url; img.alt = '會員分享的機台照片'; img.loading = 'lazy';
    img.onerror = () => { a.replaceChildren(document.createTextNode('照片暫時無法載入')); };
    a.append(img); article.querySelector('.station-photos').append(a);
  });
  if (mine) {
    const edit = document.createElement('button'); edit.className = 'btn btn-outline btn-sm'; edit.textContent = '修改我的分享';
    edit.onclick = () => stationEditor(p.station, p); article.append(edit);
    const del = document.createElement('button'); del.className = 'btn btn-light btn-sm'; del.textContent = '刪除我的分享';
    del.onclick = async () => {
      if (!confirm('確定移除這則分享？站點與其他會員的內容會保留。')) return;
      del.disabled = true;
      try { await callApi({ action:'deleteStationPost', token:state.sessionToken, postId:p.id }); await stationMine(); toast('已移除分享'); }
      catch (error) { toast(error.message); del.disabled = false; }
    }; article.append(del);
  } else {
    const report = document.createElement('button'); report.className = 'btn btn-light btn-sm'; report.textContent = '檢舉內容';
    report.onclick = async () => {
      if (!stationLogin()) return;
      const reason = prompt('請簡述檢舉原因（不含個人資料，最多 200 字）'); if (!reason?.trim()) return;
      report.disabled = true;
      try { await callApi({ action:'reportStationPost', token:state.sessionToken, postId:p.id, reason }); toast('已送交管理員處理'); }
      catch (error) { toast(error.message); report.disabled = false; }
    }; article.append(report);
  }
  return article;
}
async function stationMine() {
  if (!stationLogin()) return;
  stationView.selected = null;
  const el = document.getElementById('station-detail'); el.innerHTML = '<section class="station-panel">正在讀取我的分享…</section>';
  try {
    const result = await callApi({ action:'myStationPosts', token:state.sessionToken });
    el.innerHTML = '<section class="station-panel"><h2>我的機台分享</h2></section>';
    if (!result.posts.length) el.firstChild.append('還沒有分享，按「分享機台」開始。');
    result.posts.forEach(p => el.firstChild.append(stationPostCard(p, true)));
    el.scrollIntoView({block:'nearest'});
  } catch (error) { el.textContent = error.message; }
}
function stationEditor(site, post) {
  if (!stationLogin()) return;
  stationView.pinMap?.remove(); stationView.pinMap = null; stationView.resolved = site || null;
  const target = document.getElementById('station-editor');
  target.innerHTML = `<form class="station-form" id="station-form"><h2>${post ? '修改我的分享' : '分享你的機台'}</h2>
    <label>娃娃機場店名（選填）<input name="name" maxlength="80" value="${stationEscape(site?.name || '')}" ${site ? 'readonly' : ''} placeholder="未填時以地址顯示"></label>
    <label>完整地址（必填）<input name="address" required maxlength="180" value="${stationEscape(site?.address || '')}" ${site ? 'readonly' : ''} placeholder="縣市、行政區、路名與門牌"></label>
    <button type="button" class="btn btn-outline" id="station-resolve" ${site ? 'hidden' : ''}>查找已有站點／確認位置</button>
    <div id="station-matches"></div><p id="station-position" role="status">${site ? '已選用共用站點，地址不會被本次分享修改。' : '先輸入地址查找站點，再確認地圖位置。'}</p><div class="station-map station-pin-map" id="station-pin-map" ${site ? 'hidden' : ''}></div>
    <label>機台介紹（選填）<textarea name="description" maxlength="500" rows="3">${stationEscape(post?.description || '')}</textarea></label>
    <label>YouTube 頻道或影片網址（選填）<input name="youtube" type="url" maxlength="500" placeholder="https://www.youtube.com/…" value="${stationEscape(post?.youtube || '')}"></label>
    <label>上傳機台照片（選填，合計最多 5 張）<input name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple><small>每張原圖最多 10 MB，上傳前自動縮小；至少提供照片或 YouTube 其中一項。</small></label>
    <div id="station-existing"></div>
    <label class="station-check"><input type="checkbox" name="consent" required>我有權分享以上照片與影片，並同意公開顯示。照片請勿包含未經同意的人像、電話或其他個人資料。</label>
    <p id="station-form-error" class="station-error" role="alert"></p><div class="station-actions"><button class="btn btn-primary" type="submit">儲存並顯示在地圖</button><button class="btn btn-light" type="button" id="station-cancel">取消</button></div></form>`;
  const form = document.getElementById('station-form');
  (post?.photos || []).forEach((url,i) => {
    const label = document.createElement('label'); label.className = 'station-check';
    const input = document.createElement('input'); input.type = 'checkbox'; input.name = 'keep'; input.value = url; input.checked = true;
    label.append(input, `保留原照片 ${i+1}（取消勾選即移除）`); document.getElementById('station-existing').append(label);
  });
  const invalidate = () => { stationView.resolved = null; document.getElementById('station-position').textContent = '地址已修改，請重新查找位置'; };
  if (!site) form.elements.address.oninput = invalidate;
  document.getElementById('station-cancel').onclick = () => { stationView.pinMap?.remove(); stationView.pinMap = null; target.replaceChildren(); };
  document.getElementById('station-resolve').onclick = async event => {
    const address = form.elements.address.value.trim(); if (address.length < 6) { toast('請輸入完整地址'); return; }
    event.target.disabled = true;
    try {
      const result = await callApi({ action:'resolveStation', token:state.sessionToken, address });
      if (!form.isConnected || form.elements.address.value.trim() !== address) return;
      const matches = document.getElementById('station-matches'); matches.replaceChildren();
      result.matches.forEach(s => { const b = document.createElement('button'); b.type = 'button'; b.className = 'station-item'; b.textContent = `選用 ${s.name || s.address} · ${s.address}`; b.onclick = () => stationEditor(s); matches.append(b); });
      if (result.exact) { stationEditor(result.exact); return; }
      stationView.resolved = { address, ...result.location };
      document.getElementById('station-position').textContent = '請確認標記位於店家；可拖曳標記微調。若上方已有相同場地，請直接選用。';
      if (!window.maplibregl) throw new Error('地圖未載入，無法確認新站點位置；請重試或選用已有站點');
      stationView.pinMap?.remove();
      stationView.pinMap = stationCreateMap('station-pin-map',[result.location.lng,result.location.lat],17,true);
      const marker = new maplibregl.Marker({draggable:true,color:'#de965e'}).setLngLat([result.location.lng,result.location.lat]).addTo(stationView.pinMap);
      marker.on('dragend', () => { const loc = marker.getLngLat(); Object.assign(stationView.resolved, {lat:loc.lat,lng:loc.lng}); });
      stationView.pinMap.resize();
    } catch (error) { if (form.isConnected) { stationView.resolved = null; document.getElementById('station-form-error').textContent = error.message; } }
    finally { if (event.target.isConnected) event.target.disabled = false; }
  };
  const submissionId = post?.id || crypto.randomUUID();
  form.onsubmit = async event => {
    event.preventDefault();
    const err = document.getElementById('station-form-error'); err.textContent = '';
    const controls = [...form.querySelectorAll('input,textarea,button')];
    const previous = controls.map(el => el.disabled);
    controls.forEach(el => { el.disabled = true; });
    try {
      if (!stationView.resolved) throw new Error('請先查找站點並確認位置');
      const resolved = {...stationView.resolved};
      const files = [...form.elements.photos.files]; const keepPhotos = [...form.querySelectorAll('[name=keep]:checked')].map(el => el.value);
      if (files.length+keepPhotos.length > 5) throw new Error('每則分享最多 5 張照片');
      const youtube = form.elements.youtube.value.trim();
      if (youtube && !stationYoutube(youtube)) throw new Error('請填寫 https 的 YouTube 頻道或影片網址');
      if (!files.length && !keepPhotos.length && !youtube) throw new Error('請至少提供一張照片或 YouTube 網址');
      const photos = []; for (const file of files) photos.push(await stationCompress(file));
      const result = await callApi({ action:'saveStationPost', token:state.sessionToken, postId:submissionId, editing:!!post, stationId:resolved.id || '', address:resolved.address, lat:resolved.lat, lng:resolved.lng, name:form.elements.name.value.trim(), description:form.elements.description.value.trim(), youtube, photos, keepPhotos, consent:form.elements.consent.checked });
      stationView.pinMap?.remove(); stationView.pinMap = null; target.replaceChildren(); toast('分享已儲存');
      await renderStationMap(); await stationDetail(result.stationId);
    } catch (error) { err.textContent = error.message; }
    finally { controls.forEach((el,i) => { el.disabled = previous[i]; }); }
  };
  target.scrollIntoView({block:'start',behavior:'smooth'});
}
async function stationCompress(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10*1024*1024) throw new Error('照片限 JPG、PNG、WebP，每張最多 10 MB');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve,reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('照片無法讀取，請換一張')); image.src = url; });
    const ratio = Math.min(1,1200/Math.max(img.width,img.height));
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1,Math.round(img.width*ratio)); canvas.height = Math.max(1,Math.round(img.height*ratio));
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const data = canvas.toDataURL('image/jpeg', .78);
    if (data.length > 700000) throw new Error('照片壓縮後仍過大，請裁切或縮小後重試');
    return data;
  } finally { URL.revokeObjectURL(url); }
}
