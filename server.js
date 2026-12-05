const express = require('express');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const bcrypt = require('bcryptjs');
const path = require('path');
const { Pool } = require('pg');
const multer = require('multer');
const up = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 200 } });

const url = process.env.DATABASE_URL;
const pool = new Pool({ connectionString: url, ssl: url && !url.includes('localhost') ? { rejectUnauthorized: false } : false });
const ADMINS = (process.env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const isAdm = e => ADMINS.includes((e || '').toLowerCase());

(async () => {
  await pool.query(`CREATE TABLE IF NOT EXISTS users(
    id SERIAL PRIMARY KEY, full_name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, phone TEXT NOT NULL,
    password_hash TEXT NOT NULL, language TEXT DEFAULT 'en', created_at TIMESTAMPTZ DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS applications(
    id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id), category TEXT NOT NULL,
    status TEXT DEFAULT 'pending', data JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS note TEXT`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS decided_by TEXT`);
  await pool.query(`UPDATE applications SET status='pending' WHERE status='submitted'`);
  await pool.query(`CREATE TABLE IF NOT EXISTS documents(
    id SERIAL PRIMARY KEY, application_id INT REFERENCES applications(id) ON DELETE CASCADE, field TEXT NOT NULL,
    filename TEXT, mime TEXT, size INT, content BYTEA NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`);
})().catch(e => console.error('DB setup failed:', e.message));

const app = express();
app.use(express.json());
app.use(session({
  store: new pgSession({ pool, createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || 'change-this-secret', resave: false, saveUninitialized: false,
  cookie: { maxAge: 7 * 864e5, sameSite: 'lax' }
}));

// Public files (everything lives in one folder)
const send = f => (req, res) => res.sendFile(path.join(__dirname, f));
app.get('/', send('index.html'));
app.get('/admin', send('index.html'));
['style.css', 'app.js', 'i18n.js', 'apply.js', 'jobs.js', 'admin.js'].forEach(f => app.get('/' + f, send(f)));
app.get(/^\/[\w-]+\.(jpg|jpeg|png|webp)$/, (req, res) => res.sendFile(path.join(__dirname, req.path.slice(1)), e => e && res.status(404).end()));

const okEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const okPhone = p => /^\+?[0-9\s\-()]{7,20}$/.test(p);
const okPass = p => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p);
const pub = u => ({ id: u.id, full_name: u.full_name, email: u.email, phone: u.phone, language: u.language, admin: isAdm(u.email) });
const wrap = fn => (req, res, next) => fn(req, res, next).catch(e => { console.error(e); res.status(500).json({ error: 'e_net' }); });
const ref = id => 'IPCC-' + String(id).padStart(6, '0');
const str = (v, n = 200) => typeof v === 'string' && v.trim() && v.length <= n;

// Test-site rule: anything still pending after 5 minutes is approved automatically (admin decisions always win)
const autoApprove = () => pool.query(`UPDATE applications SET status='approved', decided_at=created_at + interval '5 minutes', decided_by='auto'
  WHERE status='pending' AND created_at <= now() - interval '5 minutes'`);
const REM = `GREATEST(0, 300 - EXTRACT(EPOCH FROM (now() - created_at)))::int AS remaining`;

app.post('/api/register', wrap(async (req, res) => {
  const { full_name = '', email = '', phone = '', password = '', language = 'en' } = req.body;
  if (!full_name.trim() || !email || !phone || !password) return res.status(400).json({ error: 'e_req' });
  if (!okEmail(email)) return res.status(400).json({ error: 'e_mail' });
  if (!okPhone(phone)) return res.status(400).json({ error: 'e_phone' });
  if (!okPass(password)) return res.status(400).json({ error: 'e_pass' });
  try {
    const r = await pool.query('INSERT INTO users(full_name,email,phone,password_hash,language) VALUES($1,$2,$3,$4,$5) RETURNING *',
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

// ---------- applications ----------
const CATS = ['study', 'work', 'family', 'prAlone', 'prFam', 'cit'], MULTI = ['family', 'prFam'];
const need = (req, res, next) => req.session.uid ? next() : res.status(401).json({ error: 'e_session' });
const okFile = m => /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/.test(m);

app.post('/api/applications', need,
  (req, res, next) => up.any()(req, res, err => err ? res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'e_big' : 'e_net' }) : next()),
  wrap(async (req, res) => {
    let data; try { data = JSON.parse(req.body.data); } catch { return res.status(400).json({ error: 'e_req' }); }
    const cat = req.body.category, a = (data && data.applicant) || {}, mem = Array.isArray(data.members) ? data.members : [];
    const fields = ['full_name', 'dob', 'sex', 'nationality', 'country', 'marital', 'passport_no', 'passport_exp', 'email', 'phone', 'address'];
    if (!CATS.includes(cat) || !fields.every(k => str(a[k]))) return res.status(400).json({ error: 'e_fill' });
    if (data.elig !== true) return res.status(400).json({ error: 'e_elig' });
    if (cat === 'work' && !(data.job && str(data.job.title))) return res.status(400).json({ error: 'e_job' });
    const by = {}; (req.files || []).forEach(f => (by[f.fieldname] = by[f.fieldname] || []).push(f));
    if ((req.files || []).some(f => !okFile(f.mimetype))) return res.status(400).json({ error: 'e_big' });
    if (!by.id) return res.status(400).json({ error: 'e_files' });
    const members = MULTI.includes(cat) ? mem.slice(0, 25) : [];
    for (let j = 0; j < members.length; j++) {
      if (!str(members[j].full_name) || !str(members[j].dob) || !str(members[j].passport_no)) return res.status(400).json({ error: 'e_fill' });
      if (!by['m' + j]) return res.status(400).json({ error: 'e_files' });
    }
    const job = cat === 'work' ? { id: data.job.id, title: String(data.job.title).slice(0, 120), employer: String(data.job.employer || '').slice(0, 120), location: String(data.job.location || '').slice(0, 120), pay: Number(data.job.pay) || 0 } : null;
    const ok = new Set(['id', 'extra', ...members.flatMap((_, j) => ['m' + j, 'm' + j + 'x'])]);
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = await c.query('INSERT INTO applications(user_id,category,data) VALUES($1,$2,$3) RETURNING id', [req.session.uid, cat, { applicant: a, members, job }]);
      for (const f of req.files || []) if (ok.has(f.fieldname))
        await c.query('INSERT INTO documents(application_id,field,filename,mime,size,content) VALUES($1,$2,$3,$4,$5,$6)', [r.rows[0].id, f.fieldname, f.originalname.slice(0, 200), f.mimetype, f.size, f.buffer]);
      await c.query('COMMIT');
      res.json({ id: r.rows[0].id, ref: ref(r.rows[0].id), remaining: 300 });
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }));

app.get('/api/applications', need, wrap(async (req, res) => {
  await autoApprove();
  const r = await pool.query(`SELECT id,category,status,note,created_at,${REM} FROM applications WHERE user_id=$1 ORDER BY id DESC`, [req.session.uid]);
  res.json(r.rows.map(x => ({ ...x, ref: ref(x.id) })));
}));

app.get('/api/applications/:id', need, wrap(async (req, res) => {
  await autoApprove();
  const r = await pool.query(`SELECT id,category,status,note,created_at,${REM} FROM applications WHERE id=$1 AND user_id=$2`, [+req.params.id || 0, req.session.uid]);
  r.rows[0] ? res.json({ ...r.rows[0], ref: ref(r.rows[0].id) }) : res.status(404).json({ error: 'e_net' });
}));

// ---------- admin ----------
const adm = async (req, res, next) => {
  try {
    if (!req.session.uid) return res.status(401).json({ error: 'e_session' });
    const r = await pool.query('SELECT email FROM users WHERE id=$1', [req.session.uid]);
    if (!r.rows[0] || !isAdm(r.rows[0].email)) return res.status(403).json({ error: 'e_bad' });
    next();
  } catch (e) { console.error(e); res.status(500).json({ error: 'e_net' }); }
};

app.get('/api/admin/applications', adm, wrap(async (req, res) => {
  await autoApprove();
  const r = await pool.query(`SELECT a.id,a.category,a.status,a.created_at,a.data->'applicant'->>'full_name' AS name,u.email
    FROM applications a JOIN users u ON u.id=a.user_id ORDER BY a.id DESC`);
  res.json(r.rows.map(x => ({ ...x, ref: ref(x.id) })));
}));

app.get('/api/admin/applications/:id', adm, wrap(async (req, res) => {
  await autoApprove();
  const id = +req.params.id || 0;
  const a = await pool.query('SELECT * FROM applications WHERE id=$1', [id]);
  if (!a.rows[0]) return res.status(404).json({ error: 'e_net' });
  const u = await pool.query('SELECT id,full_name,email,phone,language,created_at FROM users WHERE id=$1', [a.rows[0].user_id]);
  const d = await pool.query('SELECT id,field,filename,mime,size FROM documents WHERE application_id=$1 ORDER BY id', [id]);
  res.json({ app: { ...a.rows[0], ref: ref(id) }, user: u.rows[0], docs: d.rows });
}));

app.get('/api/admin/documents/:id', adm, wrap(async (req, res) => {
  const r = await pool.query('SELECT filename,mime,content FROM documents WHERE id=$1', [+req.params.id || 0]);
  if (!r.rows[0]) return res.status(404).end();
  res.set({ 'Content-Type': r.rows[0].mime, 'Content-Disposition': `inline; filename="${encodeURIComponent(r.rows[0].filename || 'file')}"`, 'X-Content-Type-Options': 'nosniff' });
  res.send(r.rows[0].content);
}));

app.post('/api/admin/applications/:id/decision', adm, wrap(async (req, res) => {
  const d = req.body.decision;
  if (!['approved', 'rejected'].includes(d)) return res.status(400).json({ error: 'e_req' });
  await pool.query(`UPDATE applications SET status=$1, note=$2, decided_at=now(), decided_by='admin' WHERE id=$3`, [d, String(req.body.note || '').slice(0, 500), +req.params.id || 0]);
  res.json({ ok: true });
}));

app.get('/api/admin/users', adm, wrap(async (req, res) => {
  const r = await pool.query(`SELECT u.id,u.full_name,u.email,u.phone,u.language,u.created_at,
    (SELECT count(*) FROM applications a WHERE a.user_id=u.id)::int AS apps FROM users u ORDER BY u.id DESC`);
  res.json(r.rows);
}));

app.listen(process.env.PORT || 3000, () => console.log('IPCC is running'));
