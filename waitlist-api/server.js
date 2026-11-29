// Bhoothaddam waitlist API — collects course waitlist signups from the static
// site and holds them in a local JSON file until the sync job copies them into
// the Course Waitlist Google Sheet. No database, no Google login needed here;
// the sheet write happens from the sync job (which owns the Sheets credential).
const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const TOKEN = process.env.WAITLIST_TOKEN || '';
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'signups.json');
const PRODUCTS = ['course', 'one-on-one', 'bundle'];

app.use(express.json({ limit: '32kb' }));

// Public signup form: allow any origin (no cookies/auth involved).
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function load() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return [];
  }
}
function save(list) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(list, null, 2));
}

const cleanPhone = (v) => String(v || '').replace(/[\s-]/g, '');
const validPhone = (v) => /^\+?\d{10,15}$/.test(cleanPhone(v));

app.get('/health', (_req, res) => res.json({ ok: true }));

// Visitor signup from the site.
app.post('/waitlist', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const whatsapp = String(req.body?.whatsapp || '').trim();
  const product = String(req.body?.product || '').trim();
  if (name.length < 2) return res.status(400).json({ ok: false, error: 'invalid_name' });
  if (!validPhone(whatsapp)) return res.status(400).json({ ok: false, error: 'invalid_whatsapp' });
  if (!PRODUCTS.includes(product)) return res.status(400).json({ ok: false, error: 'invalid_product' });
  const item = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    ts: new Date().toISOString(),
    name,
    whatsapp: cleanPhone(whatsapp),
    product,
  };
  const list = load();
  list.push(item);
  save(list);
  res.json({ ok: true });
});

// Sync job only: list pending signups. Token-gated.
app.get('/pending', (req, res) => {
  if (!TOKEN || req.query.token !== TOKEN) return res.status(401).json({ ok: false, error: 'unauthorized' });
  res.json({ signups: load() });
});

// Sync job only: drop signups already copied into the Sheet.
app.post('/ack', (req, res) => {
  if (!TOKEN || req.body?.token !== TOKEN) return res.status(401).json({ ok: false, error: 'unauthorized' });
  const ids = new Set(Array.isArray(req.body?.ids) ? req.body.ids : []);
  const before = load();
  const after = before.filter((s) => !ids.has(s.id));
  save(after);
  res.json({ ok: true, removed: before.length - after.length });
});

app.listen(PORT, () => console.log('waitlist api listening on ' + PORT));
