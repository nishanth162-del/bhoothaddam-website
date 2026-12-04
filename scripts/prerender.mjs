// Runs after `vite build`: writes one HTML file per route with its own title,
// description and Open Graph tags (so WhatsApp previews work), plus sitemap.xml.
import fs from 'node:fs';
import path from 'node:path';

const site = JSON.parse(fs.readFileSync('src/data/site.json', 'utf8'));
const vids = JSON.parse(fs.readFileSync('src/data/videos.json', 'utf8'));
const cdata = JSON.parse(fs.readFileSync('src/data/courses.json', 'utf8'));
const dist = 'dist';
const tpl = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const D = site.domain;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const og = `${D}/og.png`;

const pages = [
  ['/', 'Bhoothaddam — Telugu 3D science explainers | భూతద్దం',
    'Tiny everyday actions, huge hidden systems — explained in 3D, in Telugu. రోజువారీ చిన్న చర్యల వెనుక దాగిన సైన్స్‌ను తెలుగులో 3Dలో చూపిస్తాం.', og],
  ['/videos', 'Videos | వీడియోలు — Bhoothaddam', 'All Bhoothaddam science explainers in Telugu: body, tech, engineering, everyday objects. అన్ని భూతద్దం వీడియోలు.', og],
  ['/services', 'Services: 3D videos & sponsorships | సేవలు — Bhoothaddam', '30–60s 3D product explainers and channel sponsorships. 30–60 సెకన్ల 3D ప్రొడక్ట్ ఎక్స్‌ప్లైనర్లు, ఛానెల్ స్పాన్సర్‌షిప్‌లు.', og],
  ['/about', 'About | మా గురించి — Bhoothaddam', 'What Bhoothaddam means and how each video is made. భూతద్దం అంటే ఏమిటి, వీడియోలు ఎలా తయారవుతాయి.', og],
  ['/terms', 'Terms of use — Bhoothaddam', 'Terms of use for Bhoothaddam courses and sessions.', og],
  ['/privacy', 'Privacy policy — Bhoothaddam', 'What Bhoothaddam collects and why.', og],
  ['/refunds', 'Refund & cancellation policy — Bhoothaddam', 'All sales final, lifetime access — Bhoothaddam courses and 1-on-1 sessions.', og],
  ['/suggest', 'Suggest a topic | టాపిక్ సూచించండి — Bhoothaddam', 'Tell me what to zoom into next. తర్వాతి వీడియోకు మీ ప్రశ్న చెప్పండి.', og],
];
for (const v of vids) {
  pages.push([`/v/${v.slug}`, `${v.title.en} | ${v.title.te} — Bhoothaddam`, `${v.summary.en} ${v.summary.te}`,
    v.still ? D + v.still : v.ytId ? `https://i.ytimg.com/vi/${v.ytId}/hqdefault.jpg` : og]);
}

// Course app shell: prerendered as plain shells so deep links work. Only /courses and course detail are indexable.
const NOINDEX = 'noindex,nofollow';
pages.push(['/courses', 'Courses: learn to make 3D explainers | కోర్సులు — Bhoothaddam', 'A recorded course on making Bhoothaddam-style 3D explainers, plus 1-on-1 sessions. Join the waitlist. రికార్డెడ్ కోర్సు, వెయిట్‌లిస్ట్.', og]);
for (const c of cdata.courses) {
  pages.push([`/course/${c.slug}`, `${c.title.en} | ${c.title.te} — Bhoothaddam`, `${c.tagline.en} ${c.tagline.te}`, og]);
  for (const m of c.modules) for (const l of m.lessons) pages.push([`/lesson/${l.id}`, `${l.title.en} — ${c.title.en}`, `Lesson: ${l.title.en}`, og, NOINDEX]);
}
for (const p of cdata.products) pages.push([`/checkout/${p.slug}`, site.paymentsOpen ? `Checkout: ${p.title.en} — Bhoothaddam` : `Waitlist: ${p.title.en} — Bhoothaddam`, site.paymentsOpen ? `Buy ${p.title.en}.` : `Join the waitlist for ${p.title.en}.`, og, NOINDEX]);
pages.push(['/account', 'Account — Bhoothaddam', 'Your Bhoothaddam account.', og, NOINDEX]);
pages.push(['/login', 'Sign in — Bhoothaddam', 'Sign in or create your Bhoothaddam account.', og, NOINDEX]);
pages.push(['/admin', 'Admin — Bhoothaddam', 'Admin.', og, NOINDEX]);
pages.push(['/downloads', 'Course downloads — Bhoothaddam', 'Project files and templates for the course.', og, NOINDEX]);

const render = (title, desc, url, img, robots = 'index,follow') =>
  tpl.replaceAll('__TITLE__', esc(title)).replaceAll('__DESC__', esc(desc)).replaceAll('__URL__', url).replaceAll('__IMG__', img).replaceAll('__ROBOTS__', robots);

for (const [route, title, desc, img, robots] of pages) {
  const url = D + (route === '/' ? '/' : route + '/');
  const out = route === '/' ? path.join(dist, 'index.html') : path.join(dist, route, 'index.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, render(title, desc, url, img, robots));
}
fs.writeFileSync(path.join(dist, '404.html'), render(pages[0][1], pages[0][2], D + '/', og));
fs.writeFileSync(path.join(dist, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  pages.filter((p) => !p[4]).map(([r]) => `  <url><loc>${D}${r === '/' ? '/' : r + '/'}</loc></url>`).join('\n') + `\n</urlset>\n`);
console.log(`prerendered ${pages.length} routes + sitemap`);
