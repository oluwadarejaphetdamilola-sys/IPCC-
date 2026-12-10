const express = require('express');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const bcrypt = require('bcryptjs');
const path = require('path');
const { Pool } = require('pg');
const multer = require('multer');
const { COUNTRIES, FX_RATES } = require('./countries.js');
const CUR_BY_CODE = Object.fromEntries(COUNTRIES.map(c => [c.code, c.cur]));
const convert = (cad, cur) => cur === 'CAD' ? cad : Math.round(cad * (FX_RATES[cur] || 1) * 100) / 100;
// Each category has its own fee schedule and its own label for the third ("placement") line item.
const FEES_BY_CAT = {
  work:    { application: 20, service: 20, placement: 50, documentation: 30 },
  study:   { application: 25, service: 25, placement: 60, documentation: 35 },
  family:  { application: 30, service: 30, placement: 80, documentation: 40 },
  prAlone: { application: 35, service: 30, placement: 90, documentation: 45 },
  prFam:   { application: 40, service: 35, placement: 120, documentation: 55 },
  cit:     { application: 25, service: 25, placement: 70, documentation: 35 },
};
const PLACEMENT_LABEL = { work: 'fee_jobhunt', study: 'fee_enrol', family: 'fee_sponsor', prAlone: 'fee_pr', prFam: 'fee_pr', cit: 'fee_cit' };
const feesFor = cat => FEES_BY_CAT[cat] || FEES_BY_CAT.work;
const totalFor = cat => Object.values(feesFor(cat)).reduce((a, b) => a + b, 0);

// Category-appropriate "service" shown in place of a literal job for every non-work pathway.
const SERVICES_BY_CAT = {
  study:   { title: 'Study Permit Processing Service', desc: 'Full preparation and processing support for your Canadian study permit application, from document review to submission.', bullets: ['Review of your school acceptance letter and proof of funds', 'Study permit application preparation and submission', 'Guidance on biometrics and medical exam steps', 'Application tracking until a decision is issued'] },
  family:  { title: 'Family Sponsorship Processing Service', desc: 'End-to-end support for sponsoring your spouse, partner, parent or child to join you in Canada.', bullets: ['Eligibility review for you and each family member', 'Preparation of sponsorship and relationship evidence', 'Application submission and biometrics guidance', 'Case tracking until a decision is issued'] },
  prAlone: { title: 'Permanent Residence Processing Service (Individual)', desc: 'Complete support for your individual permanent residence application.', bullets: ['Language and education credential review', 'Expression of interest and application preparation', 'Submission and biometrics guidance', 'Case tracking until a decision is issued'] },
  prFam:   { title: 'Permanent Residence Processing Service (With Family)', desc: 'Complete support for a permanent residence application that includes your spouse and children.', bullets: ['Eligibility review for the whole family', 'Document preparation for every family member included', 'Application submission and biometrics guidance', 'Case tracking until a decision is issued'] },
  cit:     { title: 'Citizenship Application Processing Service', desc: 'Support through every step of applying for Canadian citizenship.', bullets: ['Residency calculation and eligibility review', 'Application preparation and document checklist', 'Guidance on the citizenship test and interview', 'Case tracking until a decision is issued'] },
};
const up = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 200 } });

const url = process.env.DATABASE_URL;
const pool = new Pool({ connectionString: url, ssl: url && !url.includes('localhost') ? { rejectUnauthorized: false } : false });
const ADMINS = (process.env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
let DB_ADMINS = new Set();
const refreshAdmins = () => pool.query('SELECT email FROM admins').then(r => { DB_ADMINS = new Set(r.rows.map(x => x.email)); }).catch(() => {});
const isAdm = e => { e = (e || '').toLowerCase(); return ADMINS.includes(e) || DB_ADMINS.has(e); };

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
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS country TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS currency TEXT`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS stage TEXT DEFAULT 'review1'`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS review2_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS terms_accepted BOOLEAN DEFAULT false`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS account_id INT`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS account_assigned_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS proof_uploaded BOOLEAN DEFAULT false`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS payment_status TEXT`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS payment_note TEXT`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS payment_started_at TIMESTAMPTZ`);
  await pool.query(`CREATE TABLE IF NOT EXISTS payment_accounts(
    id SERIAL PRIMARY KEY, country_code TEXT NOT NULL, currency TEXT NOT NULL, bank_name TEXT NOT NULL,
    account_name TEXT NOT NULL, account_number TEXT NOT NULL, active BOOLEAN DEFAULT true, created_at TIMESTAMPTZ DEFAULT now())`);
  await pool.query(`ALTER TABLE payment_accounts ADD COLUMN IF NOT EXISTS timer_minutes INT DEFAULT 40`);
  await pool.query(`CREATE TABLE IF NOT EXISTS custom_jobs(
    id SERIAL PRIMARY KEY, title TEXT NOT NULL, employer TEXT, location TEXT, address TEXT, type TEXT, pay INT DEFAULT 0,
    description TEXT, resp JSONB DEFAULT '[]', req JSONB DEFAULT '[]', cat TEXT, web TEXT, created_at TIMESTAMPTZ DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS admins(email TEXT PRIMARY KEY, created_at TIMESTAMPTZ DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS currency_overrides(currency TEXT PRIMARY KEY, rate NUMERIC NOT NULL, updated_at TIMESTAMPTZ DEFAULT now())`);
  await pool.query(`INSERT INTO currency_overrides(currency, rate) VALUES('DZD', 183.33) ON CONFLICT (currency) DO NOTHING`);
  await pool.query(`CREATE TABLE IF NOT EXISTS support_links(id SERIAL PRIMARY KEY, kind TEXT NOT NULL, label TEXT NOT NULL, url TEXT NOT NULL, active BOOLEAN DEFAULT true, created_at TIMESTAMPTZ DEFAULT now())`);
  await pool.query(`INSERT INTO support_links(kind,label,url) SELECT 'telegram','Telegram','https://t.me/Canadajobsapplication' WHERE NOT EXISTS (SELECT 1 FROM support_links WHERE kind='telegram')`);
  await pool.query(`INSERT INTO support_links(kind,label,url) SELECT 'channel','Telegram channel','https://t.me/immigratecanadachannel' WHERE NOT EXISTS (SELECT 1 FROM support_links WHERE kind='channel')`);
  await pool.query(`CREATE TABLE IF NOT EXISTS support_messages(id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id), sender TEXT NOT NULL, body TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now(), read_by_admin BOOLEAN DEFAULT false, read_by_user BOOLEAN DEFAULT true)`);
  await pool.query(`UPDATE applications SET status='pending' WHERE status='submitted'`);
  await pool.query(`CREATE TABLE IF NOT EXISTS documents(
    id SERIAL PRIMARY KEY, application_id INT REFERENCES applications(id) ON DELETE CASCADE, field TEXT NOT NULL,
    filename TEXT, mime TEXT, size INT, content BYTEA NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`);
  await refreshAdmins();
})().catch(e => console.error('DB setup failed:', e.message));

process.on('unhandledRejection', e => console.error('Unhandled rejection:', e));
process.on('uncaughtException', e => console.error('Uncaught exception:', e));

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
['style.css', 'app.js', 'i18n.js', 'apply.js', 'jobs.js', 'admin.js', 'countries.js'].forEach(f => app.get('/' + f, send(f)));
app.get(/^\/[\w-]+\.(jpg|jpeg|png|webp)$/, (req, res) => res.sendFile(path.join(__dirname, req.path.slice(1)), e => e && res.status(404).end()));

const okEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const okPhone = p => /^\+?[0-9\s\-()]{7,20}$/.test(p);
const okPass = p => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p);
const pub = u => ({ id: u.id, full_name: u.full_name, email: u.email, phone: u.phone, language: u.language, country: u.country, currency: u.currency, admin: isAdm(u.email) });
const wrap = fn => (req, res, next) => fn(req, res, next).catch(e => { console.error(e); res.status(500).json({ error: 'e_net' }); });
const ref = id => 'IPCC-' + String(id).padStart(6, '0');
const str = (v, n = 200) => typeof v === 'string' && v.trim() && v.length <= n;

// Test-site rule: a pending review clears itself after its countdown, unless the admin already decided (5 min for the first review, 2 min for the second)
const REVIEW_SECS = 120; // both reviews now wait up to 2 minutes before auto-approving
const autoApprove = () => Promise.all([
  pool.query(`UPDATE applications SET status='approved', stage='job', decided_at=now(), decided_by='auto'
    WHERE stage='review1' AND status='pending' AND created_at <= now() - interval '${REVIEW_SECS} seconds'`),
  pool.query(`UPDATE applications SET status='approved', stage='billing', decided_at=now(), decided_by='auto'
    WHERE stage='review2' AND status='pending' AND review2_at <= now() - interval '${REVIEW_SECS} seconds'`)
]);
const remExpr = `GREATEST(0, ${REVIEW_SECS} - EXTRACT(EPOCH FROM (now() - (CASE WHEN stage='review2' THEN review2_at ELSE created_at END))))::int AS remaining`;

async function billingCountry(appRow) {
  // The country entered on this application (chosen during the info step) takes priority;
  // the account's registration-time country is the fallback for older applications.
  const appCode = (appRow.data || {}).applicant && (appRow.data || {}).applicant.country_code;
  if (appCode) return appCode;
  const u = await pool.query('SELECT country FROM users WHERE id=$1', [appRow.user_id]);
  return u.rows[0] && u.rows[0].country;
}

async function acctWindow(accountId) {
  if (!accountId) return 40;
  const r = await pool.query('SELECT timer_minutes FROM payment_accounts WHERE id=$1', [accountId]);
  return (r.rows[0] && r.rows[0].timer_minutes) || 40;
}

async function assignAccount(appRow, force) {
  // Only (re)assign while payment hasn't been submitted; a pending proof under admin review keeps its account.
  if (appRow.proof_uploaded) return appRow;
  const windowMin = await acctWindow(appRow.account_id);
  const expired = !appRow.account_id || !appRow.account_assigned_at || (Date.now() - new Date(appRow.account_assigned_at).getTime()) > windowMin * 60000;
  if (!force && !expired) return appRow;
  if (!force && !appRow.account_id && !appRow.payment_started_at) return appRow; // wait for the applicant to say they're ready
  const country = await billingCountry(appRow);
  const acc = await pool.query(`SELECT * FROM payment_accounts WHERE active=true AND (country_code=$1 OR country_code='ALL') ORDER BY (country_code=$1) DESC, id DESC LIMIT 1`, [country]);
  const accountId = acc.rows[0] ? acc.rows[0].id : null;
  await pool.query('UPDATE applications SET account_id=$1, account_assigned_at=now() WHERE id=$2', [accountId, appRow.id]);
  appRow.account_id = accountId; appRow.account_assigned_at = new Date();
  return appRow;
}

// Live FX rates (base CAD) from a dedicated foreign-exchange API, cached for a few hours, with the
// fixed table as a fallback if the fetch fails or this environment has no outbound internet access.
let liveRates = null, liveRatesAt = 0;
async function getRates() {
  if (liveRates && Date.now() - liveRatesAt < 6 * 3600000) return liveRates;
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/CAD', { signal: AbortSignal.timeout(5000) });
    const j = await r.json();
    if (j && j.result === 'success' && j.rates) { liveRates = j.rates; liveRatesAt = Date.now(); return liveRates; }
  } catch (e) { console.error('FX fetch failed, using fixed rates:', e.message); }
  return liveRates || null;
}
async function billingInfo(appId) {
  const a = await pool.query('SELECT * FROM applications WHERE id=$1', [appId]);
  if (!a.rows[0] || (a.rows[0].stage !== 'billing' && a.rows[0].stage !== 'paid')) return null;
  let row = await assignAccount(a.rows[0]);
  const code = await billingCountry(row);
  const cur = (CUR_BY_CODE[code]) || 'CAD';
  const acc = row.account_id ? (await pool.query('SELECT * FROM payment_accounts WHERE id=$1', [row.account_id])).rows[0] : null;
  const windowMin = (acc && acc.timer_minutes) || await (async () => {
    if (row.payment_started_at) return 40;
    const prev = await pool.query(`SELECT timer_minutes FROM payment_accounts WHERE active=true AND (country_code=$1 OR country_code='ALL') ORDER BY (country_code=$1) DESC, id DESC LIMIT 1`, [code]);
    return (prev.rows[0] && prev.rows[0].timer_minutes) || 40;
  })();
  const remaining = !row.payment_started_at ? null : row.proof_uploaded ? 0 : Math.max(0, windowMin * 60 - Math.floor((Date.now() - new Date(row.account_assigned_at || Date.now()).getTime()) / 1000));
  const override = cur === 'CAD' ? null : (await pool.query('SELECT rate FROM currency_overrides WHERE currency=$1', [cur])).rows[0];
  const rates = await getRates();
  const rate = cur === 'CAD' ? 1 : override ? +override.rate : (rates && rates[cur]) || FX_RATES[cur] || 1;
  const conv = cad => cur === 'CAD' ? cad : Math.round(cad * rate); // whole units only — no decimals shown to applicants
  const fees = feesFor(row.category), total = totalFor(row.category);
  return {
    fees, total_cad: total, currency: cur, rate, rate_source: override ? 'override' : rates ? 'live' : 'fixed', placement_label: PLACEMENT_LABEL[row.category] || 'fee_jobhunt',
    total_local: conv(total),
    fees_local: Object.fromEntries(Object.entries(fees).map(([k, v]) => [k, conv(v)])),
    started: !!row.payment_started_at, window_minutes: windowMin,
    account: acc ? { bank_name: acc.bank_name, account_name: acc.account_name, account_number: acc.account_number, currency: acc.currency } : null,
    remaining, proof_uploaded: row.proof_uploaded, payment_status: row.payment_status, payment_note: row.payment_note, paid_at: row.paid_at
  };
}

app.post('/api/register', wrap(async (req, res) => {
  const { full_name = '', email = '', phone = '', password = '', language = 'en', country = '' } = req.body;
  if (!full_name.trim() || !email || !phone || !password) return res.status(400).json({ error: 'e_req' });
  if (!okEmail(email)) return res.status(400).json({ error: 'e_mail' });
  if (!okPhone(phone)) return res.status(400).json({ error: 'e_phone' });
  if (!okPass(password)) return res.status(400).json({ error: 'e_pass' });
  if (!CUR_BY_CODE[country]) return res.status(400).json({ error: 'e_country' });
  try {
    const r = await pool.query('INSERT INTO users(full_name,email,phone,password_hash,language,country,currency) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [full_name.trim(), email.trim().toLowerCase(), phone.trim(), bcrypt.hashSync(password, 10), language, country, CUR_BY_CODE[country]]);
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
    if (a.country_code && !CUR_BY_CODE[a.country_code]) a.country_code = undefined;
    if (data.elig !== true) return res.status(400).json({ error: 'e_elig' });
    const by = {}; (req.files || []).forEach(f => (by[f.fieldname] = by[f.fieldname] || []).push(f));
    if ((req.files || []).some(f => !okFile(f.mimetype))) return res.status(400).json({ error: 'e_big' });
    if (!by.id) return res.status(400).json({ error: 'e_files' });
    const members = MULTI.includes(cat) ? mem.slice(0, 25) : [];
    for (let j = 0; j < members.length; j++) {
      if (!str(members[j].full_name) || !str(members[j].dob) || !str(members[j].passport_no)) return res.status(400).json({ error: 'e_fill' });
      if (!by['m' + j]) return res.status(400).json({ error: 'e_files' });
    }
    const ok = new Set(['id', 'extra', ...members.flatMap((_, j) => ['m' + j, 'm' + j + 'x'])]);
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = await c.query('INSERT INTO applications(user_id,category,data) VALUES($1,$2,$3) RETURNING id', [req.session.uid, cat, { applicant: a, members }]);
      for (const f of req.files || []) if (ok.has(f.fieldname))
        await c.query('INSERT INTO documents(application_id,field,filename,mime,size,content) VALUES($1,$2,$3,$4,$5,$6)', [r.rows[0].id, f.fieldname, f.originalname.slice(0, 200), f.mimetype, f.size, f.buffer]);
      await c.query('COMMIT');
      res.json({ id: r.rows[0].id, ref: ref(r.rows[0].id), remaining: REVIEW_SECS });
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }));

app.get('/api/applications', need, wrap(async (req, res) => {
  await autoApprove();
  const r = await pool.query(`SELECT id,category,status,stage,note,created_at,${remExpr} FROM applications WHERE user_id=$1 ORDER BY id DESC`, [req.session.uid]);
  res.json(r.rows.map(x => ({ ...x, ref: ref(x.id) })));
}));

app.get('/api/applications/:id', need, wrap(async (req, res) => {
  await autoApprove();
  const r = await pool.query(`SELECT * FROM applications WHERE id=$1 AND user_id=$2`, [+req.params.id || 0, req.session.uid]);
  if (!r.rows[0]) return res.status(404).json({ error: 'e_net' });
  const a = r.rows[0], out = { id: a.id, ref: ref(a.id), category: a.category, status: a.status, stage: a.stage, note: a.note, created_at: a.created_at,
    job: (a.data || {}).job || null, remaining: Math.max(0, REVIEW_SECS - Math.floor((Date.now() - new Date(a.stage === 'review2' ? a.review2_at : a.created_at).getTime()) / 1000)) };
  if (a.stage === 'billing' || (a.stage === 'paid')) out.billing = await billingInfo(a.id);
  res.json(out);
}));

// job stage: pick a job, accept terms, upload CV / work documents
app.post('/api/applications/:id/job', need,
  (req, res, next) => up.any()(req, res, err => err ? res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'e_big' : 'e_net' }) : next()),
  wrap(async (req, res) => {
    const id = +req.params.id || 0;
    const r = await pool.query('SELECT * FROM applications WHERE id=$1 AND user_id=$2', [id, req.session.uid]);
    if (!r.rows[0] || r.rows[0].stage !== 'job') return res.status(400).json({ error: 'e_req' });
    let job; try { job = JSON.parse(req.body.job); } catch { return res.status(400).json({ error: 'e_job' }); }
    if (!job || !str(job.title)) return res.status(400).json({ error: 'e_job' });
    if (req.body.accept !== 'true') return res.status(400).json({ error: 'e_agree' });
    const files = req.files || [];
    if (!files.some(f => f.fieldname === 'cv')) return res.status(400).json({ error: 'e_files' });
    if (files.some(f => !okFile(f.mimetype))) return res.status(400).json({ error: 'e_big' });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(`UPDATE applications SET data = jsonb_set(data,'{job}',$1::jsonb), terms_accepted=true, stage='review2', status='pending', review2_at=now() WHERE id=$2`,
        [JSON.stringify({ id: job.id, title: String(job.title).slice(0, 120), employer: String(job.employer || '').slice(0, 120), location: String(job.location || '').slice(0, 120), pay: Number(job.pay) || 0 }), id]);
      for (const f of files) if (f.fieldname === 'cv' || f.fieldname === 'cvx')
        await c.query('INSERT INTO documents(application_id,field,filename,mime,size,content) VALUES($1,$2,$3,$4,$5,$6)', [id, f.fieldname, f.originalname.slice(0, 200), f.mimetype, f.size, f.buffer]);
      await c.query('COMMIT');
      res.json({ ok: true, remaining: REVIEW_SECS });
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }));

// billing: fee breakdown, assigned account and its 40-minute window
app.get('/api/applications/:id/billing', need, wrap(async (req, res) => {
  await autoApprove();
  const r = await pool.query('SELECT user_id FROM applications WHERE id=$1 AND user_id=$2', [+req.params.id || 0, req.session.uid]);
  if (!r.rows[0]) return res.status(404).json({ error: 'e_net' });
  const b = await billingInfo(+req.params.id); b ? res.json(b) : res.status(400).json({ error: 'e_req' });
}));

// Called only once the applicant confirms they're ready to pay; this is what starts the 40-minute window.
app.post('/api/applications/:id/billing/start', need, wrap(async (req, res) => {
  const id = +req.params.id || 0;
  const r = await pool.query('SELECT * FROM applications WHERE id=$1 AND user_id=$2', [id, req.session.uid]);
  if (!r.rows[0] || r.rows[0].stage !== 'billing') return res.status(400).json({ error: 'e_req' });
  if (!r.rows[0].payment_started_at) await pool.query('UPDATE applications SET payment_started_at=now() WHERE id=$1', [id]);
  const b = await billingInfo(id); res.json(b);
}));

app.post('/api/applications/:id/payment', need,
  (req, res, next) => up.any()(req, res, err => err ? res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'e_big' : 'e_net' }) : next()),
  wrap(async (req, res) => {
    const id = +req.params.id || 0;
    const r = await pool.query('SELECT * FROM applications WHERE id=$1 AND user_id=$2', [id, req.session.uid]);
    if (!r.rows[0] || r.rows[0].stage !== 'billing') return res.status(400).json({ error: 'e_req' });
    if (r.rows[0].payment_status === 'pending') return res.status(400).json({ error: 'e_req' });
    const files = req.files || [];
    if (!files.length) return res.status(400).json({ error: 'e_files' });
    if (files.some(f => !okFile(f.mimetype))) return res.status(400).json({ error: 'e_big' });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      for (const f of files) await c.query('INSERT INTO documents(application_id,field,filename,mime,size,content) VALUES($1,$2,$3,$4,$5,$6)', [id, 'proof', f.originalname.slice(0, 200), f.mimetype, f.size, f.buffer]);
      // Payment now waits for the admin to confirm it; the application stays on the billing stage until then.
      await c.query(`UPDATE applications SET proof_uploaded=true, payment_status='pending', payment_note=NULL WHERE id=$1`, [id]);
      await c.query('COMMIT');
      res.json({ ok: true });
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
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
  const d = req.body.decision, id = +req.params.id || 0;
  if (!['approved', 'rejected'].includes(d)) return res.status(400).json({ error: 'e_req' });
  const r = await pool.query('SELECT stage FROM applications WHERE id=$1', [id]);
  if (!r.rows[0]) return res.status(404).json({ error: 'e_net' });
  const nextStage = d === 'rejected' ? r.rows[0].stage : (r.rows[0].stage === 'review1' ? 'job' : r.rows[0].stage === 'review2' ? 'billing' : r.rows[0].stage);
  await pool.query(`UPDATE applications SET status=$1, stage=$2, note=$3, decided_at=now(), decided_by='admin' WHERE id=$4`,
    [d, nextStage, String(req.body.note || '').slice(0, 500), id]);
  res.json({ ok: true });
}));

app.post('/api/admin/applications/:id/payment-decision', adm, wrap(async (req, res) => {
  const id = +req.params.id || 0, d = req.body.decision;
  if (!['confirmed', 'rejected'].includes(d)) return res.status(400).json({ error: 'e_req' });
  if (d === 'confirmed') await pool.query(`UPDATE applications SET payment_status='confirmed', stage='paid', paid_at=now(), payment_note=$1 WHERE id=$2`, [String(req.body.note || '').slice(0, 500), id]);
  else await pool.query(`UPDATE applications SET payment_status='rejected', proof_uploaded=false, payment_note=$1 WHERE id=$2`, [String(req.body.note || '').slice(0, 500), id]);
  res.json({ ok: true });
}));

app.get('/api/admin/users', adm, wrap(async (req, res) => {
  const r = await pool.query(`SELECT u.id,u.full_name,u.email,u.phone,u.language,u.country,u.currency,u.created_at,
    (SELECT count(*) FROM applications a WHERE a.user_id=u.id)::int AS apps FROM users u ORDER BY u.id DESC`);
  res.json(r.rows);
}));

// ---------- admin: payment accounts ----------
app.get('/api/admin/payment-accounts', adm, wrap(async (req, res) => {
  const r = await pool.query('SELECT * FROM payment_accounts ORDER BY country_code, id DESC');
  res.json(r.rows);
}));
app.post('/api/admin/payment-accounts', adm, wrap(async (req, res) => {
  const { country_code, bank_name, account_name, account_number, timer_minutes } = req.body;
  if (!str(country_code, 10) || !str(bank_name) || !str(account_name) || !str(account_number)) return res.status(400).json({ error: 'e_fill' });
  const currency = country_code === 'ALL' ? 'CAD' : CUR_BY_CODE[country_code];
  if (!currency) return res.status(400).json({ error: 'e_country' });
  const mins = Math.max(1, +timer_minutes || 40);
  const r = await pool.query('INSERT INTO payment_accounts(country_code,currency,bank_name,account_name,account_number,timer_minutes) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
    [country_code, currency, bank_name.trim(), account_name.trim(), account_number.trim(), mins]);
  res.json(r.rows[0]);
}));
app.put('/api/admin/payment-accounts/:id', adm, wrap(async (req, res) => {
  const { bank_name, account_name, account_number, active, timer_minutes } = req.body;
  const mins = timer_minutes != null ? Math.max(1, +timer_minutes || 40) : null;
  const r = await pool.query(`UPDATE payment_accounts SET bank_name=COALESCE($1,bank_name), account_name=COALESCE($2,account_name),
    account_number=COALESCE($3,account_number), active=COALESCE($4,active), timer_minutes=COALESCE($5,timer_minutes) WHERE id=$6 RETURNING *`,
    [bank_name || null, account_name || null, account_number || null, typeof active === 'boolean' ? active : null, mins, +req.params.id || 0]);
  r.rows[0] ? res.json(r.rows[0]) : res.status(404).json({ error: 'e_net' });
}));
app.delete('/api/admin/payment-accounts/:id', adm, wrap(async (req, res) => {
  await pool.query('DELETE FROM payment_accounts WHERE id=$1', [+req.params.id || 0]); res.json({ ok: true });
}));
app.post('/api/admin/applications/:id/account', adm, wrap(async (req, res) => {
  const acc = await pool.query('SELECT id FROM payment_accounts WHERE id=$1', [+req.body.account_id || 0]);
  if (!acc.rows[0]) return res.status(400).json({ error: 'e_req' });
  await pool.query(`UPDATE applications SET account_id=$1, account_assigned_at=now(), payment_started_at=COALESCE(payment_started_at, now()) WHERE id=$2`, [acc.rows[0].id, +req.params.id || 0]);
  res.json({ ok: true });
}));

// ---------- admin: custom job listings ----------
app.get('/api/jobs', wrap(async (req, res) => {
  const r = await pool.query('SELECT * FROM custom_jobs ORDER BY id DESC');
  res.json(r.rows.map(j => ({ id: 'c' + j.id, title: j.title, employer: j.employer, location: j.location, address: j.address, type: j.type, pay: j.pay, desc: j.description, resp: j.resp, req: j.req, cat: j.cat, web: j.web })));
}));
app.get('/api/admin/jobs', adm, wrap(async (req, res) => { const r = await pool.query('SELECT * FROM custom_jobs ORDER BY id DESC'); res.json(r.rows); }));
app.post('/api/admin/jobs', adm, wrap(async (req, res) => {
  const j = req.body;
  if (!str(j.title) || !str(j.cat, 60)) return res.status(400).json({ error: 'e_fill' });
  const r = await pool.query(`INSERT INTO custom_jobs(title,employer,location,address,type,pay,description,resp,req,cat,web)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [j.title, j.employer || '', j.location || '', j.address || '', j.type || '', +j.pay || 0, j.desc || '', JSON.stringify(j.resp || []), JSON.stringify(j.req || []), j.cat, j.web || '']);
  res.json(r.rows[0]);
}));
app.put('/api/admin/jobs/:id', adm, wrap(async (req, res) => {
  const j = req.body;
  const r = await pool.query(`UPDATE custom_jobs SET title=$1,employer=$2,location=$3,address=$4,type=$5,pay=$6,description=$7,resp=$8,req=$9,cat=$10,web=$11 WHERE id=$12 RETURNING *`,
    [j.title, j.employer || '', j.location || '', j.address || '', j.type || '', +j.pay || 0, j.desc || '', JSON.stringify(j.resp || []), JSON.stringify(j.req || []), j.cat, j.web || '', +req.params.id || 0]);
  r.rows[0] ? res.json(r.rows[0]) : res.status(404).json({ error: 'e_net' });
}));
app.delete('/api/admin/jobs/:id', adm, wrap(async (req, res) => { await pool.query('DELETE FROM custom_jobs WHERE id=$1', [+req.params.id || 0]); res.json({ ok: true }); }));

// ---------- admin: manage administrators ----------
app.get('/api/admin/admins', adm, wrap(async (req, res) => {
  const r = await pool.query('SELECT email, created_at FROM admins ORDER BY created_at DESC');
  res.json([...ADMINS.map(e => ({ email: e, built_in: true })), ...r.rows]);
}));
app.post('/api/admin/admins', adm, wrap(async (req, res) => {
  const { email = '', password = '' } = req.body;
  if (!okEmail(email) || !okPass(password)) return res.status(400).json({ error: 'e_pass' });
  const em = email.trim().toLowerCase();
  const existing = await pool.query('SELECT id FROM users WHERE email=$1', [em]);
  if (existing.rows[0]) await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [bcrypt.hashSync(password, 10), existing.rows[0].id]);
  else await pool.query('INSERT INTO users(full_name,email,phone,password_hash) VALUES($1,$2,$3,$4)', ['Admin', em, '+10000000000', bcrypt.hashSync(password, 10)]);
  await pool.query('INSERT INTO admins(email) VALUES($1) ON CONFLICT (email) DO NOTHING', [em]);
  await refreshAdmins();
  res.json({ ok: true });
}));
app.delete('/api/admin/admins/:email', adm, wrap(async (req, res) => {
  await pool.query('DELETE FROM admins WHERE email=$1', [decodeURIComponent(req.params.email).toLowerCase()]);
  await refreshAdmins(); res.json({ ok: true });
}));

// ---------- currency rate overrides (admin) ----------
app.get('/api/admin/currency-overrides', adm, wrap(async (req, res) => {
  const r = await pool.query('SELECT * FROM currency_overrides ORDER BY currency');
  res.json(r.rows);
}));
app.post('/api/admin/currency-overrides', adm, wrap(async (req, res) => {
  const { currency, rate } = req.body;
  if (!str(currency, 6) || !(+rate > 0)) return res.status(400).json({ error: 'e_fill' });
  const r = await pool.query(`INSERT INTO currency_overrides(currency,rate,updated_at) VALUES($1,$2,now())
    ON CONFLICT (currency) DO UPDATE SET rate=$2, updated_at=now() RETURNING *`, [currency.toUpperCase().trim(), +rate]);
  res.json(r.rows[0]);
}));
app.delete('/api/admin/currency-overrides/:currency', adm, wrap(async (req, res) => {
  await pool.query('DELETE FROM currency_overrides WHERE currency=$1', [req.params.currency.toUpperCase()]);
  res.json({ ok: true });
}));
app.get('/api/fx-rate/:currency', need, wrap(async (req, res) => {
  const cur = req.params.currency.toUpperCase();
  if (cur === 'CAD') return res.json({ currency: cur, rate: 1 });
  const override = (await pool.query('SELECT rate FROM currency_overrides WHERE currency=$1', [cur])).rows[0];
  const rates = await getRates();
  res.json({ currency: cur, rate: override ? +override.rate : (rates && rates[cur]) || FX_RATES[cur] || 1 });
}));

// ---------- support links (public read, admin manage) ----------
app.get('/api/support-links', wrap(async (req, res) => {
  const r = await pool.query('SELECT id,kind,label,url FROM support_links WHERE active=true ORDER BY id');
  res.json(r.rows);
}));
app.get('/api/admin/support-links', adm, wrap(async (req, res) => {
  const r = await pool.query('SELECT * FROM support_links ORDER BY id'); res.json(r.rows);
}));
app.post('/api/admin/support-links', adm, wrap(async (req, res) => {
  const { kind = 'other', label, url } = req.body;
  if (!str(label) || !/^https?:\/\//.test(url || '')) return res.status(400).json({ error: 'e_fill' });
  const r = await pool.query('INSERT INTO support_links(kind,label,url) VALUES($1,$2,$3) RETURNING *', [kind, label.trim(), url.trim()]);
  res.json(r.rows[0]);
}));
app.put('/api/admin/support-links/:id', adm, wrap(async (req, res) => {
  const { label, url, active } = req.body;
  if (url && !/^https?:\/\//.test(url)) return res.status(400).json({ error: 'e_fill' });
  const r = await pool.query(`UPDATE support_links SET label=COALESCE($1,label), url=COALESCE($2,url), active=COALESCE($3,active) WHERE id=$4 RETURNING *`,
    [label || null, url || null, typeof active === 'boolean' ? active : null, +req.params.id || 0]);
  r.rows[0] ? res.json(r.rows[0]) : res.status(404).json({ error: 'e_net' });
}));
app.delete('/api/admin/support-links/:id', adm, wrap(async (req, res) => {
  await pool.query('DELETE FROM support_links WHERE id=$1', [+req.params.id || 0]); res.json({ ok: true });
}));

// ---------- support chat ----------
app.get('/api/support/messages', need, wrap(async (req, res) => {
  await pool.query('UPDATE support_messages SET read_by_user=true WHERE user_id=$1', [req.session.uid]);
  const r = await pool.query('SELECT id,sender,body,created_at FROM support_messages WHERE user_id=$1 ORDER BY id', [req.session.uid]);
  res.json(r.rows);
}));
app.post('/api/support/messages', need, wrap(async (req, res) => {
  const body = String(req.body.body || '').trim().slice(0, 2000);
  if (!body) return res.status(400).json({ error: 'e_fill' });
  await pool.query(`INSERT INTO support_messages(user_id,sender,body,read_by_admin,read_by_user) VALUES($1,'user',$2,false,true)`, [req.session.uid, body]);
  res.json({ ok: true });
}));
app.get('/api/admin/support', adm, wrap(async (req, res) => {
  const r = await pool.query(`SELECT u.id AS user_id, u.full_name, u.email,
    (SELECT body FROM support_messages m WHERE m.user_id=u.id ORDER BY m.id DESC LIMIT 1) AS last_body,
    (SELECT created_at FROM support_messages m WHERE m.user_id=u.id ORDER BY m.id DESC LIMIT 1) AS last_at,
    (SELECT count(*) FROM support_messages m WHERE m.user_id=u.id AND m.sender='user' AND m.read_by_admin=false)::int AS unread
    FROM users u WHERE EXISTS (SELECT 1 FROM support_messages m WHERE m.user_id=u.id) ORDER BY last_at DESC NULLS LAST`);
  res.json(r.rows);
}));
app.get('/api/admin/support/:userId', adm, wrap(async (req, res) => {
  const uid = +req.params.userId || 0;
  await pool.query(`UPDATE support_messages SET read_by_admin=true WHERE user_id=$1`, [uid]);
  const r = await pool.query('SELECT id,sender,body,created_at FROM support_messages WHERE user_id=$1 ORDER BY id', [uid]);
  res.json(r.rows);
}));
app.post('/api/admin/support/:userId', adm, wrap(async (req, res) => {
  const uid = +req.params.userId || 0, body = String(req.body.body || '').trim().slice(0, 2000);
  if (!body) return res.status(400).json({ error: 'e_fill' });
  await pool.query(`INSERT INTO support_messages(user_id,sender,body,read_by_admin,read_by_user) VALUES($1,'admin',$2,true,false)`, [uid, body]);
  res.json({ ok: true });
}));

app.listen(process.env.PORT || 3000, () => console.log('IPCC is running'));
