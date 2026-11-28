// Runs after `vite build`: writes one HTML file per route with its own title,
// description and Open Graph tags (so WhatsApp previews work), plus sitemap.xml.
import fs from 'node:fs';
import path from 'node:path';

const site = JSON.parse(fs.readFileSync('src/data/site.json', 'utf8'));
const vids = JSON.parse(fs.readFileSync('src/data/videos.json', 'utf8'));
const dist = 'dist';
const tpl = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const D = site.domain;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const og = `${D}/og.png`;

const pages = [
  ['/', 'భూతద్దం (Bhoothaddam) — తెలుగులో 3D సైన్స్ వివరణలు | Telugu 3D science explainers',
    'రోజువారీ చిన్న చర్యల వెనుక దాగిన సైన్స్‌ను తెలుగులో 3Dలో చూపిస్తాం. Telugu 3D science explainers: tiny everyday actions, huge hidden systems.', og],
  ['/videos', 'వీడియోలు | Videos — Bhoothaddam', 'అన్ని భూతద్దం వీడియోలు: శరీరం, టెక్, ఇంజనీరింగ్, రోజువారీ వస్తువులు. All Bhoothaddam science explainers in Telugu.', og],
  ['/services', 'బ్రాండ్ల కోసం 3D వీడియోలు & స్పాన్సర్‌షిప్‌లు | Services — Bhoothaddam', '30–60 సెకన్ల 3D ప్రొడక్ట్ ఎక్స్‌ప్లైనర్లు మరియు ఛానెల్ స్పాన్సర్‌షిప్‌లు. 3D product explainers for brands and channel sponsorships.', og],
  ['/about', 'మా గురించి | About — Bhoothaddam', 'భూతద్దం అంటే ఏమిటి, మా లక్ష్యం, వీడియోలు ఎలా తయారవుతాయి. What Bhoothaddam means and how we make our videos.', og],
  ['/suggest', 'టాపిక్ సూచించండి | Suggest a topic — Bhoothaddam', 'తర్వాతి వీడియోకు మీ ప్రశ్న చెప్పండి. Tell us what to zoom into next.', og],
];
for (const v of vids) {
  pages.push([`/v/${v.slug}`, `${v.title.te} | ${v.title.en} — Bhoothaddam`, `${v.summary.te} ${v.summary.en}`,
    v.ytId ? `https://i.ytimg.com/vi/${v.ytId}/hqdefault.jpg` : og]);
}

const render = (title, desc, url, img) =>
  tpl.replaceAll('__TITLE__', esc(title)).replaceAll('__DESC__', esc(desc)).replaceAll('__URL__', url).replaceAll('__IMG__', img);

for (const [route, title, desc, img] of pages) {
  const url = D + (route === '/' ? '/' : route + '/');
  const out = route === '/' ? path.join(dist, 'index.html') : path.join(dist, route, 'index.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, render(title, desc, url, img));
}
fs.writeFileSync(path.join(dist, '404.html'), render(pages[0][1], pages[0][2], D + '/', og));
fs.writeFileSync(path.join(dist, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  pages.map(([r]) => `  <url><loc>${D}${r === '/' ? '/' : r + '/'}</loc></url>`).join('\n') + `\n</urlset>\n`);
console.log(`prerendered ${pages.length} routes + sitemap`);
