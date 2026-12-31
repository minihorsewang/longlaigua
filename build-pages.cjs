'use strict';

// 只發布前端白名單；不把 Apps Script、公司文件或測試資料放到公開網站。
const fs = require('node:fs');
const path = require('node:path');
const outputDirectory = path.join(__dirname, 'public');
const publicFiles = [
  'index.html', 'liff.html', 'app.js', 'style.css', 'line-config.js',
  'liff-entry.js', 'taiwan-counties.js', 'station-map.js', 'station-map.css',
  'station-config.js', 'taiwan-map-LICENSE.txt',
  'tw-11134207-820lf-mn3u73a3ysjoae.webp', '_headers', 'robots.txt', 'sitemap.xml',
];
fs.mkdirSync(outputDirectory, { recursive: true });
for (const file of publicFiles) {
  fs.copyFileSync(path.join(__dirname, file), path.join(outputDirectory, file));
}
// 保留真正的 404，避免找不到的路徑被當成首頁收錄。
fs.writeFileSync(path.join(outputDirectory, '404.html'), '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="robots" content="noindex"><title>找不到頁面</title><h1>找不到頁面</h1><a href="/">返回首頁</a></html>\n');
console.log(`Pages 前端建置完成：${publicFiles.length + 1} 個檔案。`);
