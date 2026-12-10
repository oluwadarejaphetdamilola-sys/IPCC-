// Admin section: applications, users, payment accounts, job listings and administrators
(() => {
  const FL = { full_name: 'Full name', dob: 'Date of birth', sex: 'Sex', nationality: 'Nationality', country: 'Country of residence', marital: 'Marital status', passport_no: 'Passport / ID number', passport_exp: 'Passport expiry', email: 'Email', phone: 'Phone', address: 'Address' };
  const STG = { review1: 'Awaiting first review', job: 'Choosing job', review2: 'Awaiting second review', billing: 'Billing', paid: 'Paid' };
  let tab = 'apps', apps = [], users = [], accounts = [], cjobs = [], admins = [], curr = [], links = [], chatList = [], chatOpen = null, chatMsgs = [], chatTimer2 = null, F = { q: '', st: 'all', cat: 'all' }, det = null, msg = '', editAcc = null, editJob = null, editCurr = null, editLink = null;
  const api = async (u, o) => { try { const r = await fetch(u, o); let j = {}; try { j = await r.json(); } catch {} return { ok: r.ok, j }; } catch { return { ok: false, j: {} }; } };
  const pill = (s, label) => `<span class="pill ${esc(s)}">${esc(label || s)}</span>`;
  const when = d => new Date(d).toLocaleString();
  const cat = c => T.en[c] || c;
  const cname = code => (COUNTRIES.find(c => c.code === code) || {}).name || code;
  const fmtMoney = (n, cur) => (cur && cur !== 'CAD' ? cur + ' ' : 'CAD $') + Number(n || 0).toLocaleString('en-US');

  const btn = document.createElement('button');
  btn.id = 'adminBtn'; btn.className = 'ghost'; btn.textContent = 'Admin'; btn.hidden = true;
  $('.tools').insertBefore(btn, $('#logout'));
  btn.onclick = () => show('vAdmin');
  let goAdmin = location.pathname === '/admin';
  const _show = show;
  show = function (id, p, k) {
    if (goAdmin && id === 'vDash' && user && user.admin) { goAdmin = false; return show('vAdmin', p); }
    if (goAdmin && id === 'vLang' && !user) { mode = 'login'; apply(); return show('vAuth', false); }
    $('#vAdmin').hidden = id !== 'vAdmin';
    const r = _show(id, p, k);
    btn.hidden = !(user && user.admin);
    if (id === 'vAdmin') { det = null; editAcc = null; editJob = null; msg = ''; load(); }
    return r;
  };

  async function load() {
    const [a, u, ac, cj, ad, cu, li, ch] = await Promise.all([api('/api/admin/applications'), api('/api/admin/users'), api('/api/admin/payment-accounts'), api('/api/admin/jobs'), api('/api/admin/admins'), api('/api/admin/currency-overrides'), api('/api/admin/support-links'), api('/api/admin/support')]);
    if (!a.ok) { $('#admBody').innerHTML = '<p class="muted">Admin access is not enabled for this account.</p>'; return; }
    apps = a.j; users = u.ok ? u.j : []; accounts = ac.ok ? ac.j : []; cjobs = cj.ok ? cj.j : []; admins = ad.ok ? ad.j : [];
    curr = cu.ok ? cu.j : []; links = li.ok ? li.j : []; chatList = ch.ok ? ch.j : []; render();
  }

  // ---------- applications ----------
  const rowsHTML = () => {
    const q = F.q.toLowerCase();
    const st = a => a.status === 'rejected' ? 'rejected' : a.stage;
    const l = apps.filter(a => (F.st === 'all' || st(a) === F.st) && (F.cat === 'all' || a.category === F.cat) && (!q || [a.name, a.email, a.ref].some(x => (x || '').toLowerCase().includes(q))));
    return l.length ? l.map(a => `<li data-act="open" data-id="${a.id}"><b>${esc(a.ref)}</b><span>${esc(a.name)}</span><span class="muted">${esc(cat(a.category))}</span>${pill(st(a), a.status === 'rejected' ? 'Rejected' : STG[a.stage])}<small>${when(a.created_at)}</small></li>`).join('') : '<li><span class="muted">No applications found.</span></li>';
  };
  function listHTML() {
    const opts = ['all', 'review1', 'job', 'review2', 'billing', 'paid', 'rejected'];
    const n = s => apps.filter(a => (s === 'all') || (s === 'rejected' ? a.status === 'rejected' : a.stage === s && a.status !== 'rejected')).length;
    return `<div class="chips2">${opts.map(s => `<button data-act="st" data-s="${s}" class="${F.st === s ? 'on' : ''}">${s === 'all' ? 'All' : (STG[s] || 'Rejected')} (${n(s)})</button>`).join('')}</div>
    <div class="grid2"><label><span>Search</span><input id="admQ" type="search" value="${esc(F.q)}" placeholder="Name, email or reference"></label>
    <label><span>Category</span><select id="admCat"><option value="all">All categories</option>${['work', 'study', 'family', 'prAlone', 'prFam', 'cit'].map(c => `<option value="${c}" ${F.cat === c ? 'selected' : ''}>${cat(c)}</option>`).join('')}</select></label></div>
    <ul class="apps adml" id="admRows">${rowsHTML()}</ul>`;
  }
  const owner = f => {
    if (f === 'id') return 'Applicant: ID / passport';
    if (f === 'extra') return 'Applicant: other documents';
    if (f === 'cv') return 'CV / resume';
    if (f === 'cvx') return 'Other work documents';
    if (f === 'proof') return 'Proof of payment';
    const m = /^m(\d+)(x?)$/.exec(f);
    if (m) { const mm = ((det.app.data || {}).members || [])[+m[1]]; return `${mm ? esc(mm.rel) + ': ' + esc(mm.full_name) : 'Family member ' + (+m[1] + 1)}: ${m[2] ? 'other documents' : 'ID / passport'}`; }
    return esc(f);
  };
  function detailHTML() {
    const { app: a, user: u, docs } = det, d = a.data || {}, ap = d.applicant || {};
    const groups = {}; docs.forEach(x => (groups[x.field] = groups[x.field] || []).push(x));
    const order = Object.keys(groups).sort((x, y) => (x === 'id' ? -1 : y === 'id' ? 1 : x.localeCompare(y, undefined, { numeric: true })));
    const canDecide = a.status !== 'rejected' && (a.stage === 'review1' || a.stage === 'review2');
    return `<button class="ghost" data-act="back">\u2190 All applications</button>
    <div class="panel wide adet"><div class="jh"><h2>${esc(a.ref)} \u00b7 ${esc(cat(a.category))}</h2>${pill(a.status === 'rejected' ? 'rejected' : a.stage, a.status === 'rejected' ? 'Rejected' : STG[a.stage])}</div>
    <p class="muted">Submitted ${when(a.created_at)}${a.decided_by ? ` \u00b7 last decided by ${esc(a.decided_by)}` : ''}${a.note ? ` \u00b7 Note: ${esc(a.note)}` : ''}</p>
    <h3>Account</h3><table class="sum"><tr><td>Name</td><td>${esc(u.full_name)}</td></tr><tr><td>Email</td><td>${esc(u.email)}</td></tr><tr><td>Phone</td><td>${esc(u.phone)}</td></tr>${u.country ? `<tr><td>Country</td><td>${esc(cname(u.country))} (${esc(u.currency)})</td></tr>` : ''}</table>
    <h3>Applicant details</h3><table class="sum">${Object.keys(FL).map(k => `<tr><td>${FL[k]}</td><td>${esc(ap[k])}</td></tr>`).join('')}</table>
    ${d.job ? `<h3>Selected job</h3><table class="sum"><tr><td>Job</td><td>${esc(d.job.title)}</td></tr><tr><td>Employer</td><td>${esc(d.job.employer)}</td></tr><tr><td>Location</td><td>${esc(d.job.location)}</td></tr><tr><td>Monthly pay</td><td>${d.job.pay ? fmtMoney(d.job.pay, 'CAD') : ''}</td></tr></table>` : ''}
    ${(d.members || []).length ? `<h3>Family members (${d.members.length})</h3><table class="sum">${d.members.map((m, i) => `<tr><td>${esc(m.rel)} ${i + 1}</td><td>${esc(m.full_name)} \u00b7 born ${esc(m.dob)} \u00b7 ID ${esc(m.passport_no)}</td></tr>`).join('')}</table>` : ''}
    <h3>Documents (${docs.length})</h3>${order.map(f => `<div class="up"><b>${owner(f)}</b><div class="docs">${groups[f].map(x => `<a href="/api/admin/documents/${x.id}" target="_blank" rel="noopener" class="doc">${/^image\//.test(x.mime) ? `<img loading="lazy" src="/api/admin/documents/${x.id}" alt="">` : '<span class="pdf">PDF</span>'}<small>${esc(x.filename)}</small></a>`).join('')}</div></div>`).join('') || '<p class="muted">No documents.</p>'}
    ${a.stage === 'billing' || a.stage === 'paid' ? billingAdminHTML() : ''}
    ${canDecide ? `<h3>Decision</h3><label><span>Note to applicant (optional, shown if rejected)</span><textarea id="admNote" rows="2">${esc(a.note || '')}</textarea></label><p class="err" id="admErr">${esc(msg)}</p><div class="nav"><button class="primary no" data-act="decide" data-d="rejected">Reject</button><button class="primary ok" data-act="decide" data-d="approved">${a.stage === 'review1' ? 'Approve \u2014 let them choose a job' : 'Approve \u2014 send to billing'}</button></div>` : `<p class="err">${esc(msg)}</p>`}</div>`;
  }
  function billingAdminHTML() {
    const a = det.app, acc = accounts.find(x => x.id === a.account_id);
    const payStatusLabel = { pending: 'Awaiting admin confirmation', confirmed: 'Confirmed', rejected: 'Rejected, applicant must re-upload' }[a.payment_status] || 'Not submitted yet';
    return `<h3>Payment</h3><table class="sum"><tr><td>Assigned account</td><td>${acc ? esc(acc.bank_name) + ' \u00b7 ' + esc(acc.account_number) : '\u2014'}</td></tr><tr><td>Proof status</td><td>${esc(payStatusLabel)}</td></tr>${a.payment_note ? `<tr><td>Note</td><td>${esc(a.payment_note)}</td></tr>` : ''}</table>
    <label><span>Reassign payment account (resets the 40-minute window)</span><select id="admAcctSel"><option value="">\u2014</option>${accounts.filter(x => x.active).map(x => `<option value="${x.id}" ${x.id === a.account_id ? 'selected' : ''}>${esc(x.country_code)} \u00b7 ${esc(x.bank_name)} \u00b7 ${esc(x.account_number)}</option>`).join('')}</select></label>
    <button class="ghost" data-act="reassign">Assign / reset timer</button>` +
    (a.payment_status === 'pending' ? `<div class="paybox"><h3>Confirm this payment</h3><label><span>Note (optional, shown if you reject)</span><textarea id="admPayNote" rows="2"></textarea></label><div class="nav"><button class="primary no" data-act="paydecide" data-d="rejected">Reject payment</button><button class="primary ok" data-act="paydecide" data-d="confirmed">Confirm payment \u2014 issue receipt</button></div></div>` : '');
  }

  // ---------- users ----------
  const usersHTML = () => `<ul class="apps adml">${users.map(u => `<li><b>${esc(u.full_name)}</b><span>${esc(u.email)}</span><span class="muted">${esc(u.phone)}</span>${u.country ? `<span class="muted">${esc(cname(u.country))}</span>` : ''}<small>${u.apps} application(s) \u00b7 joined ${when(u.created_at)}</small></li>`).join('') || '<li class="muted">No users yet.</li>'}</ul>`;

  // ---------- payment accounts ----------
  const winLabel = m => !m ? '' : m % 1440 === 0 ? (m / 1440) + 'd' : m % 60 === 0 ? (m / 60) + 'h' : m + 'min';
  function acWindowOpts() {
    return [40, 60, 180, 1440, 4320].map(m => `<button type="button" class="ghost sm" data-act="acWinPreset" data-m="${m}">${winLabel(m)}</button>`).join('');
  }
  function acctsHTML() {
    const a = editAcc || {};
    const isNew = !a.id;
    return `<div class="panel wide adet"><h3>${a.id ? 'Edit account' : 'Add payment account'}</h3>
    <div class="grid2">
      <label class="ctywrap"><span>Country</span>${isNew ? `<input id="acCountry" autocomplete="off" placeholder="${esc(t('ctyPh'))}"><ul class="ctyDrop" id="acCtyDrop" hidden></ul>` : `<input value="${a.country_code === 'ALL' ? 'All countries (fallback)' : esc(cname(a.country_code))}" disabled>`}</label>
      <label><span>Bank name</span><input id="acBank" value="${esc(a.bank_name || '')}"></label>
    </div>
    <div class="grid2"><label><span>Account name</span><input id="acName" value="${esc(a.account_name || '')}"></label>
    <label><span>Account number</span><input id="acNum" value="${esc(a.account_number || '')}"></label></div>
    <label><span>Payment window (minutes applicants get to pay before a fresh account is issued)</span><input id="acWindow" type="number" min="1" value="${a.timer_minutes || 40}"></label>
    <div class="chips2">${acWindowOpts()}</div>
    <p class="err" id="acErr"></p><div class="nav"><button class="ghost" data-act="acCancel">Cancel</button><button class="primary" data-act="acSave" data-id="${a.id || ''}">${a.id ? 'Save changes' : 'Add account'}</button></div></div>
    <h3 class="sub">All accounts</h3><ul class="apps adml">${accounts.map(x => `<li><b>${x.country_code === 'ALL' ? 'All countries' : esc(x.country_code)}</b><span>${esc(x.bank_name)}</span><span class="muted">${esc(x.account_number)}</span><span class="muted">${winLabel(x.timer_minutes || 40)} window</span>${pill(x.active ? 'paid' : 'rejected', x.active ? 'Active' : 'Inactive')}<span class="rowbtns"><button class="ghost sm" data-act="acEdit" data-id="${x.id}">Edit</button><button class="ghost sm" data-act="acToggle" data-id="${x.id}" data-v="${!x.active}">${x.active ? 'Deactivate' : 'Activate'}</button><button class="ghost sm no2" data-act="acDel" data-id="${x.id}">Delete</button></span></li>`).join('') || '<li class="muted">No accounts yet.</li>'}</ul>`;
  }
  let acCountryPicked = null;
  function wireAcctsPicker() {
    const input = document.getElementById('acCountry'), drop = document.getElementById('acCtyDrop');
    if (!input || !drop) return;
    const list = () => [{ code: 'ALL', name: 'All countries (fallback)', cur: 'CAD' }, ...COUNTRIES];
    const render = q => {
      q = String(q || '').trim().toLowerCase();
      const m = !q ? list() : list().filter(c => c.name.toLowerCase().includes(q));
      drop.innerHTML = m.slice(0, 300).map(c => `<li data-code="${c.code}" data-name="${c.name.replace(/"/g, '&quot;')}">${c.name}</li>`).join('') || '<li class="none">No matches</li>';
      drop.hidden = false;
    };
    input.addEventListener('focus', () => render(input.value));
    input.addEventListener('input', () => { render(input.value); acCountryPicked = null; });
    input.addEventListener('blur', () => setTimeout(() => { drop.hidden = true; }, 150));
    drop.addEventListener('mousedown', e => e.preventDefault());
    drop.addEventListener('click', e => { const li = e.target.closest('li[data-code]'); if (!li) return; input.value = li.dataset.name; acCountryPicked = li.dataset.code; drop.hidden = true; });
  }

  // ---------- custom job listings ----------
  function jobsHTML() {
    const j = editJob || {};
    const cats = ['Healthcare', 'Technology', 'Public Safety', 'Finance & Business', 'Construction & Trades', 'Engineering & Design', 'Warehouse & Manufacturing', 'Transportation & Logistics', 'Hospitality & Food', 'Agriculture', 'Education & Social', 'Security', 'Cleaning & Facilities', 'Personal Services', 'Office & Admin', 'Retail & Customer Service', 'Other'];
    return `<div class="panel wide adet"><h3>${j.id ? 'Edit job listing' : 'Add job listing'}</h3>
    <div class="grid2"><label><span>Title</span><input id="jbTitle" value="${esc(j.title || '')}"></label><label><span>Category</span><select id="jbCat">${cats.map(c => `<option ${c === j.cat ? 'selected' : ''}>${c}</option>`).join('')}</select></label></div>
    <div class="grid2"><label><span>Employer</span><input id="jbEmp" value="${esc(j.employer || '')}"></label><label><span>Location</span><input id="jbLoc" value="${esc(j.location || '')}"></label></div>
    <div class="grid2"><label><span>Employment type</span><input id="jbType" value="${esc(j.type || '')}"></label><label><span>Monthly pay (CAD)</span><input id="jbPay" type="number" value="${j.pay || ''}"></label></div>
    <label><span>Employer address (optional)</span><input id="jbAddr" value="${esc(j.address || '')}"></label>
    <label><span>Job description</span><textarea id="jbDesc" rows="2">${esc(j.description || j.desc || '')}</textarea></label>
    <label><span>Key responsibilities (one per line)</span><textarea id="jbResp" rows="3">${esc((j.resp || []).join('\n'))}</textarea></label>
    <label><span>Common requirements (one per line)</span><textarea id="jbReq" rows="3">${esc((j.req || []).join('\n'))}</textarea></label>
    <label><span>Official website (optional)</span><input id="jbWeb" value="${esc(j.web || '')}"></label>
    <p class="err" id="jbErr"></p><div class="nav"><button class="ghost" data-act="jbCancel">Cancel</button><button class="primary" data-act="jbSave" data-id="${j.id || ''}">${j.id ? 'Save changes' : 'Add listing'}</button></div></div>
    <h3 class="sub">Your job listings</h3><ul class="apps adml">${cjobs.map(x => `<li><b>${esc(x.title)}</b><span class="muted">${esc(x.cat)}</span><span class="muted">${fmtMoney(x.pay, 'CAD')}</span><span class="rowbtns"><button class="ghost sm" data-act="jbEdit" data-id="${x.id}">Edit</button><button class="ghost sm no2" data-act="jbDel" data-id="${x.id}">Delete</button></span></li>`).join('') || '<li class="muted">None added yet \u2014 applicants still see the built-in 127 jobs.</li>'}</ul>`;
  }

  // ---------- administrators ----------
  function adminsHTML() {
    return `<div class="panel wide adet"><h3>Add an administrator</h3><p class="muted">They can log in at /admin with this email and password.</p>
    <div class="grid2"><label><span>Email</span><input id="adEmail" type="email"></label><label><span>Password</span><input id="adPass" type="password"></label></div>
    <p class="err" id="adErr"></p><button class="primary" data-act="adAdd">Add administrator</button></div>
    <h3 class="sub">Current administrators</h3><ul class="apps adml">${admins.map(a => `<li><b>${esc(a.email)}</b>${a.built_in ? pill('paid', 'Built in') : `<button class="ghost sm no2" data-act="adDel" data-email="${esc(a.email)}">Remove</button>`}</li>`).join('')}</ul>`;
  }

  // ---------- currency rate overrides ----------
  function currencyHTML() {
    const c = editCurr || {};
    const uniqCur = [...new Set(COUNTRIES.map(x => x.cur))].sort();
    return `<div class="panel wide adet"><h3>${c.currency ? 'Edit rate' : 'Add currency override'}</h3>
    <div class="grid2"><label><span>Currency code</span><input id="cuCode" list="cuList" value="${esc(c.currency || '')}" ${c.currency ? 'disabled' : ''}><datalist id="cuList">${uniqCur.map(x => `<option value="${x}">`).join('')}</datalist></label>
    <label><span>Rate (units per 1 CAD)</span><input id="cuRate" type="number" step="0.01" value="${c.rate || ''}"></label></div>
    <p class="muted">Leave an entry here to override the live rate for that currency (e.g. where the real-world P2P/market rate differs a lot from the official bank rate). Applicants always see whole numbers.</p>
    <p class="err" id="cuErr"></p><div class="nav"><button class="ghost" data-act="cuCancel">Cancel</button><button class="primary" data-act="cuSave">${c.currency ? 'Save' : 'Add override'}</button></div></div>
    <h3 class="sub">Active overrides</h3><ul class="apps adml">${curr.map(x => `<li><b>${esc(x.currency)}</b><span>1 CAD = ${esc(x.rate)}</span><span class="muted">updated ${when(x.updated_at)}</span><span class="rowbtns"><button class="ghost sm" data-act="cuEdit" data-c="${esc(x.currency)}">Edit</button><button class="ghost sm no2" data-act="cuDel" data-c="${esc(x.currency)}">Delete</button></span></li>`).join('') || '<li class="muted">No overrides yet — all currencies use live or fixed rates.</li>'}</ul>`;
  }
  // ---------- support links ----------
  function linksHTML() {
    const l = editLink || {};
    return `<div class="panel wide adet"><h3>${l.id ? 'Edit link' : 'Add support link'}</h3>
    <div class="grid2"><label><span>Type</span><select id="lkKind"><option value="telegram" ${l.kind === 'telegram' ? 'selected' : ''}>Telegram contact</option><option value="whatsapp" ${l.kind === 'whatsapp' ? 'selected' : ''}>WhatsApp</option><option value="channel" ${l.kind === 'channel' ? 'selected' : ''}>Telegram channel</option><option value="other" ${l.kind === 'other' ? 'selected' : ''}>Other</option></select></label>
    <label><span>Label</span><input id="lkLabel" value="${esc(l.label || '')}"></label></div>
    <label><span>Link URL</span><input id="lkUrl" value="${esc(l.url || '')}" placeholder="https://"></label>
    <p class="err" id="lkErr"></p><div class="nav"><button class="ghost" data-act="lkCancel">Cancel</button><button class="primary" data-act="lkSave" data-id="${l.id || ''}">${l.id ? 'Save changes' : 'Add link'}</button></div></div>
    <h3 class="sub">All links</h3><ul class="apps adml">${links.map(x => `<li><b>${esc(x.label)}</b><span class="muted">${esc(x.url)}</span>${pill(x.active ? 'paid' : 'rejected', x.active ? 'Shown' : 'Hidden')}<span class="rowbtns"><button class="ghost sm" data-act="lkEdit" data-id="${x.id}">Edit</button><button class="ghost sm" data-act="lkToggle" data-id="${x.id}" data-v="${!x.active}">${x.active ? 'Hide' : 'Show'}</button><button class="ghost sm no2" data-act="lkDel" data-id="${x.id}">Delete</button></span></li>`).join('') || '<li class="muted">No links yet.</li>'}</ul>`;
  }
  // ---------- support chat ----------
  async function loadThread(uid) {
    const r = await api('/api/admin/support/' + uid); if (r.ok) { chatMsgs = r.j; const el = $('#admChatLog'); if (el) { el.innerHTML = chatMsgs.map(m => `<div class="cmsg ${m.sender === 'admin' ? 'user' : 'admin'}"><p>${esc(m.body)}</p><small>${when(m.created_at)}</small></div>`).join(''); el.scrollTop = el.scrollHeight; } }
  }
  function chatAdminHTML() {
    if (!chatOpen) return `<ul class="apps adml">${chatList.map(x => `<li data-act="chatOpen" data-id="${x.user_id}"><b>${esc(x.full_name)}</b><span class="muted">${esc(x.email)}</span><span class="muted">${esc((x.last_body || '').slice(0, 40))}</span>${x.unread ? pill('pending', x.unread + ' new') : ''}<small>${x.last_at ? when(x.last_at) : ''}</small></li>`).join('') || '<li class="muted">No conversations yet.</li>'}</ul>`;
    const u = chatList.find(x => x.user_id === chatOpen) || {};
    return `<button class="ghost" data-act="chatBack">\u2190 All conversations</button><div class="panel wide adet"><h3>${esc(u.full_name || '')}</h3><p class="muted">${esc(u.email || '')}</p>
    <div id="admChatLog" class="chatlog"></div><div class="chatrow"><input id="admChatBox" type="text" placeholder="Type a reply…" maxlength="2000"><button class="primary sm" id="admChatSend">Send</button></div></div>`;
  }

  function render() {
    document.querySelectorAll('#vAdmin .tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $('#admBody').innerHTML = det ? detailHTML() : tab === 'apps' ? listHTML() : tab === 'users' ? usersHTML() : tab === 'accounts' ? acctsHTML() : tab === 'jobs' ? jobsHTML() : tab === 'admins' ? adminsHTML() : tab === 'currency' ? currencyHTML() : tab === 'links' ? linksHTML() : chatAdminHTML();
    if (!det && tab === 'accounts') wireAcctsPicker();
    if (chatTimer2) { clearInterval(chatTimer2); chatTimer2 = null; }
    if (tab === 'chat' && chatOpen) { loadThread(chatOpen); $('#admChatSend').onclick = sendAdminChat; $('#admChatBox').onkeydown = e => { if (e.key === 'Enter') sendAdminChat(); }; chatTimer2 = setInterval(() => loadThread(chatOpen), 4000); }
  }
  async function sendAdminChat() {
    const box = $('#admChatBox'), body = box.value.trim(); if (!body) return;
    box.disabled = true;
    const r = await api('/api/admin/support/' + chatOpen, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body }) });
    if (r.ok) { box.value = ''; await loadThread(chatOpen); }
    box.disabled = false; box.focus();
  }
  async function open(id) { const r = await api('/api/admin/applications/' + id); if (r.ok) { det = r.j; msg = ''; render(); window.scrollTo(0, 0); } }

  document.querySelectorAll('#vAdmin .tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; det = null; editAcc = null; editJob = null; editCurr = null; editLink = null; chatOpen = null; render(); });
  $('#admBody').addEventListener('input', e => { if (e.target.id === 'admQ') { F.q = e.target.value; $('#admRows').innerHTML = rowsHTML(); } });
  $('#admBody').addEventListener('change', e => { if (e.target.id === 'admCat') { F.cat = e.target.value; $('#admRows').innerHTML = rowsHTML(); } });
  $('#admBody').addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'open') open(b.dataset.id);
    if (a === 'back') { det = null; load(); }
    if (a === 'st') { F.st = b.dataset.s; render(); }
    if (a === 'decide') {
      const r = await api(`/api/admin/applications/${det.app.id}/decision`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: b.dataset.d, note: $('#admNote').value }) });
      if (r.ok) { await open(det.app.id); msg = 'Decision saved.'; } else msg = 'Could not save the decision.';
      const eo = $('#admErr'); if (eo) eo.textContent = msg;
    }
    if (a === 'reassign') {
      const id = +$('#admAcctSel').value; if (!id) return;
      const r = await api(`/api/admin/applications/${det.app.id}/account`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account_id: id }) });
      if (r.ok) await open(det.app.id);
    }
    if (a === 'paydecide') {
      const r = await api(`/api/admin/applications/${det.app.id}/payment-decision`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: b.dataset.d, note: $('#admPayNote').value }) });
      if (r.ok) await open(det.app.id);
    }
    if (a === 'acEdit') editAcc = accounts.find(x => x.id === +b.dataset.id);
    if (a === 'acCancel') editAcc = null;
    if (a === 'acToggle') { await api(`/api/admin/payment-accounts/${b.dataset.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: b.dataset.v === 'true' }) }); accounts = (await api('/api/admin/payment-accounts')).j; }
    if (a === 'acDel') { if (confirm('Delete this payment account?')) { await api(`/api/admin/payment-accounts/${b.dataset.id}`, { method: 'DELETE' }); accounts = (await api('/api/admin/payment-accounts')).j; } }
    if (a === 'acWinPreset') { const el = $('#acWindow'); if (el) el.value = b.dataset.m; }
    if (a === 'acSave') {
      const id = b.dataset.id;
      const win = +$('#acWindow').value || 40;
      const body = { bank_name: $('#acBank').value.trim(), account_name: $('#acName').value.trim(), account_number: $('#acNum').value.trim(), timer_minutes: win };
      if (!body.bank_name || !body.account_name || !body.account_number) { $('#acErr').textContent = 'Please fill in every field.'; return; }
      if (win < 1) { $('#acErr').textContent = 'Payment window must be at least 1 minute.'; return; }
      let r;
      if (id) r = await api(`/api/admin/payment-accounts/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      else {
        if (!acCountryPicked) { $('#acErr').textContent = 'Please choose a country from the list.'; return; }
        r = await api('/api/admin/payment-accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ country_code: acCountryPicked, ...body }) });
      }
      if (!r.ok) { $('#acErr').textContent = 'Could not save this account.'; return; }
      editAcc = null; acCountryPicked = null; accounts = (await api('/api/admin/payment-accounts')).j; render();
    }
    if (a === 'jbEdit') editJob = cjobs.find(x => x.id === +b.dataset.id);
    if (a === 'jbCancel') editJob = null;
    if (a === 'jbDel') { if (confirm('Delete this job listing?')) { await api(`/api/admin/jobs/${b.dataset.id}`, { method: 'DELETE' }); cjobs = (await api('/api/admin/jobs')).j; } render(); }
    if (a === 'jbSave') {
      const id = b.dataset.id;
      const body = { title: $('#jbTitle').value.trim(), cat: $('#jbCat').value, employer: $('#jbEmp').value.trim(), location: $('#jbLoc').value.trim(), address: $('#jbAddr').value.trim(), type: $('#jbType').value.trim(), pay: +$('#jbPay').value || 0, desc: $('#jbDesc').value.trim(), resp: $('#jbResp').value.split('\n').map(x => x.trim()).filter(Boolean), req: $('#jbReq').value.split('\n').map(x => x.trim()).filter(Boolean), web: $('#jbWeb').value.trim() };
      if (!body.title) { $('#jbErr').textContent = 'Please enter a job title.'; return; }
      let r; if (id) r = await api(`/api/admin/jobs/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      else r = await api('/api/admin/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) { $('#jbErr').textContent = 'Could not save this listing.'; return; }
      editJob = null; cjobs = (await api('/api/admin/jobs')).j; render();
    }
    if (a === 'adAdd') {
      const email = $('#adEmail').value.trim(), password = $('#adPass').value;
      if (!email || password.length < 8) { $('#adErr').textContent = 'Enter a valid email and a password of 8+ characters.'; return; }
      const r = await api('/api/admin/admins', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      if (!r.ok) { $('#adErr').textContent = 'Could not add this administrator.'; return; }
      admins = (await api('/api/admin/admins')).j; render();
    }
    if (a === 'adDel') { if (confirm('Remove admin access for ' + b.dataset.email + '?')) { await api(`/api/admin/admins/${encodeURIComponent(b.dataset.email)}`, { method: 'DELETE' }); admins = (await api('/api/admin/admins')).j; render(); } }
    if (a === 'cuEdit') editCurr = curr.find(x => x.currency === b.dataset.c);
    if (a === 'cuCancel') editCurr = null;
    if (a === 'cuDel') { if (confirm('Remove the override for ' + b.dataset.c + '?')) { await api(`/api/admin/currency-overrides/${b.dataset.c}`, { method: 'DELETE' }); curr = (await api('/api/admin/currency-overrides')).j; } render(); }
    if (a === 'cuSave') {
      const code = ($('#cuCode').value || '').trim().toUpperCase(), rate = +$('#cuRate').value;
      if (!code || code.length > 6) { $('#cuErr').textContent = 'Enter a valid 3-letter currency code.'; return; }
      if (!(rate > 0)) { $('#cuErr').textContent = 'Enter a rate greater than 0.'; return; }
      const r = await api('/api/admin/currency-overrides', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currency: code, rate }) });
      if (!r.ok) { $('#cuErr').textContent = 'Could not save this rate.'; return; }
      editCurr = null; curr = (await api('/api/admin/currency-overrides')).j; render();
    }
    if (a === 'lkEdit') editLink = links.find(x => x.id === +b.dataset.id);
    if (a === 'lkCancel') editLink = null;
    if (a === 'lkToggle') { await api(`/api/admin/support-links/${b.dataset.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: b.dataset.v === 'true' }) }); links = (await api('/api/admin/support-links')).j; render(); }
    if (a === 'lkDel') { if (confirm('Delete this link?')) { await api(`/api/admin/support-links/${b.dataset.id}`, { method: 'DELETE' }); links = (await api('/api/admin/support-links')).j; } render(); }
    if (a === 'lkSave') {
      const id = b.dataset.id, body = { kind: $('#lkKind').value, label: $('#lkLabel').value.trim(), url: $('#lkUrl').value.trim() };
      if (!body.label || !/^https?:\/\//.test(body.url)) { $('#lkErr').textContent = 'Enter a label and a link starting with https://'; return; }
      let r; if (id) r = await api(`/api/admin/support-links/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      else r = await api('/api/admin/support-links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) { $('#lkErr').textContent = 'Could not save this link.'; return; }
      editLink = null; links = (await api('/api/admin/support-links')).j; render();
    }
    if (a === 'chatOpen') { chatOpen = +b.dataset.id; render(); }
    if (a === 'chatBack') { chatOpen = null; chatList = (await api('/api/admin/support')).j; render(); }
  });
})();
