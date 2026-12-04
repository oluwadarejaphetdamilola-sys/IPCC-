const $ = s => document.querySelector(s);
const PATHS = [['🎓','study'],['💼','work'],['👨‍👩‍👧','family'],['🧳','prAlone'],['🏡','prFam'],['🍁','cit']];
let lang = localStorage.getItem('lang') || '', user = null, mode = 'signup';
const t = k => (T[lang] && T[lang][k]) || T.en[k];

function show(id) { ['vLang','vAuth','vDash'].forEach(v => $('#' + v).hidden = v !== id); $('#logout').hidden = !user; }

function apply() {
  const l = lang || 'en';
  document.documentElement.lang = l;
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-t]').forEach(e => e.textContent = t(e.dataset.t));
  $('#langSel').value = l;
  $('#formTitle').textContent = t(mode === 'signup' ? 'create' : 'loginT');
  $('#submitBtn').textContent = t(mode === 'signup' ? 'signup' : 'login');
  $('#switchQ').textContent = t(mode === 'signup' ? 'have' : 'nohave');
  $('#switchA').textContent = t(mode === 'signup' ? 'login' : 'signup');
  document.querySelectorAll('.su').forEach(e => e.hidden = mode !== 'signup');
  $('#fPass').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
  $('#paths').innerHTML = PATHS.map(([i, k]) => `<button class="card"><span class="ic">${i}</span><h3>${t(k)}</h3><p>${t(k + 'D')}</p></button>`).join('');
  if (user) $('#uname').textContent = user.full_name;
}

function setLang(l) {
  lang = l; localStorage.setItem('lang', l); apply();
  if (user) fetch('/api/language', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: l }) });
}

$('#langSel').innerHTML = LANGS.map(([c, n]) => `<option value="${c}">${n}</option>`).join('');
$('#langGrid').innerHTML = LANGS.map(([c, n]) => `<button data-c="${c}">${n}</button>`).join('');
$('#langGrid').onclick = e => { const c = e.target.dataset.c; if (c) { setLang(c); show('vAuth'); } };
$('#langSel').onchange = e => setLang(e.target.value);
$('#switchA').onclick = e => { e.preventDefault(); mode = mode === 'signup' ? 'login' : 'signup'; $('#err').textContent = ''; apply(); };
$('#showPw').onchange = e => ['#fPass','#fPass2'].forEach(s => $(s).type = e.target.checked ? 'text' : 'password');
$('#logout').onclick = async () => { await fetch('/api/logout', { method: 'POST' }); user = null; mode = 'login'; apply(); show('vAuth'); };

$('#form').onsubmit = async e => {
  e.preventDefault();
  const v = { full_name: $('#fName').value, email: $('#fEmail').value, phone: $('#fPhone').value, password: $('#fPass').value, language: lang || 'en' };
  const err = k => $('#err').textContent = t(k);
  if (mode === 'signup' && v.password !== $('#fPass2').value) return err('e_match');
  try {
    const r = await fetch('/api/' + (mode === 'signup' ? 'register' : 'login'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
    const d = await r.json();
    if (!r.ok) return err(d.error);
    user = d; if (user.language) { lang = user.language; localStorage.setItem('lang', lang); }
    $('#err').textContent = ''; apply(); show('vDash');
  } catch { err('e_net'); }
};

(async () => {
  try { const r = await fetch('/api/me'); if (r.ok) user = await r.json(); } catch {}
  if (user && user.language) lang = user.language;
  mode = lang ? 'signup' : mode; apply();
  show(user ? 'vDash' : lang ? 'vAuth' : 'vLang');
})();
