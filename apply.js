// Application wizard: details -> documents -> (family) -> review
const MULTI = ['family', 'prFam'];
const MAXMB = 5, MAXFILES = 10;
let A = null;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const steps = () => ['stInfo', 'stDocs', ...(MULTI.includes(A.cat) ? ['stFam'] : []), 'stRev'];
const members = () => [...(+A.d.spouse ? [{ rel: 'Spouse or partner', label: t('relS') }] : []),
  ...Array.from({ length: +A.d.kids || 0 }, (_, i) => ({ rel: 'Child', label: t('relC') + ' ' + (i + 1) }))];

function startApp(cat) {
  A = { cat, step: 0, done: '', d: { full_name: user.full_name, email: user.email, phone: user.phone || '', spouse: '0', kids: '0' }, f: {} };
  show('vApp');
}

const inp = (n, l, type = 'text') => `<label><span>${t(l)} *</span><input name="${n}" type="${type}" value="${esc(A.d[n])}"></label>`;
const sel = (n, l, o) => `<label><span>${t(l)} *</span><select name="${n}"><option value=""></option>${o.map(k => `<option value="${esc(T.en[k])}" ${A.d[n] === T.en[k] ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></label>`;
const files = (k, l, req) => `<div class="up"><b>${t(l)}${req ? ' *' : ''}</b><label class="filebtn">${t('choose')}<input type="file" data-k="${k}" accept="image/*,application/pdf" multiple hidden></label><ul>${(A.f[k] || []).map((f, i) => `<li>${esc(f.name)} <small>${(f.size / 1048576).toFixed(1)} MB</small><button type="button" class="x" data-k="${k}" data-i="${i}" aria-label="${t('rm')}">✕</button></li>`).join('')}</ul></div>`;

const VIEWS = {
  stInfo: () => `<h2>${t('infoT')}</h2><p class="muted">${t('infoSub')}</p><div class="grid2">${inp('full_name', 'name')}${inp('dob', 'f_dob', 'date')}${sel('sex', 'f_sex', ['sexM', 'sexF'])}${inp('nationality', 'f_nat')}${inp('country', 'f_cty')}${sel('marital', 'f_mar', ['marS', 'marM', 'marC', 'marD', 'marW'])}${inp('passport_no', 'f_pno')}${inp('passport_exp', 'f_pexp', 'date')}${inp('email', 'email', 'email')}${inp('phone', 'phone', 'tel')}</div>${inp('address', 'f_addr')}`,
  stDocs: () => `<h2>${t('docT')}</h2><p class="muted">${t('docSub')}</p>${files('id', 'docId', 1)}${files('extra', 'docMore')}`,
  stFam: () => `<h2>${t('famT')}</h2><p class="muted">${t('famSub')}</p><div class="grid2"><label><span>${t('spouse')}</span><select name="spouse">${[0, 1].map(v => `<option value="${v}" ${+A.d.spouse === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label><span>${t('kids')}</span><select name="kids">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(v => `<option value="${v}" ${+A.d.kids === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>` +
    members().map((m, j) => `<div class="member"><h3>${m.label}</h3><div class="grid2">${inp('m' + j + '_full_name', 'name')}${inp('m' + j + '_dob', 'f_dob', 'date')}${inp('m' + j + '_passport_no', 'f_pno')}</div>${files('m' + j, 'docId', 1)}${files('m' + j + 'x', 'docMore')}</div>`).join(''),
  stRev: () => `<h2>${t('rev')}</h2><table class="sum">${[['name', 'full_name'], ['f_dob', 'dob'], ['f_nat', 'nationality'], ['f_cty', 'country'], ['f_pno', 'passport_no'], ['f_pexp', 'passport_exp'], ['email', 'email'], ['phone', 'phone']].map(([l, k]) => `<tr><td>${t(l)}</td><td>${esc(A.d[k])}</td></tr>`).join('')}<tr><td>${t('docId')}</td><td>${(A.f.id || []).length + (A.f.extra || []).length}</td></tr>${members().map((m, j) => `<tr><td>${m.label}</td><td>${esc(A.d['m' + j + '_full_name'])}</td></tr>`).join('')}</table><label class="check"><input type="checkbox" name="agree" ${A.d.agree ? 'checked' : ''}><span>${t('agree')}</span></label>`
};

function renderApp() {
  if (!A) return show('vDash', false);
  const S = steps(), s = S[A.step];
  $('#appT').textContent = t(A.cat);
  $('#stepper').innerHTML = S.map((k, i) => `<li class="${i === A.step ? 'on' : i < A.step ? 'done' : ''}">${t(k)}</li>`).join('');
  $('#appNav').hidden = !!A.done;
  $('#appBody').innerHTML = A.done ? `<div class="done"><h2>${t('doneT')}</h2><p>${t('doneP')}</p><h2>${esc(A.done)}</h2><button class="primary" id="doneBtn">${t('toDash')}</button></div>` : VIEWS[s]();
  $('#appErr').textContent = '';
  $('#prevBtn').textContent = t('back');
  $('#nextBtn').textContent = t(s === 'stRev' ? 'submit' : 'next');
}

function addFiles(k, list) {
  let err = '';
  for (const f of list) {
    const ok = /^(image\/|application\/pdf)/.test(f.type) && f.size <= MAXMB * 1048576;
    if (!ok || (A.f[k] || []).length >= MAXFILES) { err = t('e_big'); continue; }
    (A.f[k] = A.f[k] || []).push(f);
  }
  return err;
}

function validate(s) {
  const d = A.d, today = new Date().toISOString().slice(0, 10);
  if (s === 'stInfo') {
    if (!['full_name', 'dob', 'sex', 'nationality', 'country', 'marital', 'passport_no', 'passport_exp', 'email', 'phone', 'address'].every(k => (d[k] || '').trim())) return 'e_fill';
    if (d.passport_exp <= today) return 'e_exp';
  }
  if (s === 'stDocs' && !(A.f.id || []).length) return 'e_files';
  if (s === 'stFam') for (let j = 0; j < members().length; j++) {
    if (!['full_name', 'dob', 'passport_no'].every(k => (d['m' + j + '_' + k] || '').trim())) return 'e_fill';
    if (!(A.f['m' + j] || []).length) return 'e_files';
  }
  if (s === 'stRev' && !d.agree) return 'e_agree';
  return '';
}

async function submitApp() {
  const d = A.d, fd = new FormData();
  fd.append('category', A.cat);
  fd.append('data', JSON.stringify({
    applicant: Object.fromEntries(['full_name', 'dob', 'sex', 'nationality', 'country', 'marital', 'passport_no', 'passport_exp', 'email', 'phone', 'address'].map(k => [k, d[k]])),
    members: members().map((m, j) => ({ rel: m.rel, full_name: d['m' + j + '_full_name'], dob: d['m' + j + '_dob'], passport_no: d['m' + j + '_passport_no'] }))
  }));
  Object.entries(A.f).forEach(([k, l]) => l.forEach(f => fd.append(k, f)));
  $('#nextBtn').disabled = true;
  try {
    const r = await fetch('/api/applications', { method: 'POST', body: fd }), j = await r.json();
    if (!r.ok) { $('#appErr').textContent = t(j.error) || t('e_net'); return; }
    A.done = j.ref; renderApp();
  } catch { $('#appErr').textContent = t('e_net'); } finally { $('#nextBtn').disabled = false; }
}

async function loadMyApps() {
  try {
    const r = await fetch('/api/applications'); if (!r.ok) return;
    const l = await r.json();
    $('#myApps').innerHTML = l.length ? l.map(a => `<li><b>${esc(a.ref)}</b><span>${t(a.category)}</span><span class="pill">${t('st_' + a.status)}</span><small>${new Date(a.created_at).toLocaleDateString()}</small></li>`).join('') : `<li><span class="muted">${t('none')}</span></li>`;
  } catch {}
}

$('#appBody').addEventListener('input', e => { const n = e.target.name; if (n) A.d[n] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; });
$('#appBody').addEventListener('change', e => {
  const el = e.target;
  if (el.type === 'file') { const m = addFiles(el.dataset.k, [...el.files]); el.value = ''; renderApp(); $('#appErr').textContent = m; }
  else if (el.name === 'spouse' || el.name === 'kids') { A.d[el.name] = el.value; renderApp(); }
});
$('#appBody').addEventListener('click', e => {
  const x = e.target.closest('.x');
  if (x) { A.f[x.dataset.k].splice(+x.dataset.i, 1); renderApp(); }
  if (e.target.id === 'doneBtn') { A = null; show('vDash'); }
});
$('#nextBtn').onclick = () => {
  const s = steps()[A.step], er = validate(s);
  if (er) { $('#appErr').textContent = t(er); return; }
  if (s === 'stRev') return submitApp();
  A.step++; renderApp(); window.scrollTo(0, 0);
};
$('#prevBtn').onclick = () => { if (A.step === 0) show('vDash'); else { A.step--; renderApp(); window.scrollTo(0, 0); } };
