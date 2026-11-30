/* Draws img/og-image.jpg, the 1200x630 picture shown when a link to the site is shared. Usage: node tools/make_og_image.js (needs Playwright) */
const { chromium } = require('playwright'); const fs=require('fs');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1200,height:630}});
const ic=fs.readFileSync(__dirname + '/../img/icon.png').toString('base64');
await p.setContent(`<html><body style="margin:0;width:1200px;height:630px;background:linear-gradient(135deg,#0c3d3b,#145a55);font-family:Inter,Helvetica,Arial,sans-serif;color:#fff;display:flex;flex-direction:column;justify-content:center;padding:0 90px;box-sizing:border-box;border-bottom:10px solid #f5b731">
<div style="display:flex;align-items:center;gap:22px"><img src="data:image/png;base64,${ic}" width="96" height="96" style="border-radius:50%"><div style="font-size:72px;font-weight:800">Phy<span style="color:#f5b731">Nik</span></div></div>
<div style="font-size:54px;font-weight:700;margin-top:34px;line-height:1.15">IGCSE Physics (0625)<br>Question Bank &amp; Past Papers</div>
<div style="font-size:30px;margin-top:24px;color:#cfe7e3">Past paper questions with answers · by chapter · free online quiz</div></body></html>`);
await p.screenshot({path:__dirname + '/../img/og-image.jpg',type:'jpeg',quality:85});await b.close();})();
