// Admin section: review every application, its details and documents; approve or reject
(() => {
  const FL = { full_name: 'Full name', dob: 'Date of birth', sex: 'Sex', nationality: 'Nationality', country: 'Country of residence', marital: 'Marital status', passport_no: 'Passport / ID number', passport_exp: 'Passport expiry', email: 'Email', phone: 'Phone', address: 'Address' };
  const ST = { pending: 'Awaiting review', approved: 'Approved', rejected: 'Rejected' };
  let tab = 'apps', apps = [], users = [], F = { q: '', st: 'all', cat: 'all' }, det = null, msg = '';
  const api = async (u, o) => { try { const r = await fetch(u, o); let j = {}; try { j = await r.json(); } catch {} return { ok: r.ok, j }; } catch { return { ok: false, j: {} }; } };
  const pill = s => `<span class="pill ${esc(s)}">${ST[s] || esc(s)}</span>`;
  const when = d => new Date(d).toLocaleString();
  const cat = c => T.en[c] || c;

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
    if (id === 'vAdmin') { det = null; msg = ''; load(); }
    return r;
  };

  async function load() {
    const [a, u] = await Promise.all([api('/api/admin/applications'), api('/api/admin/users')]);
    if (!a.ok) { $('#admBody').innerHTML = '<p class="muted">Admin access is not enabled for this account.</p>'; return; }
    apps = a.j; users = u.ok ? u.j : []; render();
  }

  const rowsHTML = () => {
    const q = F.q.toLowerCase();
    const l = apps.filter(a => (F.st === 'all' || a.status === F.st) && (F.cat === 'all' || a.category === F.cat) && (!q || [a.name, a.email, a.ref].some(x => (x || '').toLowerCase().includes(q))));
    return l.length ? l.map(a => `<li data-act="open" data-id="${a.id}"><b>${esc(a.ref)}</b><span>${esc(a.name)}</span><span class="muted">${esc(cat(a.category))}</span>${pill(a.status)}<small>${when(a.created_at)}</small></li>`).join('') : '<li><span class="muted">No applications found.</span></li>';
  };

  function listHTML() {
    const n = s => apps.filter(a => s === 'all' || a.status === s).length;
    return `<div class="chips2">${['all', 'pending', 'approved', 'rejected'].map(s => `<button data-act="st" data-s="${s}" class="${F.st === s ? 'on' : ''}">${s === 'all' ? 'All' : ST[s]} (${n(s)})</button>`).join('')}</div>
    <div class="grid2"><label><span>Search</span><input id="admQ" type="search" value="${esc(F.q)}" placeholder="Name, email or reference"></label>
    <label><span>Category</span><select id="admCat"><option value="all">All categories</option>${['work', 'study', 'family', 'prAlone', 'prFam', 'cit'].map(c => `<option value="${c}" ${F.cat === c ? 'selected' : ''}>${cat(c)}</option>`).join('')}</select></label></div>
    <ul class="apps adml" id="admRows">${rowsHTML()}</ul>`;
  }

  const usersHTML = () => `<ul class="apps adml">${users.map(u => `<li><b>${esc(u.full_name)}</b><span>${esc(u.email)}</span><span class="muted">${esc(u.phone)}</span><small>${u.apps} application(s) · joined ${when(u.created_at)}</small></li>`).join('') || '<li class="muted">No users yet.</li>'}</ul>`;

  const owner = f => {
    if (f === 'id') return 'Applicant: ID / passport';
    if (f === 'extra') return 'Applicant: other documents';
    const m = /^m(\d+)(x?)$/.exec(f);
    if (m) { const mm = ((det.app.data || {}).members || [])[+m[1]]; return `${mm ? esc(mm.rel) + ': ' + esc(mm.full_name) : 'Family member ' + (+m[1] + 1)}: ${m[2] ? 'other documents' : 'ID / passport'}`; }
    return esc(f);
  };

  function detailHTML() {
    const { app: a, user: u, docs } = det, d = a.data || {}, ap = d.applicant || {};
    const groups = {}; docs.forEach(x => (groups[x.field] = groups[x.field] || []).push(x));
    const order = Object.keys(groups).sort((x, y) => (x === 'id' ? -1 : y === 'id' ? 1 : x.localeCompare(y, undefined, { numeric: true })));
    return `<button class="ghost" data-act="back">← All applications</button>
    <div class="panel wide adet"><div class="jh"><h2>${esc(a.ref)} · ${esc(cat(a.category))}</h2>${pill(a.status)}</div>
    <p class="muted">Submitted ${when(a.created_at)}${a.decided_by ? ` · decided by ${esc(a.decided_by)} ${when(a.decided_at)}` : ''}${a.note ? ` · Note: ${esc(a.note)}` : ''}</p>
    <h3>Account</h3><table class="sum"><tr><td>Name</td><td>${esc(u.full_name)}</td></tr><tr><td>Email</td><td>${esc(u.email)}</td></tr><tr><td>Phone</td><td>${esc(u.phone)}</td></tr></table>
    <h3>Applicant details</h3><table class="sum">${Object.keys(FL).map(k => `<tr><td>${FL[k]}</td><td>${esc(ap[k])}</td></tr>`).join('')}</table>
    ${d.job ? `<h3>Selected job</h3><table class="sum"><tr><td>Job</td><td>${esc(d.job.title)}</td></tr><tr><td>Employer</td><td>${esc(d.job.employer)}</td></tr><tr><td>Location</td><td>${esc(d.job.location)}</td></tr><tr><td>Monthly pay</td><td>${d.job.pay ? 'CAD $' + Number(d.job.pay).toLocaleString('en-US') : ''}</td></tr></table>` : ''}
    ${(d.members || []).length ? `<h3>Family members (${d.members.length})</h3><table class="sum">${d.members.map((m, i) => `<tr><td>${esc(m.rel)} ${i + 1}</td><td>${esc(m.full_name)} · born ${esc(m.dob)} · ID ${esc(m.passport_no)}</td></tr>`).join('')}</table>` : ''}
    <h3>Documents (${docs.length})</h3>${order.map(f => `<div class="up"><b>${owner(f)}</b><div class="docs">${groups[f].map(x => `<a href="/api/admin/documents/${x.id}" target="_blank" rel="noopener" class="doc">${/^image\//.test(x.mime) ? `<img loading="lazy" src="/api/admin/documents/${x.id}" alt="">` : '<span class="pdf">PDF</span>'}<small>${esc(x.filename)}</small></a>`).join('')}</div></div>`).join('') || '<p class="muted">No documents.</p>'}
    <h3>Decision</h3><label><span>Note to applicant (optional, shown if rejected)</span><textarea id="admNote" rows="2">${esc(a.note || '')}</textarea></label>
    <p class="err" id="admErr">${esc(msg)}</p>
    <div class="nav"><button class="primary no" data-act="decide" data-d="rejected">Reject</button><button class="primary ok" data-act="decide" data-d="approved">Approve</button></div></div>`;
  }

  function render() {
    document.querySelectorAll('#vAdmin .tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $('#admBody').innerHTML = det ? detailHTML() : tab === 'apps' ? listHTML() : usersHTML();
  }

  async function open(id) {
    const r = await api('/api/admin/applications/' + id);
    if (r.ok) { det = r.j; msg = ''; render(); window.scrollTo(0, 0); }
  }

  document.querySelectorAll('#vAdmin .tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; det = null; render(); });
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
      if (r.ok) { await open(det.app.id); msg = 'Decision saved.'; $('#admErr').textContent = msg; $('#admErr').style.color = '#0a7a3b'; } else $('#admErr').textContent = 'Could not save the decision.';
    }
  });
})();
