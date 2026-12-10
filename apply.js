// Application wizard: details -> documents -> eligibility -> review -> (await) -> job -> CV -> (await) -> billing -> payment -> receipt
const MULTI = ['family', 'prFam'];
const MAXMB = 5, MAXFILES = 10, MAXTOTAL = 40;
const REQK = { work: 's4R', study: 's3R', family: 's1R', prFam: 's2R', prAlone: 'pAR', cit: 'cR' };
const FIELDS = ['full_name', 'dob', 'sex', 'nationality', 'country', 'marital', 'passport_no', 'passport_exp', 'email', 'phone', 'address'];
let A = null, tm = [];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const steps = () => ['stInfo', 'stDocs', 'stElig', 'stRev'];
const members = () => [...(+A.d.spouse ? Array.from({ length: +A.d.spouse }, (_, i) => ({ rel: 'Spouse or partner', label: t('relS') + (+A.d.spouse > 1 ? ' ' + (i + 1) : '') })) : []),
  ...Array.from({ length: +A.d.kids || 0 }, (_, i) => ({ rel: 'Child', label: t('relC') + ' ' + (i + 1) }))];
const fmt = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.max(0, s) % 60).padStart(2, '0');
function windowText(mins) {
  mins = +mins || 40;
  if (mins % 1440 === 0) { const d = mins / 1440; return t(d === 1 ? 'winDay' : 'winDays').replace('{n}', d); }
  if (mins % 60 === 0) { const h = mins / 60; return t(h === 1 ? 'winHour' : 'winHours').replace('{n}', h); }
  return t(mins === 1 ? 'winMinute' : 'winMinutes').replace('{n}', mins);
}
const money = (n, cur) => (cur && cur !== 'CAD' ? cur + ' ' : 'CAD $') + Math.round(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
const feeLabel = (k, b) => k === 'placement' ? t(b.placement_label || 'fee_jobhunt') : t('fee_' + k);
const stop = () => { tm.forEach(clearInterval); tm = []; };

// ---------- job search (typo-tolerant, synonym aware) ----------
const SYN = [['cook', 'chef', 'kitchen', 'culinary', 'baker', 'food', 'dishwasher', 'restaurant'], ['clean', 'cleaner', 'janitor', 'housekeeper', 'housekeeping', 'sanitation', 'laundry', 'helper'],
  ['nurse', 'nursing', 'caregiver', 'psw', 'patient', 'care', 'support'], ['doctor', 'physician', 'medical', 'clinic', 'dentist', 'dental', 'pharmacist'], ['teacher', 'teaching', 'educator', 'tutor', 'school', 'instructor', 'educ'],
  ['driver', 'transport', 'delivery', 'courier', 'logistics', 'railway', 'train', 'airport', 'truck', 'taxi', 'bus'], ['developer', 'programmer', 'software', 'coder', 'web', 'tech', 'computer', 'cyber'],
  ['accountant', 'accounting', 'bookkeeper', 'bookkeeping', 'finance', 'payroll', 'audit', 'analyst'], ['security', 'guard', 'patrol'], ['farm', 'agriculture', 'harvest', 'picker', 'greenhouse', 'orchard', 'crop', 'garden', 'landscaper'],
  ['builder', 'construction', 'labourer', 'laborer', 'site', 'contractor', 'road'], ['electrician', 'electrical', 'wiring'], ['plumber', 'plumbing', 'pipe', 'hvac'], ['welder', 'welding', 'fabrication'],
  ['cashier', 'retail', 'store', 'sales', 'shop', 'customer'], ['office', 'admin', 'administrative', 'clerk', 'receptionist', 'secretary', 'assistant', 'front'], ['bank', 'banker', 'teller', 'loan', 'credit'],
  ['hair', 'barber', 'stylist', 'salon', 'beauty', 'nail'], ['tailor', 'seamstress', 'sewing', 'fashion', 'garment', 'designer'], ['manager', 'supervisor', 'lead', 'director', 'operations'], ['engineer', 'engineering', 'architect', 'surveyor'],
  ['warehouse', 'forklift', 'packaging', 'factory', 'production', 'manufactur'], ['police', 'firefighter', 'fire', 'paramedic', 'emergency']];
const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'for', 'in', 'to', 'job', 'jobs', 'work', 'canada', 'with', 'at', 'me']);
const stem = w => { w = w.toLowerCase().replace(/[^a-z]/g, ''); return w.length > 4 ? w.replace(/(ing|ers|er|es|s)$/, '') : w; };
const toks = s => (String(s).toLowerCase().match(/[a-z]+/g) || []).map(stem).filter(w => w.length > 1 && !STOP.has(w));
const SG = SYN.map(g => g.map(stem));
let ALLJOBS = JOBS.slice();
function indexJob(j) { j._t = new Set(toks(j.title)); j._i = new Set(toks((j.industry || '') + ' ' + j.cat)); j._b = new Set(toks([j.desc, ...(j.resp || []), ...(j.req || []), j.employer].join(' '))); }
ALLJOBS.forEach(indexJob);
async function loadCustomJobs() {
  try { const r = await fetch('/api/jobs'); if (!r.ok) return; const extra = await r.json(); extra.forEach(indexJob); ALLJOBS = [...JOBS, ...extra]; if (A && steps()[A.step] === 'stJob') updateJobs(); } catch {}
}
const has = (set, q) => set.has(q) || (q.length > 3 && [...set].some(x => x.length > 3 && (x.startsWith(q) || q.startsWith(x))));

function searchJobs(q, cat) {
  const base = cat && cat !== 'all' ? ALLJOBS.filter(j => j.cat === cat) : ALLJOBS, qt = toks(q);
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
const similar = j => ALLJOBS.filter(o => o.id !== j.id || o.cat !== j.cat).map(o => ({ o, s: (o.cat === j.cat ? 5 : 0) + [...o._t].filter(w => j._t.has(w)).length * 4 + [...o._i].filter(w => j._i.has(w)).length * 1.5 + [...o._b].filter(w => j._t.has(w)).length * .5 }))
  .filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 4).map(x => x.o);

function jobCard(j, sel) {
  const open = A.openJob === j.id, li = a => (a || []).map(x => `<li>${esc(x)}</li>`).join('');
  return `<div class="job ${sel === j.id ? 'sel' : ''}" id="job${esc(j.id)}"><div class="jh"><b>${esc(j.title)}</b><span class="pill">${esc(j.cat)}</span></div><div class="muted">${esc(j.employer)} · ${esc(j.location)}</div><div class="pay">${t('payL')}: <b>${money(j.pay)}</b></div>` +
    (open ? `<div class="jd"><p>${esc(j.desc)}</p><p><b>${t('empT')}:</b> ${esc(j.type)}</p>${j.address ? `<p><b>${t('addr')}:</b> ${esc(j.address)}</p>` : ''}<h4>${t('resp')}</h4><ul>${li(j.resp)}</ul><h4>${t('reqs')}</h4><ul>${li(j.req)}</ul>${/^https?:/.test(j.web) ? `<p><a href="${esc(j.web)}" target="_blank" rel="noopener">${t('web')}</a></p>` : ''}<h4>${t('similar')}</h4><div class="sim">${similar(j).map(o => `<button type="button" data-act="view" data-id="${esc(o.id)}">${esc(o.title)}</button>`).join('')}</div></div>` : '') +
    `<div class="ja"><button type="button" class="ghost" data-act="view" data-id="${esc(j.id)}">${open ? t('jobHide') : t('jobView')}</button><button type="button" class="primary sm" data-act="sel" data-id="${esc(j.id)}">${sel === j.id ? '✓ ' + t('jobOn') : t('jobSel')}</button></div></div>`;
}
function updateJobs() {
  if (!$('#jobRes')) return;
  const q = A.d.jq || '', cat = A.jcat || 'all', n = A.jshown || 10, sel = A.d.job && A.d.job.id;
  const { list, related } = searchJobs(q, cat);
  $('#jobChips').innerHTML = ['all', ...new Set(ALLJOBS.map(j => j.cat))].map(c => `<button type="button" data-act="cat" data-c="${esc(c)}" class="${c === cat ? 'on' : ''}">${c === 'all' ? t('all') : esc(c)}</button>`).join('');
  $('#jobSel').innerHTML = A.d.job ? `<div class="selbar">✓ ${t('selJob')}: <b>${esc(A.d.job.title)}</b> · ${esc(A.d.job.employer)} · ${money(A.d.job.pay)}</div>` : '';
  $('#jobRes').innerHTML = (related && q.trim() ? `<p class="muted">${t('noRes')}</p>` : '') + list.slice(0, n).map(j => jobCard(j, sel)).join('') + (list.length > n ? `<button type="button" class="ghost more" data-act="more">${t('more')}</button>` : '');
  const sg = !A.sgOff && q.trim().length > 1 ? searchJobs(q, 'all').list.slice(0, 6) : [];
  $('#sugg').innerHTML = sg.map(j => `<li data-act="sugg" data-id="${esc(j.id)}">${esc(j.title)} <small>${esc(j.cat)}</small></li>`).join('');
}

// ---------- initial wizard (details -> documents -> eligibility -> review) ----------
const draftKey = cat => 'ipcc_draft_' + (user && user.id) + '_' + cat;
function saveDraft() { if (A && A.phase === 'new') try { sessionStorage.setItem(draftKey(A.cat), JSON.stringify({ step: A.step, d: A.d })); } catch {} }
function clearDraft(cat) { try { sessionStorage.removeItem(draftKey(cat)); } catch {} }
function startApp(cat, fresh) {
  stop();
  let draft = null;
  if (!fresh) try { draft = JSON.parse(sessionStorage.getItem(draftKey(cat))); } catch {}
  if (draft) A = { phase: 'new', cat, step: draft.step || 0, d: draft.d || {}, f: {}, resumed: true };
  else A = { phase: 'new', cat, step: 0, d: { full_name: user.full_name, email: user.email, phone: user.phone || '', spouse: '0', kids: '0' }, f: {} };
  show('vApp');
}
const inp = (n, l, type = 'text') => `<label><span>${t(l)} *</span><input name="${n}" type="${type}" value="${esc(A.d[n])}"></label>`;
const sel = (n, l, o) => `<label><span>${t(l)} *</span><select name="${n}"><option value=""></option>${o.map(k => `<option value="${esc(T.en[k])}" ${A.d[n] === T.en[k] ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></label>`;
const ctyField = (n, l) => `<label class="ctywrap"><span>${t(l)} *</span><input name="${n}" id="wCountry" autocomplete="off" placeholder="${esc(t('ctyPh'))}" value="${esc(A.d[n])}"><ul class="ctyDrop" id="wCtyDrop" hidden></ul></label>`;
const nums = (n, max) => `<select name="${n}">${Array.from({ length: max + 1 }, (_, v) => `<option value="${v}" ${+A.d[n] === v ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
function fileTile(k, f, i) {
  const img = /^image\//.test(f.type);
  const url = img ? URL.createObjectURL(f) : '';
  const body = img ? `<img src="${url}" alt="">` : `<span class="ftype">${esc((f.name.split('.').pop() || '').toUpperCase().slice(0, 4))}</span>`;
  return `<li class="tile">${body}<i class="ok">\u2713</i><button type="button" class="x" data-k="${k}" data-i="${i}" aria-label="${t('rm')}">\u2715</button><small>${esc(f.name)}</small></li>`;
}
function fileTiles(k) {
  const list = A.f[k] || [];
  if (!list.length) return '';
  const label = list.length === 1 ? t('gotOne') : t('gotMany').replace('{n}', list.length);
  return `<p class="gotit">\u2713 ${label}</p><ul class="tiles">${list.map((f, i) => fileTile(k, f, i)).join('')}</ul>`;
}
function files(k, l, req) {
  return `<div class="up"><b>${t(l)}${req ? ' *' : ''}</b><label class="filebtn">${t('choose')}<input type="file" data-k="${k}" accept="image/*,application/pdf" multiple hidden></label>${fileTiles(k)}</div>`;
}
const VIEWS = {
  stInfo: () => `<h2>${t('infoT')}</h2><p class="muted">${t('infoSub')}</p><div class="grid2">${inp('full_name', 'name')}${inp('dob', 'f_dob', 'date')}${sel('sex', 'f_sex', ['sexM', 'sexF'])}${ctyField('country', 'f_cty')}${inp('nationality', 'f_nat')}${sel('marital', 'f_mar', ['marS', 'marM', 'marC', 'marD', 'marW'])}${inp('passport_no', 'f_pno')}${inp('passport_exp', 'f_pexp', 'date')}${inp('email', 'email', 'email')}${inp('phone', 'phone', 'tel')}</div>${inp('address', 'f_addr')}`,
  stDocs: () => `<h2>${t('docT')}</h2><p class="muted">${t('docSub')}</p>${files('id', 'docId', 1)}${files('extra', 'docMore')}` + (MULTI.includes(A.cat) ? `<h3 class="sub">${t('famT')}</h3><p class="muted">${t('famSub')}</p><div class="grid2"><label><span>${t('spouse')}</span>${nums('spouse', 5)}</label><label><span>${t('kids')}</span>${nums('kids', 20)}</label></div>` + members().map((m, j) => `<div class="member"><h3>${m.label}</h3><div class="grid2">${inp('m' + j + '_full_name', 'name')}${inp('m' + j + '_dob', 'f_dob', 'date')}${inp('m' + j + '_passport_no', 'f_pno')}</div>${files('m' + j, 'docId', 1)}${files('m' + j + 'x', 'docMore')}</div>`).join('') : ''),
  stElig: () => `<h2>${t('eligT')}</h2><p class="muted">${t('eligSub')}</p>` + (t(REQK[A.cat]) || '').split('|').map((x, i) => `<label class="check el"><input type="checkbox" name="el${i}" ${A.d['el' + i] ? 'checked' : ''}><span>${esc(x)}</span></label>`).join(''),
  stRev: () => `<h2>${t('rev')}</h2><table class="sum">${[['name', 'full_name'], ['f_dob', 'dob'], ['f_nat', 'nationality'], ['f_cty', 'country'], ['f_pno', 'passport_no'], ['f_pexp', 'passport_exp'], ['email', 'email'], ['phone', 'phone']].map(([l, k]) => `<tr><td>${t(l)}</td><td>${esc(A.d[k])}</td></tr>`).join('')}<tr><td>${t('docId')}</td><td>${(A.f.id || []).length + (A.f.extra || []).length}</td></tr>${members().map((m, j) => `<tr><td>${m.label}</td><td>${esc(A.d['m' + j + '_full_name'])}</td></tr>`).join('')}</table><label class="check"><input type="checkbox" name="agree" ${A.d.agree ? 'checked' : ''}><span>${t('agree')}</span></label>`
};

// ---------- after-submit stages (server-driven) ----------
function countdown(el, dur, onZero) {
  const t0 = Date.now();
  let iv;
  const tick = () => { const r = Math.max(0, dur - Math.floor((Date.now() - t0) / 1000)); if (el()) el().textContent = fmt(r); if (r <= 0) { clearInterval(iv); onZero && onZero(); } };
  tick(); iv = setInterval(tick, 1000); tm.push(iv); return iv;
}
function statusBlock(s) {
  const ref = `<p class="muted">${t('refL')}</p><h3>${esc(s.ref)}</h3>`;
  if (s.status === 'rejected') return `<div class="stat no"><div class="big">✕</div><h2>${t('rejT')}</h2>${s.note ? `<p><b>${t('rejP')}:</b> ${esc(s.note)}</p>` : ''}${ref}<button class="primary" data-act="again" data-c="${esc(s.category)}">${t('newApp')}</button> <button class="ghost" id="doneBtn">${t('toDash')}</button></div>`;
  const reconnect = `<p id="reconnectNote" class="reconnect" hidden>${t('reconnecting')}</p>`;
  if (s.remaining <= 0) return `<div class="stat"><div class="big spin">⏳</div><h2>${t('awaitT')}</h2><p>${t('checking')}</p><div class="loadbar"><i></i></div>${reconnect}${ref}<button class="ghost" id="doneBtn">${t('toDash')}</button></div>`;
  return `<div class="stat"><div class="big spin">⏳</div><h2>${t('awaitT')}</h2><p>${t('awaitP')}</p><div class="cd" id="cd1">${fmt(s.remaining)}</div><small>${t('cdL')}</small>${reconnect}${ref}<button class="ghost" id="doneBtn">${t('toDash')}</button></div>`;
}
function introHTML(kind) {
  return `<div class="stat ok"><div class="big">\u2713</div><h2>${t(kind + 'T')}</h2><p>${t(kind + 'P')}</p><button class="primary" data-act="ack" data-k="${kind}">${t('proceed')}</button></div>`;
}
const SERVICE_FEE_TOTAL = { work: 120, study: 145, family: 180, prAlone: 200, prFam: 250, cit: 155 };
function termsBlockHTML() {
  return `<div class="terms"><label class="check"><input type="checkbox" name="jterms" ${A.d.jterms ? 'checked' : ''}><span>${t('jobTerms')}</span></label>${files('cv', A.category === 'work' ? 'cvDoc' : 'suppDoc', 1)}${files('cvx', A.category === 'work' ? 'cvMore' : 'suppMore')}<p class="err" id="jobErr"></p><button class="primary" id="jobNext">${t('jobContinue')}</button></div>`;
}
function serviceStageHTML() {
  const svc = t('svc_' + A.category + '_title'), desc = t('svc_' + A.category + '_desc');
  const bullets = (t('svc_' + A.category + '_list') || '').split('|').filter(Boolean);
  if (!A.d.job) A.d.job = { id: 'svc_' + A.category, title: svc, employer: 'IPCC', location: 'Canada', pay: SERVICE_FEE_TOTAL[A.category] || 0 };
  return `<h2>${t('svcT')}</h2><p class="muted">${t('svcSub')}</p>
    <div class="job sel"><div class="jh"><b>${esc(svc)}</b></div><p>${esc(desc)}</p><h4>${t('svcIncl')}</h4><ul>${bullets.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` + termsBlockHTML();
}
function jobStageHTML() {
  if (A.category !== 'work') return serviceStageHTML();
  return `<h2>${t('jobT')}</h2><p class="muted">${t('jobSub')}</p><div id="jobSel"></div><div class="srch"><input name="jq" type="search" placeholder="${esc(t('jobPh'))}" value="${esc(A.d.jq || '')}" autocomplete="off"><ul id="sugg" class="sugg"></ul></div><div id="jobChips" class="chips2"></div><div id="jobRes"></div>` +
    (A.d.job ? termsBlockHTML() : '');
}
function billingHTML(b) {
  if (b.payment_status === 'confirmed') return receiptHTML(b);
  if (b.payment_status === 'pending') return `<div class="stat"><div class="big spin">\u23f3</div><h2>${t('payPendT')}</h2><p>${t('payPendP')}</p><p id="reconnectNote" class="reconnect" hidden>${t('reconnecting')}</p><p class="muted">${t('refL')}</p><h3>${esc(A.appRef)}</h3><button class="ghost" id="doneBtn">${t('toDash')}</button></div>`;
  const rows = Object.keys(b.fees).map(k => `<tr><td>${feeLabel(k, b)}</td><td>${money(b.fees[k], 'CAD')}</td><td>${money(b.fees_local[k], b.currency)}</td></tr>`).join('');
  const table = `<table class="sum bill"><thead><tr><th>${t('item')}</th><th>CAD</th><th>${esc(b.currency)}</th></tr></thead><tbody>${rows}<tr class="tot"><td>${t('total')}</td><td>${money(b.total_cad, 'CAD')}</td><td>${money(b.total_local, b.currency)}</td></tr></tbody></table>`;
  if (!b.started) {
    return `<h2>${t('billT')}</h2><p class="billNote">${t('billSub')}</p>${table}<p class="readyNote">${t('readyNote').replace('{window}', windowText(b.window_minutes))}</p><p class="err" id="payErr"></p><button class="primary" id="startPayBtn">${t('readyBtn')}</button>`;
  }
  return `<h2>${t('billT')}</h2><p class="billNote">${t('billSub')}</p>` +
    (b.payment_status === 'rejected' ? `<p class="rejbox"><b>${t('payRejT')}</b>${b.payment_note ? ' ' + esc(b.payment_note) : ''}</p>` : '') +
    table +
    (b.account ? `<div class="acct"><h3>${t('payTo')}</h3><table class="sum"><tr><td>${t('bank')}</td><td>${esc(b.account.bank_name)}</td></tr><tr><td>${t('acctName')}</td><td>${esc(b.account.account_name)}</td></tr><tr><td>${t('acctNo')}</td><td>${esc(b.account.account_number)}</td></tr></table><p class="window"><b>${t('payWindow')}</b></p><div class="cd" id="cd2">${fmt(b.remaining)}</div><small>${t('payWindowL')}</small></div>` : `<p class="muted">${t('noAcct')}</p>`) +
    `<p id="reconnectNote" class="reconnect" hidden>${t('reconnecting')}</p><div class="up"><b>${t('proofT')} *</b><label class="filebtn">${t('choose')}<input type="file" data-k="proof" accept="image/*,application/pdf" multiple hidden></label>${fileTiles('proof')}</div><p class="err" id="payErr"></p><button class="primary" id="payBtn">${t('payBtn')}</button>`;
}
function receiptHTML(b) {
  const rows = Object.keys(b.fees).map(k => `<tr><td>${feeLabel(k, b)}</td><td>${money(b.fees_local[k], b.currency)}</td></tr>`).join('');
  return `<div class="receipt"><div class="rhead"><span class="mark"><svg><use href="#leaf"/></svg></span><div><b>IPCC</b><small>${t('app')}</small></div></div><h2>${t('receiptT')}</h2><p class="muted">${t('refL')}: <b>${esc(A.appRef)}</b> · ${new Date(b.paid_at || Date.now()).toLocaleString()}</p><table class="sum bill">${rows}<tr class="tot"><td>${t('total')}</td><td>${money(b.total_local, b.currency)}</td></tr></table><p class="paidtag">✓ ${t('paidTag')}</p><div class="nav"><button class="ghost" id="doneBtn">${t('toDash')}</button><button class="primary" onclick="window.print()">${t('printR')}</button></div></div>`;
}

function renderApp() {
  stop();
  if (!A) return show('vDash', false);
  if (A.phase === 'server') { $('#appT').textContent = t(A.category || A.cat); $('#stepper').innerHTML = ''; $('#appNav').hidden = true; $('#appErr').textContent = ''; renderStage(); return; }
  const S = steps(), s = S[A.step];
  $('#appT').textContent = t(A.cat);
  $('#stepper').innerHTML = S.map((k, i) => `<li class="${i === A.step ? 'on' : i < A.step ? 'done' : ''}">${t(k)}</li>`).join('');
  $('#appNav').hidden = false;
  $('#appBody').innerHTML = (A.resumed ? `<p class="resumeNote">\u2713 ${t('resumedNote')}</p>` : '') + VIEWS[s]();
  if (s === 'stInfo') wireInfoCountryPicker();
  $('#appErr').textContent = '';
  A.resumed = false;
  $('#prevBtn').textContent = t('back');
  $('#nextBtn').textContent = t(s === 'stRev' ? 'submit' : 'next');
  saveDraft();
}
function renderStage() {
  stop();
  if (!A.stage) { $('#appBody').innerHTML = `<p class="muted">${t('loading')}</p>`; tm.push(setTimeout(poll, 400)); return; }
  if (A.stage === 'job' && !A.jobAck) { $('#appBody').innerHTML = introHTML('jobAppr'); return; }
  if (A.stage === 'job') { $('#appBody').innerHTML = jobStageHTML(); updateJobs(); return; }
  if ((A.stage === 'billing' || A.stage === 'paid') && !A.billAck) { $('#appBody').innerHTML = introHTML('billAppr'); return; }
  if (A.stage === 'billing' || A.stage === 'paid') {
    $('#appBody').innerHTML = A.billing ? billingHTML(A.billing) : `<p class="muted">${t('loading')}</p>`;
    if (A.billing && !A.billing.proof_uploaded && A.billing.started) {
      if (A.billing.remaining > 0) countdown(() => $('#cd2'), A.billing.remaining, poll);
      else tm.push(setInterval(poll, 1000));
    }
    if (A.billing && A.billing.payment_status === 'pending') tm.push(setInterval(poll, 3000));
    return;
  }
  $('#appBody').innerHTML = statusBlock(A);
  if (A.status === 'pending' && A.remaining > 0) countdown(() => $('#cd1'), A.remaining, poll);
  else if (A.status === 'pending') tm.push(setInterval(poll, 1000));
}
async function poll() {
  if (!A || A.phase !== 'server') return;
  try {
    const r = await fetch('/api/applications/' + A.id); if (!r.ok) return;
    const s = await r.json();
    Object.assign(A, { stage: s.stage, status: s.status, note: s.note, remaining: s.remaining, category: s.category });
    A.appRef = s.ref; A.offline = false;
    if (s.stage === 'billing' || s.stage === 'paid') A.billing = await (await fetch('/api/applications/' + A.id + '/billing')).json().catch(() => A.billing);
    renderStage();
  } catch { A.offline = true; const n = $('#reconnectNote'); if (n) n.hidden = false; }
}
async function openApplication(id) { stop(); A = { phase: 'server', id, d: {}, f: {} }; show('vApp'); await poll(); }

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
  if (s === 'stInfo') { if (!FIELDS.every(k => (d[k] || '').trim())) return 'e_fill'; if (d.passport_exp <= today) return 'e_exp'; }
  if (s === 'stDocs') {
    if (!(A.f.id || []).length) return 'e_files';
    for (let j = 0; j < members().length; j++) {
      if (!['full_name', 'dob', 'passport_no'].every(k => (d['m' + j + '_' + k] || '').trim())) return 'e_fill';
      if (!(A.f['m' + j] || []).length) return 'e_files';
    }
  }
  if (s === 'stElig' && !(t(REQK[A.cat]) || '').split('|').every((_, i) => d['el' + i])) return 'e_elig';
  if (s === 'stRev' && !d.agree) return 'e_agree';
  return '';
}
async function submitApp() {
  const d = A.d, fd = new FormData();
  fd.append('category', A.cat);
  fd.append('data', JSON.stringify({ applicant: { ...Object.fromEntries(FIELDS.map(k => [k, d[k]])), country_code: d.country_code || '' }, members: members().map((m, j) => ({ rel: m.rel, full_name: d['m' + j + '_full_name'], dob: d['m' + j + '_dob'], passport_no: d['m' + j + '_passport_no'] })), elig: true }));
  Object.entries(A.f).forEach(([k, l]) => l.forEach(f => fd.append(k, f)));
  $('#nextBtn').disabled = true;
  try {
    const r = await fetch('/api/applications', { method: 'POST', body: fd }), j = await r.json();
    if (!r.ok) { $('#appErr').textContent = t(j.error) || t('e_net'); if (j.error === 'e_session') setTimeout(() => { user = null; mode = 'login'; apply(); show('vAuth'); }, 1800); return; }
    clearDraft(A.cat);
    A = { phase: 'server', id: j.id, appRef: j.ref, category: A.cat, stage: 'review1', status: 'pending', remaining: j.remaining, note: '', d: {}, f: {} };
    renderApp();
  } catch { $('#appErr').textContent = t('e_net'); } finally { $('#nextBtn').disabled = false; }
}
async function submitJob() {
  const j = JOBS.find(x => x.id === A.d.job.id) || ALLJOBS.find(x => x.id === A.d.job.id) || A.d.job;
  const fd = new FormData(); fd.append('job', JSON.stringify(j)); fd.append('accept', 'true');
  (A.f.cv || []).forEach(f => fd.append('cv', f)); (A.f.cvx || []).forEach(f => fd.append('cvx', f));
  $('#jobNext').disabled = true;
  try {
    const r = await fetch('/api/applications/' + A.id + '/job', { method: 'POST', body: fd }), b = await r.json();
    if (!r.ok) { $('#jobErr').textContent = t(b.error) || t('e_net'); return; }
    A.stage = 'review2'; A.status = 'pending'; A.remaining = b.remaining; A.f = {}; renderStage();
  } catch { $('#jobErr').textContent = t('e_net'); } finally { const b = $('#jobNext'); if (b) b.disabled = false; }
}
async function startPayment() {
  const btn = $('#startPayBtn'); if (btn) btn.disabled = true;
  try {
    const r = await fetch('/api/applications/' + A.id + '/billing/start', { method: 'POST' });
    if (!r.ok) { const j = await r.json().catch(() => ({})); $('#payErr').textContent = t(j.error) || t('e_net'); return; }
    A.billing = await r.json(); renderStage();
  } catch { $('#payErr').textContent = t('e_net'); } finally { if (btn) btn.disabled = false; }
}
async function submitPayment() {
  if (!(A.f.proof || []).length) { $('#payErr').textContent = t('e_files'); return; }
  const fd = new FormData(); A.f.proof.forEach(f => fd.append('proof', f));
  $('#payBtn').disabled = true;
  try {
    const r = await fetch('/api/applications/' + A.id + '/payment', { method: 'POST', body: fd }), j = await r.json();
    if (!r.ok) { $('#payErr').textContent = t(j.error) || t('e_net'); return; }
    stop(); await poll();
  } catch { $('#payErr').textContent = t('e_net'); } finally { const b = $('#payBtn'); if (b) b.disabled = false; }
}
async function loadMyApps() {
  try {
    const r = await fetch('/api/applications'); if (!r.ok) return;
    const l = await r.json();
    $('#myApps').innerHTML = l.length ? l.map(a => `<li data-id="${a.id}"><b>${esc(a.ref)}</b><span>${t(a.category)}</span><span class="pill ${esc(a.status || a.stage)}">${a.status === 'pending' ? fmt(a.remaining) + ' ' + t('cdShort') : t('stg_' + a.stage)}</span><small>${new Date(a.created_at).toLocaleDateString()}</small></li>`).join('') : `<li><span class="muted">${t('none')}</span></li>`;
  } catch {}
  loadCustomJobs();
}

$('#myApps').addEventListener('click', e => { const li = e.target.closest('li[data-id]'); if (li) openApplication(li.dataset.id); });
$('#appBody').addEventListener('input', e => {
  const n = e.target.name; if (!n || !A) return;
  if (A.phase === 'server') { if (n === 'jq') { A.d.jq = e.target.value; A.sgOff = false; A.jshown = 10; updateJobs(); } return; }
  A.d[n] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  saveDraft();
});
function wireInfoCountryPicker() {
  const input = document.getElementById('wCountry'), drop = document.getElementById('wCtyDrop');
  if (!input || !drop || input.dataset.wired) return;
  input.dataset.wired = '1';
  wireCountryPicker(input, drop, c => {
    A.d.country = input.value; A.d.country_code = c ? c.code : '';
    if (c) { A.d.nationality = c.name; const natEl = document.querySelector('[name=nationality]'); if (natEl) natEl.value = c.name; }
    saveDraft();
  });
}
$('#appBody').addEventListener('change', e => {
  const el = e.target; if (!A) return;
  if (el.type === 'file') { const m = addFiles(el.dataset.k, [...el.files]); el.value = ''; (A.phase === 'server' ? renderStage : renderApp)(); const errEl = $('#jobErr') || $('#payErr') || $('#appErr'); if (errEl) errEl.textContent = m; return; }
  if (A.phase === 'server') { if (el.name === 'jterms') A.d.jterms = el.checked; return; }
  if (el.name === 'spouse' || el.name === 'kids') { A.d[el.name] = el.value; renderApp(); }
  saveDraft();
});
$('#appBody').addEventListener('click', e => {
  if (!A) return;
  const x = e.target.closest('.x');
  if (x) { A.f[x.dataset.k].splice(+x.dataset.i, 1); (A.phase === 'server' ? renderStage : renderApp)(); return; }
  if (e.target.id === 'doneBtn') { stop(); A = null; show('vDash'); return; }
  if (e.target.id === 'jobNext') { if (!A.d.job) return; if (!A.d.jterms) { $('#jobErr').textContent = t('e_agree'); return; } if (!(A.f.cv || []).length) { $('#jobErr').textContent = t('e_files'); return; } return submitJob(); }
  if (e.target.id === 'payBtn') return submitPayment();
  if (e.target.id === 'startPayBtn') return startPayment();
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, id = b.dataset.id;
  if (a === 'ack') { if (b.dataset.k === 'jobAppr') A.jobAck = true; if (b.dataset.k === 'billAppr') A.billAck = true; renderStage(); return; }
  if (a === 'again') return startApp(b.dataset.c, true);
  if (a === 'view') { A.openJob = A.openJob === id ? null : id; updateJobs(); const c = document.getElementById('job' + id); if (c) c.scrollIntoView({ block: 'nearest' }); }
  if (a === 'sel') { const j = ALLJOBS.find(o => String(o.id) === id); if (!j) return; A.d.job = { id: j.id, title: j.title, employer: j.employer, location: j.location, pay: j.pay }; renderStage(); }
  if (a === 'more') { A.jshown = (A.jshown || 10) + 10; updateJobs(); }
  if (a === 'cat') { A.jcat = b.dataset.c; A.jshown = 10; updateJobs(); }
  if (a === 'sugg') { const j = ALLJOBS.find(o => String(o.id) === id); A.d.jq = j.title; const inp = document.querySelector('[name=jq]'); if (inp) inp.value = j.title; A.sgOff = true; A.openJob = id; updateJobs(); const c = document.getElementById('job' + id); if (c) c.scrollIntoView({ block: 'nearest' }); }
});
$('#nextBtn').onclick = () => {
  const s = steps()[A.step], er = validate(s);
  if (er) { $('#appErr').textContent = t(er); return; }
  if (s === 'stRev') return submitApp();
  A.step++; renderApp(); window.scrollTo(0, 0);
};
$('#prevBtn').onclick = () => { if (A.step === 0) show('vDash'); else { A.step--; renderApp(); window.scrollTo(0, 0); } };
