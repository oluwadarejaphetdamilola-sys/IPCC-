// Application wizard: details -> documents -> (family) -> (job) -> eligibility -> review -> awaiting review
const MULTI = ['family', 'prFam'];
const MAXMB = 5, MAXFILES = 10, MAXTOTAL = 40;
const REQK = { work: 's4R', study: 's3R', family: 's1R', prFam: 's2R', prAlone: 'pAR', cit: 'cR' };
const FIELDS = ['full_name', 'dob', 'sex', 'nationality', 'country', 'marital', 'passport_no', 'passport_exp', 'email', 'phone', 'address'];
let A = null, tm = [];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const steps = () => ['stInfo', 'stDocs', ...(MULTI.includes(A.cat) ? ['stFam'] : []), ...(A.cat === 'work' ? ['stJob'] : []), 'stElig', 'stRev'];
const members = () => [...(+A.d.spouse ? Array.from({ length: +A.d.spouse }, (_, i) => ({ rel: 'Spouse or partner', label: t('relS') + (+A.d.spouse > 1 ? ' ' + (i + 1) : '') })) : []),
  ...Array.from({ length: +A.d.kids || 0 }, (_, i) => ({ rel: 'Child', label: t('relC') + ' ' + (i + 1) }))];
const money = n => 'CAD $' + Number(n || 0).toLocaleString('en-US');
const fmt = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
const stop = () => { tm.forEach(clearInterval); tm = []; };

// ---------- job search (typo-tolerant, synonym aware) ----------
const SYN = [['cook', 'chef', 'kitchen', 'culinary', 'baker', 'food', 'dishwasher', 'restaurant'], ['clean', 'cleaner', 'janitor', 'housekeeper', 'housekeeping', 'sanitation', 'laundry', 'helper'],
  ['nurse', 'nursing', 'caregiver', 'psw', 'patient', 'care', 'support'], ['doctor', 'physician', 'medical', 'clinic', 'dentist', 'dental', 'pharmacist'], ['teacher', 'teaching', 'educator', 'tutor', 'school', 'instructor', 'educ'],
  ['driver', 'transport', 'delivery', 'courier', 'logistics', 'railway', 'train', 'airport'], ['developer', 'programmer', 'software', 'coder', 'web', 'tech', 'computer', 'cyber'],
  ['accountant', 'accounting', 'bookkeeper', 'bookkeeping', 'finance', 'payroll', 'audit', 'analyst'], ['security', 'guard', 'patrol'], ['farm', 'agriculture', 'harvest', 'picker', 'greenhouse', 'orchard', 'crop', 'garden', 'landscaper'],
  ['builder', 'construction', 'labourer', 'laborer', 'site', 'contractor', 'road'], ['electrician', 'electrical', 'wiring'], ['plumber', 'plumbing', 'pipe', 'hvac'], ['welder', 'welding', 'fabrication'],
  ['cashier', 'retail', 'store', 'sales', 'shop', 'customer'], ['office', 'admin', 'administrative', 'clerk', 'receptionist', 'secretary', 'assistant', 'front'], ['bank', 'banker', 'teller', 'loan', 'credit'],
  ['hair', 'barber', 'stylist', 'salon', 'beauty', 'nail'], ['tailor', 'seamstress', 'sewing', 'fashion', 'garment', 'designer'], ['manager', 'supervisor', 'lead', 'director', 'operations'], ['engineer', 'engineering', 'architect', 'surveyor']];
const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'for', 'in', 'to', 'job', 'jobs', 'work', 'canada', 'with', 'at', 'me']);
const stem = w => { w = w.toLowerCase().replace(/[^a-z]/g, ''); return w.length > 4 ? w.replace(/(ing|ers|er|es|s)$/, '') : w; };
const toks = s => (String(s).toLowerCase().match(/[a-z]+/g) || []).map(stem).filter(w => w.length > 1 && !STOP.has(w));
const SG = SYN.map(g => g.map(stem));
JOBS.forEach(j => { j._t = new Set(toks(j.title)); j._i = new Set(toks(j.industry + ' ' + j.cat)); j._b = new Set(toks([j.desc, ...j.resp, ...j.req, j.employer].join(' '))); });
const has = (set, q) => set.has(q) || (q.length > 3 && [...set].some(x => x.length > 3 && (x.startsWith(q) || q.startsWith(x))));

function searchJobs(q, cat) {
  const base = cat && cat !== 'all' ? JOBS.filter(j => j.cat === cat) : JOBS, qt = toks(q);
  if (!qt.length) return { list: base.slice().sort((a, b) => a.title.localeCompare(b.title)), related: false };
  const rel = new Set(); qt.forEach(w => SG.forEach(g => g.includes(w) && g.forEach(x => !qt.includes(x) && rel.add(x))));
  const ql = q.toLowerCase().trim();
  const sc = base.map(j => {
    let s = 0, ex = 0;
    qt.forEach(w => { if (has(j._t, w)) { s += 6; ex++; } if (has(j._i, w)) { s += 3; ex++; } if (j._b.has(w)) { s += 1; ex++; } });
    rel.forEach(w => { if (has(j._t, w)) s += 3; if (has(j._i, w)) s += 1.5; if (j._b.has(w)) s += .4; });
    if (j.title.toLowerCase().includes(ql)) s += 10;
    return { j, s, ex };
  }).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
  if (!sc.length) return { list: base, related: true };
  return { list: sc.map(x => x.j), related: !sc.some(x => x.ex > 0) };
}
const similar = j => JOBS.filter(o => o.id !== j.id).map(o => ({ o, s: (o.cat === j.cat ? 5 : 0) + [...o._t].filter(w => j._t.has(w)).length * 4 + [...o._i].filter(w => j._i.has(w)).length * 1.5 + [...o._b].filter(w => j._t.has(w)).length * .5 }))
  .filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 4).map(x => x.o);

function jobCard(j, sel) {
  const open = A.openJob === j.id, li = a => a.map(x => `<li>${esc(x)}</li>`).join('');
  return `<div class="job ${sel === j.id ? 'sel' : ''}" id="job${j.id}"><div class="jh"><b>${esc(j.title)}</b><span class="pill">${esc(j.cat)}</span></div><div class="muted">${esc(j.employer)} · ${esc(j.location)}</div><div class="pay">${t('payL')}: <b>${money(j.pay)}</b></div>` +
    (open ? `<div class="jd"><p>${esc(j.desc)}</p><p><b>${t('empT')}:</b> ${esc(j.type)}</p>${j.address ? `<p><b>${t('addr')}:</b> ${esc(j.address)}</p>` : ''}<h4>${t('resp')}</h4><ul>${li(j.resp)}</ul><h4>${t('reqs')}</h4><ul>${li(j.req)}</ul>${/^https?:/.test(j.web) ? `<p><a href="${esc(j.web)}" target="_blank" rel="noopener">${t('web')}</a></p>` : ''}<h4>${t('similar')}</h4><div class="sim">${similar(j).map(o => `<button type="button" data-act="view" data-id="${o.id}">${esc(o.title)}</button>`).join('')}</div></div>` : '') +
    `<div class="ja"><button type="button" class="ghost" data-act="view" data-id="${j.id}">${open ? t('jobHide') : t('jobView')}</button><button type="button" class="primary sm" data-act="sel" data-id="${j.id}">${sel === j.id ? '✓ ' + t('jobOn') : t('jobSel')}</button></div></div>`;
}

function updateJobs() {
  if (!$('#jobRes')) return;
  const q = A.d.jq || '', cat = A.jcat || 'all', n = A.jshown || 10, sel = A.d.job && A.d.job.id;
  const { list, related } = searchJobs(q, cat);
  $('#jobChips').innerHTML = ['all', ...new Set(JOBS.map(j => j.cat))].map(c => `<button type="button" data-act="cat" data-c="${esc(c)}" class="${c === cat ? 'on' : ''}">${c === 'all' ? t('all') : esc(c)}</button>`).join('');
  $('#jobSel').innerHTML = A.d.job ? `<div class="selbar">✓ ${t('selJob')}: <b>${esc(A.d.job.title)}</b> · ${esc(A.d.job.employer)}</div>` : '';
  $('#jobRes').innerHTML = (related && q.trim() ? `<p class="muted">${t('noRes')}</p>` : '') + list.slice(0, n).map(j => jobCard(j, sel)).join('') + (list.length > n ? `<button type="button" class="ghost more" data-act="more">${t('more')}</button>` : '');
  const sg = !A.sgOff && q.trim().length > 1 ? searchJobs(q, 'all').list.slice(0, 6) : [];
  $('#sugg').innerHTML = sg.map(j => `<li data-act="sugg" data-id="${j.id}">${esc(j.title)} <small>${esc(j.cat)}</small></li>`).join('');
}

// ---------- wizard ----------
function startApp(cat) {
  stop();
  A = { cat, step: 0, d: { full_name: user.full_name, email: user.email, phone: user.phone || '', spouse: '0', kids: '0' }, f: {} };
  show('vApp');
}

const inp = (n, l, type = 'text') => `<label><span>${t(l)} *</span><input name="${n}" type="${type}" value="${esc(A.d[n])}"></label>`;
const sel = (n, l, o) => `<label><span>${t(l)} *</span><select name="${n}"><option value=""></option>${o.map(k => `<option value="${esc(T.en[k])}" ${A.d[n] === T.en[k] ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></label>`;
const nums = (n, max) => `<select name="${n}">${Array.from({ length: max + 1 }, (_, v) => `<option value="${v}" ${+A.d[n] === v ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
const files = (k, l, req) => `<div class="up"><b>${t(l)}${req ? ' *' : ''}</b><label class="filebtn">${t('choose')}<input type="file" data-k="${k}" accept="image/*,application/pdf" multiple hidden></label><ul>${(A.f[k] || []).map((f, i) => `<li>${esc(f.name)} <small>${(f.size / 1048576).toFixed(1)} MB</small><button type="button" class="x" data-k="${k}" data-i="${i}" aria-label="${t('rm')}">✕</button></li>`).join('')}</ul></div>`;

const VIEWS = {
  stInfo: () => `<h2>${t('infoT')}</h2><p class="muted">${t('infoSub')}</p><div class="grid2">${inp('full_name', 'name')}${inp('dob', 'f_dob', 'date')}${sel('sex', 'f_sex', ['sexM', 'sexF'])}${inp('nationality', 'f_nat')}${inp('country', 'f_cty')}${sel('marital', 'f_mar', ['marS', 'marM', 'marC', 'marD', 'marW'])}${inp('passport_no', 'f_pno')}${inp('passport_exp', 'f_pexp', 'date')}${inp('email', 'email', 'email')}${inp('phone', 'phone', 'tel')}</div>${inp('address', 'f_addr')}`,
  stDocs: () => `<h2>${t('docT')}</h2><p class="muted">${t('docSub')}</p>${files('id', 'docId', 1)}${files('extra', 'docMore')}`,
  stFam: () => `<h2>${t('famT')}</h2><p class="muted">${t('famSub')}</p><div class="grid2"><label><span>${t('spouse')}</span>${nums('spouse', 5)}</label><label><span>${t('kids')}</span>${nums('kids', 20)}</label></div>` +
    members().map((m, j) => `<div class="member"><h3>${m.label}</h3><div class="grid2">${inp('m' + j + '_full_name', 'name')}${inp('m' + j + '_dob', 'f_dob', 'date')}${inp('m' + j + '_passport_no', 'f_pno')}</div>${files('m' + j, 'docId', 1)}${files('m' + j + 'x', 'docMore')}</div>`).join(''),
  stJob: () => `<h2>${t('jobT')}</h2><p class="muted">${t('jobSub')}</p><div id="jobSel"></div><div class="srch"><input name="jq" type="search" placeholder="${esc(t('jobPh'))}" value="${esc(A.d.jq || '')}" autocomplete="off"><ul id="sugg" class="sugg"></ul></div><div id="jobChips" class="chips2"></div><div id="jobRes"></div>`,
  stElig: () => `<h2>${t('eligT')}</h2><p class="muted">${t('eligSub')}</p>` + (t(REQK[A.cat]) || '').split('|').map((x, i) => `<label class="check el"><input type="checkbox" name="el${i}" ${A.d['el' + i] ? 'checked' : ''}><span>${esc(x)}</span></label>`).join(''),
  stRev: () => `<h2>${t('rev')}</h2><table class="sum">${[['name', 'full_name'], ['f_dob', 'dob'], ['f_nat', 'nationality'], ['f_cty', 'country'], ['f_pno', 'passport_no'], ['f_pexp', 'passport_exp'], ['email', 'email'], ['phone', 'phone']].map(([l, k]) => `<tr><td>${t(l)}</td><td>${esc(A.d[k])}</td></tr>`).join('')}${A.cat === 'work' && A.d.job ? `<tr><td>${t('selJob')}</td><td>${esc(A.d.job.title)} · ${esc(A.d.job.employer)}</td></tr><tr><td>${t('payL')}</td><td>${money(A.d.job.pay)}</td></tr>` : ''}<tr><td>${t('docId')}</td><td>${(A.f.id || []).length + (A.f.extra || []).length}</td></tr>${members().map((m, j) => `<tr><td>${m.label}</td><td>${esc(A.d['m' + j + '_full_name'])}</td></tr>`).join('')}</table><label class="check"><input type="checkbox" name="agree" ${A.d.agree ? 'checked' : ''}><span>${t('agree')}</span></label>`
};

function statusHTML() {
  const s = A.st, rem = Math.max(0, (s.remaining || 0) - Math.floor((Date.now() - s.t0) / 1000));
  const ref = `<p class="muted">${t('refL')}</p><h3>${esc(s.ref)}</h3>`;
  if (s.status === 'approved') return `<div class="stat ok"><div class="big">✓</div><h2>${t('apprT')}</h2><p>${t('apprP')}</p>${ref}<button class="primary" id="doneBtn">${t('toDash')}</button></div>`;
  if (s.status === 'rejected') return `<div class="stat no"><div class="big">✕</div><h2>${t('rejT')}</h2>${s.note ? `<p><b>${t('rejP')}:</b> ${esc(s.note)}</p>` : ''}${ref}<button class="primary" data-act="again" data-c="${esc(s.category)}">${t('newApp')}</button> <button class="ghost" id="doneBtn">${t('toDash')}</button></div>`;
  return `<div class="stat"><div class="big spin">⏳</div><h2>${t('awaitT')}</h2><p>${t('awaitP')}</p><div class="cd" id="cd">${fmt(rem)}</div><small>${t('cdL')}</small>${ref}<button class="ghost" id="doneBtn">${t('toDash')}</button></div>`;
}

function renderApp() {
  if (!A) return show('vDash', false);
  if (A.st) {
    $('#appT').textContent = t(A.st.category); $('#stepper').innerHTML = ''; $('#appNav').hidden = true; $('#appErr').textContent = '';
    $('#appBody').innerHTML = statusHTML(); return;
  }
  const S = steps(), s = S[A.step];
  $('#appT').textContent = t(A.cat);
  $('#stepper').innerHTML = S.map((k, i) => `<li class="${i === A.step ? 'on' : i < A.step ? 'done' : ''}">${t(k)}</li>`).join('');
  $('#appNav').hidden = false;
  $('#appBody').innerHTML = VIEWS[s]();
  $('#appErr').textContent = '';
  $('#prevBtn').textContent = t('back');
  $('#nextBtn').textContent = t(s === 'stRev' ? 'submit' : 'next');
  if (s === 'stJob') updateJobs();
}

function track() {
  stop(); if (!A || !A.st || A.st.status !== 'pending') return;
  A.st.t0 = Date.now();
  tm.push(setInterval(() => {
    if (view !== 'vApp' || !A || !A.st) return stop();
    const r = Math.max(0, (A.st.remaining || 0) - Math.floor((Date.now() - A.st.t0) / 1000)), el = $('#cd');
    if (el) el.textContent = fmt(r);
    if (r === 0) refresh();
  }, 1000));
  tm.push(setInterval(() => { if (view === 'vApp' && A && A.st) refresh(); }, 5000));
}
async function refresh() {
  try {
    const r = await fetch('/api/applications/' + A.st.id); if (!r.ok) return;
    const s = await r.json();
    if (s.status !== 'pending') { A.st = { ...A.st, status: s.status, note: s.note }; stop(); renderApp(); }
  } catch {}
}
async function showStatus(id) {
  try {
    const r = await fetch('/api/applications/' + id); if (!r.ok) return;
    A = { st: { ...(await r.json()) } }; A.st.t0 = Date.now(); show('vApp'); track();
  } catch {}
}

function addFiles(k, list) {
  let err = '';
  const total = () => Object.values(A.f).flat().reduce((n, f) => n + f.size, 0);
  for (const f of list) {
    const ok = /^(image\/|application\/pdf)/.test(f.type) && f.size <= MAXMB * 1048576;
    if (!ok || (A.f[k] || []).length >= MAXFILES) { err = t('e_big'); continue; }
    if (total() + f.size > MAXTOTAL * 1048576) { err = t('e_total'); continue; }
    (A.f[k] = A.f[k] || []).push(f);
  }
  return err;
}

function validate(s) {
  const d = A.d, today = new Date().toISOString().slice(0, 10);
  if (s === 'stInfo') {
    if (!FIELDS.every(k => (d[k] || '').trim())) return 'e_fill';
    if (d.passport_exp <= today) return 'e_exp';
  }
  if (s === 'stDocs' && !(A.f.id || []).length) return 'e_files';
  if (s === 'stFam') for (let j = 0; j < members().length; j++) {
    if (!['full_name', 'dob', 'passport_no'].every(k => (d['m' + j + '_' + k] || '').trim())) return 'e_fill';
    if (!(A.f['m' + j] || []).length) return 'e_files';
  }
  if (s === 'stJob' && !d.job) return 'e_job';
  if (s === 'stElig' && !(t(REQK[A.cat]) || '').split('|').every((_, i) => d['el' + i])) return 'e_elig';
  if (s === 'stRev' && !d.agree) return 'e_agree';
  return '';
}

async function submitApp() {
  const d = A.d, fd = new FormData();
  fd.append('category', A.cat);
  fd.append('data', JSON.stringify({
    applicant: Object.fromEntries(FIELDS.map(k => [k, d[k]])),
    members: members().map((m, j) => ({ rel: m.rel, full_name: d['m' + j + '_full_name'], dob: d['m' + j + '_dob'], passport_no: d['m' + j + '_passport_no'] })),
    job: A.cat === 'work' ? d.job : null, elig: true
  }));
  Object.entries(A.f).forEach(([k, l]) => l.forEach(f => fd.append(k, f)));
  $('#nextBtn').disabled = true;
  try {
    const r = await fetch('/api/applications', { method: 'POST', body: fd }), j = await r.json();
    if (!r.ok) {
      $('#appErr').textContent = t(j.error) || t('e_net');
      if (j.error === 'e_session') setTimeout(() => { user = null; mode = 'login'; apply(); show('vAuth'); }, 1800);
      return;
    }
    A = { st: { id: j.id, ref: j.ref, category: A.cat, status: 'pending', remaining: j.remaining, note: '', t0: Date.now() } };
    renderApp(); track();
  } catch { $('#appErr').textContent = t('e_net'); } finally { $('#nextBtn').disabled = false; }
}

async function loadMyApps() {
  try {
    const r = await fetch('/api/applications'); if (!r.ok) return;
    const l = await r.json();
    $('#myApps').innerHTML = l.length ? l.map(a => `<li data-id="${a.id}"><b>${esc(a.ref)}</b><span>${t(a.category)}</span><span class="pill ${esc(a.status)}">${t('st_' + a.status)}</span><small>${new Date(a.created_at).toLocaleDateString()}</small></li>`).join('') : `<li><span class="muted">${t('none')}</span></li>`;
  } catch {}
}

$('#myApps').addEventListener('click', e => { const li = e.target.closest('li[data-id]'); if (li) showStatus(li.dataset.id); });
$('#appBody').addEventListener('input', e => {
  const n = e.target.name; if (!n || !A || A.st) return;
  A.d[n] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  if (n === 'jq') { A.sgOff = false; A.jshown = 10; updateJobs(); }
});
$('#appBody').addEventListener('change', e => {
  const el = e.target; if (!A || A.st) return;
  if (el.type === 'file') { const m = addFiles(el.dataset.k, [...el.files]); el.value = ''; renderApp(); $('#appErr').textContent = m; }
  else if (el.name === 'spouse' || el.name === 'kids') { A.d[el.name] = el.value; renderApp(); }
});
$('#appBody').addEventListener('click', e => {
  if (!A) return;
  const x = e.target.closest('.x');
  if (x) { A.f[x.dataset.k].splice(+x.dataset.i, 1); renderApp(); return; }
  if (e.target.id === 'doneBtn') { stop(); A = null; show('vDash'); return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, id = +b.dataset.id;
  if (a === 'again') return startApp(b.dataset.c);
  if (a === 'view') { A.openJob = A.openJob === id ? null : id; updateJobs(); const c = document.getElementById('job' + id); if (c) c.scrollIntoView({ block: 'nearest' }); }
  if (a === 'sel') { const j = JOBS.find(o => o.id === id); A.d.job = { id: j.id, title: j.title, employer: j.employer, location: j.location, pay: j.pay }; updateJobs(); }
  if (a === 'more') { A.jshown = (A.jshown || 10) + 10; updateJobs(); }
  if (a === 'cat') { A.jcat = b.dataset.c; A.jshown = 10; updateJobs(); }
  if (a === 'sugg') { const j = JOBS.find(o => o.id === id); A.d.jq = j.title; $('[name=jq]').value = j.title; A.sgOff = true; A.openJob = id; updateJobs(); const c = document.getElementById('job' + id); if (c) c.scrollIntoView({ block: 'nearest' }); }
});
$('#nextBtn').onclick = () => {
  const s = steps()[A.step], er = validate(s);
  if (er) { $('#appErr').textContent = t(er); return; }
  if (s === 'stRev') return submitApp();
  A.step++; renderApp(); window.scrollTo(0, 0);
};
$('#prevBtn').onclick = () => { if (A.step === 0) show('vDash'); else { A.step--; renderApp(); window.scrollTo(0, 0); } };
