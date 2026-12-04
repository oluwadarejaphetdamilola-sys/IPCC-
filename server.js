const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');
const { Pool } = require('pg');

const url = process.env.DATABASE_URL;
const pool = new Pool({ connectionString: url, ssl: url && !url.includes('localhost') ? { rejectUnauthorized: false } : false });

pool.query(`CREATE TABLE IF NOT EXISTS users(
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  language TEXT DEFAULT 'en',
  created_at TIMESTAMPTZ DEFAULT now()
)`).catch(e => console.error('DB setup failed:', e.message));

const app = express();
app.use(express.json());
app.use(session({ secret: process.env.SESSION_SECRET || 'change-this-secret', resave: false, saveUninitialized: false, cookie: { maxAge: 7 * 864e5 } }));

// Only these files are public (everything lives in one folder)
const send = f => (req, res) => res.sendFile(path.join(__dirname, f));
app.get('/', send('index.html'));
['style.css', 'app.js', 'i18n.js'].forEach(f => app.get('/' + f, send(f)));
app.get(/^\/[\w-]+\.(jpg|jpeg|png|webp)$/, (req, res) => res.sendFile(path.join(__dirname, req.path.slice(1))));
// Optional photos: upload family.jpg, pr.jpg, study.jpg, work.jpg to the repo
['family.jpg', 'pr.jpg', 'study.jpg', 'work.jpg'].forEach(f => app.get('/' + f, (req, res) => res.sendFile(path.join(__dirname, f), e => e && res.status(404).end())));

const okEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const okPhone = p => /^\+?[0-9\s\-()]{7,20}$/.test(p);
const okPass = p => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p);
const pub = u => ({ id: u.id, full_name: u.full_name, email: u.email, language: u.language });
const wrap = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: 'e_net' }); });

app.post('/api/register', wrap(async (req, res) => {
  const { full_name = '', email = '', phone = '', password = '', language = 'en' } = req.body;
  if (!full_name.trim() || !email || !phone || !password) return res.status(400).json({ error: 'e_req' });
  if (!okEmail(email)) return res.status(400).json({ error: 'e_mail' });
  if (!okPhone(phone)) return res.status(400).json({ error: 'e_phone' });
  if (!okPass(password)) return res.status(400).json({ error: 'e_pass' });
  try {
    const r = await pool.query(
      'INSERT INTO users(full_name,email,phone,password_hash,language) VALUES($1,$2,$3,$4,$5) RETURNING *',
      [full_name.trim(), email.trim().toLowerCase(), phone.trim(), bcrypt.hashSync(password, 10), language]);
    req.session.uid = r.rows[0].id;
    res.json(pub(r.rows[0]));
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'e_dup' });
    throw e;
  }
}));

app.post('/api/login', wrap(async (req, res) => {
  const { email = '', password = '' } = req.body;
  const r = await pool.query('SELECT * FROM users WHERE email=$1', [email.trim().toLowerCase()]);
  const u = r.rows[0];
  if (!u || !bcrypt.compareSync(password, u.password_hash)) return res.status(401).json({ error: 'e_bad' });
  req.session.uid = u.id;
  res.json(pub(u));
}));

app.get('/api/me', wrap(async (req, res) => {
  if (!req.session.uid) return res.status(401).json({});
  const r = await pool.query('SELECT * FROM users WHERE id=$1', [req.session.uid]);
  r.rows[0] ? res.json(pub(r.rows[0])) : res.status(401).json({});
}));

app.post('/api/language', wrap(async (req, res) => {
  if (req.session.uid) await pool.query('UPDATE users SET language=$1 WHERE id=$2', [req.body.language, req.session.uid]);
  res.json({ ok: true });
}));

app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.listen(process.env.PORT || 3000, () => console.log('IPCC is running'));
