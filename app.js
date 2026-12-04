const $ = s => document.querySelector(s);
// Support contacts: paste your links here (leave '' to hide)
const CONTACT = { whatsapp: '', telegram: '' }; // e.g. 'https://wa.me/1XXXXXXXXXX', 'https://t.me/yourname'
// Landing sections: [text key, icon, photo file]. Upload a photo to GitHub and put its name here, e.g. 'family.jpg'
const FEATS = [['s1','👨‍👩‍👧',[]],['s2','🏡',[]],['s3','🎓',[]],['s4','💼',[]]];
// To add photos: upload them to GitHub, then list the file names, e.g. ['family1.jpg','family2.jpg','family3.jpg']
let timers = [];
const PATHS = [['🎓','study'],['💼','work'],['👨‍👩‍👧','family'],['🧳','prAlone'],['🏡','prFam'],['🍁','cit']];
let lang = localStorage.getItem('lang') || '', user = null, mode = 'signup', view = 'vLang';
const t = k => (T[lang] && T[lang][k]) || T.en[k];

function show(id, push = true) {
  if (push && id !== view) history.pushState({ v: id }, '');
  view = id;
  ['vLang','vAuth','vDash'].forEach(v => $('#' + v).hidden = v !== id);
  $('#logout').hidden = !user; $('#loginBtn').hidden = !!user || id === 'vAuth';
  window.scrollTo(0, 0);
}

function apply() {
  const l = lang || 'en';
  document.documentElement.lang = l;
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-t]').forEach(e => e.textContent = t(e.dataset.t));
  document.querySelectorAll('[data-d]').forEach(e => e.textContent = t(e.dataset.d));
  $('#langSel').value = l;
  document.querySelectorAll('#langGrid button').forEach(b => b.classList.toggle('on', b.dataset.c === l));
  $('#formTitle').textContent = t(mode === 'signup' ? 'create' : 'loginT');
  $('#submitBtn').textContent = t(mode === 'signup' ? 'signup' : 'login');
  $('#switchQ').textContent = t(mode === 'signup' ? 'have' : 'nohave');
  $('#switchA').textContent = t(mode === 'signup' ? 'login' : 'signup');
  document.querySelectorAll('.su').forEach(e => e.hidden = mode !== 'signup');
  $('#fPass').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
  $('#feats').innerHTML = FEATS.map(([k, i, imgs]) => `<article class="feat"><div class="pic">${imgs.length ? imgs.map((m, j) => `<div class="sl${j ? '' : ' on'}" style="background-image:url('${m}')"></div>`).join('') + (imgs.length > 1 ? `<div class="dots">${imgs.map((_, j) => `<i class="${j ? '' : 'on'}"></i>`).join('')}</div>` : '') : `<span>${i}</span>`}</div><div><h3>${t(k + 'T')}</h3><p>${t(k + 'P')}</p></div></article>`).join('');
  timers.forEach(clearInterval); timers = [];
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) document.querySelectorAll('.pic').forEach((p, x) => {
    const s = p.querySelectorAll('.sl'), d = p.querySelectorAll('.dots i'); if (s.length < 2) return;
    let n = 0; setTimeout(() => timers.push(setInterval(() => { s[n].classList.remove('on'); d[n].classList.remove('on'); n = (n + 1) % s.length; s[n].classList.add('on'); d[n].classList.add('on'); }, 4500)), x * 900);
  });
  $('#paths').innerHTML = PATHS.map(([i, k]) => `<button class="card"><span class="ic">${i}</span><h3>${t(k)}</h3><p>${t(k + 'D')}</p></button>`).join('');
  if (user) $('#uname').textContent = user.full_name;
}

function setLang(l) {
  lang = l; localStorage.setItem('lang', l); apply();
  if (user) fetch('/api/language', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: l }) });
}

function openDlg(k) {
  let b = '';
  if (k === 'faq') b = [1, 2, 3].map(i => `<h3>${t('q' + i)}</h3><p>${t('a' + i)}</p>`).join('');
  else if (k === 'legal') b = `<p>${t('legalP')}</p>`;
  else {
    b = `<p>${t('supportP')}</p>`;
    if (CONTACT.whatsapp) b += `<a class="primary btn" href="${CONTACT.whatsapp}" target="_blank" rel="noopener">WhatsApp</a>`;
    if (CONTACT.telegram) b += `<a class="primary btn" href="${CONTACT.telegram}" target="_blank" rel="noopener">Telegram</a>`;
    if (!CONTACT.whatsapp && !CONTACT.telegram) b += `<p>${t('soon')}</p>`;
  }
  $('#dlgT').textContent = t(k); $('#dlgB').innerHTML = b; $('#dlg').showModal();
}

$('#langSel').innerHTML = LANGS.map(([c, n]) => `<option value="${c}">${n}</option>`).join('');
$('#langGrid').innerHTML = LANGS.map(([c, n]) => `<button data-c="${c}">${n}</button>`).join('');
$('#langGrid').onclick = e => { const c = e.target.dataset.c; if (c) { setLang(c); $('#about').scrollIntoView({ behavior: 'smooth' }); } };
$('#langSel').onchange = e => setLang(e.target.value);
$('#startBtn').onclick = () => { mode = 'signup'; apply(); show('vAuth'); };
$('#loginBtn').onclick = () => { mode = 'login'; $('#err').textContent = ''; apply(); show('vAuth'); };
$('#backBtn').onclick = e => { e.preventDefault(); history.length > 1 ? history.back() : show('vLang', false); };
window.onpopstate = e => show(user ? 'vDash' : (e.state && e.state.v === 'vAuth' ? 'vAuth' : 'vLang'), false);
$('.brand').onclick = () => show(user ? 'vDash' : 'vLang');
$('#switchA').onclick = e => { e.preventDefault(); mode = mode === 'signup' ? 'login' : 'signup'; $('#err').textContent = ''; apply(); };
$('#showPw').onchange = e => ['#fPass','#fPass2'].forEach(s => $(s).type = e.target.checked ? 'text' : 'password');
$('#logout').onclick = async () => { await fetch('/api/logout', { method: 'POST' }); user = null; apply(); show('vLang'); };
document.querySelectorAll('[data-d]').forEach(b => b.onclick = () => openDlg(b.dataset.d));
$('#dlgX').onclick = () => $('#dlg').close();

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
  apply(); history.replaceState({ v: user ? 'vDash' : 'vLang' }, ''); show(user ? 'vDash' : 'vLang', false);
})();
