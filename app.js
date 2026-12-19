(() => {
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const P = s => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c); };
const addM = (s, n) => { const [y, m, d] = s.split('-').map(Number); const t = new Date(y, m - 1 + n, 1); t.setDate(Math.min(d, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate())); return iso(t); };
const addD = (s, n) => { const t = P(s); t.setDate(t.getDate() + n); return iso(t); };
const diff = (a, b) => Math.round((P(b) - P(a)) / 864e5);
const fd = s => s ? s.split('-').reverse().join('/') : '—';
const money = n => `${Number(n || 0).toLocaleString('en-US')} دج`;
const num = v => Math.max(0, Number(v) || 0);

const S = { view: 'home', members: [], subs: [], pays: [], pend: {}, filter: 'all', q: '', gym: null, profile: null, user: null, ready: false };
let auth, db, unsubs = [], deferred = null, regMode = false, authMode = 'login', authErr = '', busy = false;
const col = k => db.collection(`gyms/${S.gid}/${k}`);
const fail = e => { console.error(e); toast('تعذّر الحفظ: ' + (e.message || e)); };

/* ---------- boot ---------- */
const cfg = window.FIREBASE_CONFIG;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(r => r.addEventListener('updatefound', () => r.installing && r.installing.addEventListener('statechange', function () {
    if (this.state === 'installed' && navigator.serviceWorker.controller) toast('يوجد تحديث جديد — أعد فتح التطبيق', 8000);
  }))).catch(() => {});
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; render(); });
window.addEventListener('online', render); window.addEventListener('offline', render);

if (!cfg || !cfg.apiKey || /^YOUR/.test(cfg.apiKey) || !window.firebase) {
  $('#app').innerHTML = `<div class="auth"><h1>Gym<b>Track</b></h1><div class="err">لم يتم ربط Firebase بعد. افتح الملف <b>firebase-config.js</b> والصق إعدادات مشروعك (الخطوات في README.md).</div></div>`;
} else {
  firebase.initializeApp(cfg);
  auth = firebase.auth(); db = firebase.firestore();
  db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
  auth.onAuthStateChanged(u => { S.authReady = true; if (regMode) return; u ? start(u) : stop(); });
}

function stop() { unsubs.forEach(f => f()); unsubs = []; Object.assign(S, { user: null, profile: null, gid: null, gym: null, members: [], subs: [], pays: [], ready: false, view: 'home' }); render(); }
function start(u) {
  S.user = u; S.ready = false; unsubs.forEach(f => f()); unsubs = [];
  unsubs.push(db.doc('users/' + u.uid).onSnapshot(d => {
    if (!d.exists) { S.noProfile = true; render(); return; }
    S.noProfile = false; S.profile = d.data(); attach(S.profile.gymId);
  }, e => { authErr = e.message; render(); }));
  render();
}
function attach(g) {
  if (S.gid === g) return; S.gid = g;
  unsubs.push(db.doc('gyms/' + g).onSnapshot(d => { S.gym = d.data() || {}; S.ready = true; render(); }));
  ['members', 'subs', 'pays'].forEach(k => unsubs.push(col(k).onSnapshot({ includeMetadataChanges: true }, q => {
    S[k] = q.docs.map(x => ({ ...x.data(), id: x.id })); S.pend[k] = q.metadata.hasPendingWrites; render();
  })));
}

/* ---------- business logic ---------- */
const ST = { active: ['نشط', 'g'], soon: ['ينتهي قريبًا', 'o'], expired: ['منتهٍ', 'r'], paused: ['متوقف مؤقتًا', 'b'], none: ['بدون اشتراك', 'x'] };
const prices = () => ({ 1: 1000, 3: 3000, 6: 6000, 12: 12000, ...(S.gym?.prices || {}) });
const priceFor = m => prices()[m] ?? m * prices()[1];
function info(m) {
  const subs = S.subs.filter(s => s.memberId === m.id).sort((a, b) => b.end.localeCompare(a.end) || b.createdAt - a.createdAt);
  const paidOf = id => S.pays.filter(p => p.subId === id).reduce((a, p) => a + p.amount, 0);
  const cur = subs[0], ad = S.gym?.alertDays ?? 5;
  const total = subs.reduce((a, s) => a + s.price, 0), paid = subs.reduce((a, s) => a + paidOf(s.id), 0);
  let st = 'none', left = 0;
  if (cur) { if (cur.pausedAt) { st = 'paused'; left = diff(cur.pausedAt, cur.end); } else { left = diff(today(), cur.end); st = left < 0 ? 'expired' : left <= ad ? 'soon' : 'active'; } }
  return { subs, cur, st, left, debt: total - paid, paid, total, paidOf };
}
const all = () => S.members.map(m => ({ m, i: info(m) }));
const live = () => all().filter(x => !x.m.archived);
function badges(i) {
  let h = `<span class="bd ${ST[i.st][1]}">${ST[i.st][0]}</span>`;
  if (i.cur?.trial) h += `<span class="bd x">تجريبي</span>`;
  if (i.debt > 0) h += i.paid === 0 && i.total > 0 ? `<span class="bd r">غير مدفوع</span>` : `<span class="bd o">دين ${money(i.debt)}</span>`;
  return h;
}
function addPay(mid, sid, amount, date) { const id = col('pays').doc().id; col('pays').doc(id).set({ memberId: mid, subId: sid, amount, date, createdAt: Date.now(), by: S.user.email }).catch(fail); }
function addSub(mid, f) {
  const id = col('subs').doc().id;
  col('subs').doc(id).set({ memberId: mid, months: f.months, start: f.start, end: addM(f.start, f.months), price: f.trial ? 0 : f.price, trial: !!f.trial, pausedAt: null, freezes: [], createdAt: Date.now() }).catch(fail);
  if (f.paid > 0 && !f.trial) addPay(mid, id, f.paid, f.start);
}
function nextNumber() { const n = S.members.reduce((a, m) => Math.max(a, parseInt((m.number || '').replace(/\D/g, '')) || 0), 0) + 1; return 'GT-' + String(n).padStart(4, '0'); }

/* ---------- ui helpers ---------- */
function toast(t, ms = 3000) { document.querySelectorAll('.toast').forEach(x => x.remove()); const e = document.createElement('div'); e.className = 'toast'; e.textContent = t; document.body.appendChild(e); setTimeout(() => e.remove(), ms); }
function closeSheet() { document.querySelectorAll('.ov').forEach(x => x.remove()); }
function sheet(html, mount) { closeSheet(); const o = document.createElement('div'); o.className = 'ov'; o.innerHTML = `<div class="sh">${html}</div>`; o.onclick = e => { if (e.target === o) closeSheet(); }; document.body.appendChild(o); mount && mount(o.firstChild); }
function fileToPhoto(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onerror = rej; r.onload = () => { const im = new Image(); im.onerror = rej; im.onload = () => {
    const k = Math.min(1, 320 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k;
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', .7)); }; im.src = r.result; }; r.readAsDataURL(file); });
}
const avatar = m => m.photo ? `<img class="av" src="${m.photo}" alt="">` : `<div class="av">${esc((m.name || '?')[0])}</div>`;
const memberCard = ({ m, i }, sub) => `<div class="card" data-id="${m.id}">${avatar(m)}<div class="i"><div class="n">${esc(m.name)}</div><div class="m">${esc(m.number)} · ${esc(m.phone || '')}</div><div>${badges(i)}</div></div><div class="m">${sub ?? (i.cur ? fd(i.cur.end) : '')}</div></div>`;
const bindCards = root => root.querySelectorAll('[data-id]').forEach(c => c.onclick = () => { S.sel = c.dataset.id; S.back = S.view; S.view = 'detail'; render(); scrollTo(0, 0); });

/* ---------- render ---------- */
function render() {
  const app = $('#app'); if (!auth || !S.authReady) return;
  if (!S.user) return authView(app);
  if (S.noProfile) { app.innerHTML = `<div class="auth"><div class="err">هذا الحساب غير مرتبط بأي قاعة.</div><button class="btn sec" id="lo">تسجيل الخروج</button></div>`; $('#lo').onclick = () => auth.signOut(); return; }
  if (!S.ready) { app.innerHTML = `<div class="boot"><img src="icons/icon-192.png" width="96" height="96" alt=""><p>جاري تحميل البيانات...</p></div>`; return; }
  if ((S.view === 'members' || S.view === 'subs') && document.activeElement?.id === 'q') return updateList();
  const v = { home: homeView, members: () => listView(false), subs: () => listView(true), settings: settingsView, detail: detailView }[S.view]();
  const nav = [['home', '🏠', 'الرئيسية'], ['members', '👥', 'المنخرطون'], ['subs', '📅', 'الاشتراكات'], ['settings', '⚙️', 'الإعدادات']];
  const tab = S.view === 'detail' ? S.back : S.view;
  app.innerHTML = v.html + `<nav class="nav">${nav.map(n => `<button data-v="${n[0]}" class="${tab === n[0] ? 'on' : ''}"><span>${n[1]}</span>${n[2]}</button>`).join('')}</nav>`;
  app.querySelectorAll('.nav button').forEach(b => b.onclick = () => { S.view = b.dataset.v; S.filter = b.dataset.v === 'subs' ? 'soon' : 'all'; S.q = ''; render(); scrollTo(0, 0); });
  v.bind && v.bind(app); bindCards(app);
}

function authView(app) {
  const reg = authMode === 'register';
  app.innerHTML = `<form class="auth" id="af"><img src="icons/icon-192.png" alt=""><h1>Gym<b>Track</b></h1>
  ${authErr ? `<div class="err">${esc(authErr)}</div>` : ''}
  ${reg ? `<input name="gym" placeholder="اسم القاعة" required><input name="phone" type="tel" placeholder="رقم الهاتف" required>` : ''}
  <input name="email" type="email" placeholder="البريد الإلكتروني" required autocomplete="email" dir="ltr">
  <input name="pw" type="password" placeholder="كلمة المرور (6 أحرف على الأقل)" required minlength="6" autocomplete="${reg ? 'new-password' : 'current-password'}" dir="ltr">
  <button class="btn" ${busy ? 'disabled' : ''}>${reg ? 'إنشاء حساب القاعة' : 'دخول'}</button>
  <button type="button" class="btn sec" id="sw">${reg ? 'لدي حساب — تسجيل الدخول' : 'إنشاء حساب جديد'}</button>
  ${reg ? '' : '<button type="button" class="btn sec" id="fp">نسيت كلمة المرور؟</button>'}</form>`;
  $('#sw').onclick = () => { authMode = reg ? 'login' : 'register'; authErr = ''; render(); };
  const fp = $('#fp'); if (fp) fp.onclick = async () => { const em = app.querySelector('[name=email]').value; if (!em) return toast('اكتب بريدك أولًا'); try { await auth.sendPasswordResetEmail(em); toast('تم إرسال رابط الاستعادة إلى بريدك'); } catch (e) { toast(errMsg(e)); } };
  $('#af').onsubmit = async e => {
    e.preventDefault(); if (busy) return; const f = new FormData(e.target); busy = true; authErr = '';
    try {
      if (reg) {
        regMode = true;
        const c = await auth.createUserWithEmailAndPassword(f.get('email').trim(), f.get('pw')); const uid = c.user.uid;
        const b = db.batch();
        b.set(db.doc('gyms/' + uid), { name: f.get('gym').trim(), phone: f.get('phone').trim(), ownerUid: uid, prices: { 1: 1000, 3: 3000, 6: 6000, 12: 12000 }, alertDays: 5, createdAt: Date.now() });
        b.set(db.doc('users/' + uid), { gymId: uid, role: 'owner', email: c.user.email });
        await b.commit(); regMode = false; start(c.user);
      } else await auth.signInWithEmailAndPassword(f.get('email').trim(), f.get('pw'));
    } catch (er) { regMode = false; authErr = errMsg(er); }
    busy = false; if (!S.user) render();
  };
}
function errMsg(e) {
  const m = { 'auth/invalid-credential': 'البريد أو كلمة المرور غير صحيحة', 'auth/wrong-password': 'كلمة المرور غير صحيحة', 'auth/user-not-found': 'لا يوجد حساب بهذا البريد', 'auth/email-already-in-use': 'هذا البريد مستعمل من قبل', 'auth/weak-password': 'كلمة المرور ضعيفة (6 أحرف على الأقل)', 'auth/invalid-email': 'البريد الإلكتروني غير صالح', 'auth/network-request-failed': 'لا يوجد اتصال بالإنترنت — تسجيل الدخول يحتاج الإنترنت', 'auth/too-many-requests': 'محاولات كثيرة، حاول لاحقًا' };
  return m[e.code] || e.message;
}

function homeView() {
  const L = live(), soon = L.filter(x => x.i.st === 'soon').sort((a, b) => a.i.left - b.i.left), exp = L.filter(x => x.i.st === 'expired');
  const act = L.filter(x => ['active', 'soon'].includes(x.i.st)).length, debt = L.filter(x => x.i.debt > 0).length;
  const stat = (n, t, f) => `<div class="stat" data-go="${f}"><b>${n}</b><span>${t}</span></div>`;
  const ios = /iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone;
  return { html: `<div class="top"><h1>Gym<b>Track</b></h1><button class="ib" id="bell">🔔${soon.length + exp.length ? `<span class="dot">${soon.length + exp.length}</span>` : ''}</button></div>
  <div class="main"><div class="hero"><h2>مرحبًا بك 💪</h2><p>${esc(S.gym?.name)}</p></div>
  ${deferred ? `<button class="btn sec" id="inst" style="margin-bottom:12px">📲 تثبيت التطبيق على الهاتف</button>` : ios ? `<div class="kv mu">لتثبيت التطبيق على iPhone: اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية».</div>` : ''}
  <div class="grid">${stat(L.length, 'إجمالي المنخرطين', 'all')}${stat(act, 'اشتراكات نشطة', 'active')}${stat(soon.length, 'تنتهي قريبًا', 'soon')}${stat(exp.length, 'منتهية', 'expired')}</div>
  <button class="btn" id="add">➕ منخرط جديد</button>
  <div class="grid" style="margin-top:10px"><button class="btn sec" data-go="debt">💰 عليهم دين (${debt})</button><button class="btn sec" data-go="all">👥 المنخرطون</button></div>
  <h3>اشتراكات قريبة من الانتهاء</h3>${soon.slice(0, 5).map(x => memberCard(x, x.i.left === 0 ? 'اليوم' : x.i.left + ' يوم')).join('') || '<div class="empty">لا توجد اشتراكات قريبة من الانتهاء</div>'}</div>`,
  bind: a => {
    a.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { S.view = ['soon', 'expired', 'debt'].includes(b.dataset.go) ? 'subs' : 'members'; S.filter = b.dataset.go; render(); });
    $('#add').onclick = () => memberForm(); $('#bell').onclick = () => bell([...soon, ...exp]);
    const i = $('#inst'); if (i) i.onclick = async () => { deferred.prompt(); await deferred.userChoice; deferred = null; render(); };
  } };
}
function bell(list) {
  sheet(`<h2>🔔 التنبيهات</h2>${list.map(x => memberCard(x, x.i.st === 'expired' ? 'انتهى' : x.i.left + ' يوم')).join('') || '<div class="empty">لا توجد تنبيهات</div>'}`, s => { bindCards(s); s.querySelectorAll('[data-id]').forEach(c => c.addEventListener('click', closeSheet)); });
}

const FIL = { all: 'الكل', active: 'نشط', soon: 'ينتهي قريبًا', expired: 'منتهٍ', debt: 'عليه دين', paused: 'متوقف', archived: 'مؤرشف' };
function filtered() {
  const q = S.q.trim().toLowerCase(), f = S.filter;
  return (f === 'archived' ? all().filter(x => x.m.archived) : live()).filter(({ m, i }) =>
    (!q || m.name.toLowerCase().includes(q) || (m.phone || '').includes(q) || (m.number || '').toLowerCase().includes(q)) &&
    (f === 'all' || f === 'archived' || (f === 'active' ? ['active', 'soon'].includes(i.st) : f === 'debt' ? i.debt > 0 : i.st === f)))
    .sort((a, b) => a.m.name.localeCompare(b.m.name, 'ar'));
}
function listView(subsMode) {
  const keys = subsMode ? ['soon', 'expired', 'debt', 'paused'] : ['all', 'active', 'expired', 'debt', 'paused', 'archived'];
  if (!keys.includes(S.filter)) S.filter = keys[0];
  return { html: `<div class="top"><h1>${subsMode ? 'الاشتراكات' : 'المنخرطون'}</h1><span class="sync">${S.gym?.name ? esc(S.gym.name) : ''}</span></div>
  <div class="main"><input id="q" type="search" placeholder="بحث بالاسم أو رقم الهاتف..." value="${esc(S.q)}">
  <div class="chips">${keys.map(k => `<button class="chip ${S.filter === k ? 'on' : ''}" data-f="${k}">${FIL[k]}</button>`).join('')}</div><div id="list"></div></div>
  <button class="fab" id="add" aria-label="إضافة">＋</button>`,
  bind: () => { updateList(); $('#add').onclick = () => memberForm(); $('#q').oninput = e => { S.q = e.target.value; updateList(); };
    document.querySelectorAll('.chip').forEach(c => c.onclick = () => { S.filter = c.dataset.f; render(); }); } };
}
function updateList() { const l = $('#list'); if (!l) return; const r = filtered(); l.innerHTML = r.map(x => memberCard(x)).join('') || '<div class="empty">لا توجد نتائج</div>'; bindCards(l); }

function detailView() {
  const m = S.members.find(x => x.id === S.sel); if (!m) { S.view = 'members'; return listView(false); }
  const i = info(m), c = i.cur, owner = S.profile?.role === 'owner';
  return { html: `<div class="top"><button class="ib" id="bk">→</button><h1>تفاصيل المنخرط</h1><span style="width:42px"></span></div>
  <div class="main"><div class="ph">${avatar(m)}<b style="font-size:20px">${esc(m.name)}</b><span class="bd r">${esc(m.number)}</span><div>${badges(i)}</div></div>
  ${c ? `<div class="kv"><div><span>مدة الاشتراك</span><b>${c.months} ${c.months > 2 && c.months < 11 ? 'أشهر' : 'شهر'}</b></div><div><span>البداية</span><b>${fd(c.start)}</b></div><div><span>النهاية</span><b>${fd(c.end)}</b></div><div><span>المتبقي</span><b>${i.st === 'expired' ? 'منتهٍ' : i.left + ' يوم'}</b></div>
  <div><span>المبلغ</span><b>${money(c.price)}</b></div><div><span>المدفوع</span><b>${money(i.paidOf(c.id))}</b></div><div><span>المتبقي (الدين)</span><b>${money(c.price - i.paidOf(c.id))}</b></div></div>` : '<div class="empty">لا يوجد اشتراك بعد</div>'}
  <div class="stk"><button class="btn" id="rn">🔄 تجديد الاشتراك</button><button class="btn sec" id="py">💳 تسجيل دفعة</button>
  ${c ? `<button class="btn sec" id="fz">${c.pausedAt ? '▶️ استئناف الاشتراك' : '⏸ تجميد الاشتراك'}</button>` : ''}
  <button class="btn sec" id="ed">✏️ تعديل البيانات</button><button class="btn sec" id="ar">${m.archived ? '📤 إلغاء الأرشفة' : '🗃 أرشفة المنخرط'}</button>${owner ? '<button class="btn dng" id="dl">🗑 حذف نهائي</button>' : ''}</div>
  <div class="kv mu"><div><span>الهاتف</span><b dir="ltr">${esc(m.phone || '—')}</b></div><div><span>تاريخ الميلاد</span><b>${fd(m.birth)}</b></div><div><span>الجنس</span><b>${m.gender === 'f' ? 'أنثى' : m.gender === 'm' ? 'ذكر' : '—'}</b></div><div><span>أول انخراط</span><b>${fd(m.joinDate)}</b></div>${m.notes ? `<div><span>ملاحظات</span><b>${esc(m.notes)}</b></div>` : ''}</div>
  <h3>سجل الاشتراكات</h3>${i.subs.map(s => `<div class="kv"><div><span>${fd(s.start)} ← ${fd(s.end)}</span><b>${s.months} شهر</b></div><div><span>السعر / المدفوع</span><b>${money(s.price)} / ${money(i.paidOf(s.id))}</b></div></div>`).join('') || '<div class="empty">—</div>'}
  <h3>سجل المدفوعات</h3>${S.pays.filter(p => p.memberId === m.id).sort((a, b) => b.createdAt - a.createdAt).map(p => `<div class="kv"><div><span>${fd(p.date)}</span><b>${money(p.amount)}</b></div></div>`).join('') || '<div class="empty">—</div>'}</div>`,
  bind: () => {
    $('#bk').onclick = () => { S.view = S.back || 'members'; render(); };
    $('#rn').onclick = () => subForm(m, i, true); $('#py').onclick = () => payForm(m, i); $('#ed').onclick = () => memberForm(m);
    const fz = $('#fz'); if (fz) fz.onclick = () => {
      if (!c.pausedAt) { col('subs').doc(c.id).update({ pausedAt: today() }).catch(fail); toast('تم تجميد الاشتراك'); }
      else { const d = diff(c.pausedAt, today()); col('subs').doc(c.id).update({ end: addD(c.end, d), pausedAt: null, freezes: [...(c.freezes || []), { from: c.pausedAt, to: today(), days: d }] }).catch(fail); toast(`تم الاستئناف — أُضيف ${d} يوم إلى تاريخ الانتهاء`); }
    };
    $('#ar').onclick = () => { col('members').doc(m.id).update({ archived: !m.archived }).catch(fail); toast(m.archived ? 'تمت الاستعادة' : 'تمت الأرشفة'); };
    const dl = $('#dl'); if (dl) dl.onclick = () => sheet(`<h2>حذف نهائي</h2><p>سيتم حذف <b>${esc(m.name)}</b> مع كل اشتراكاته ومدفوعاته ولا يمكن التراجع. إن أردت إخفاءه فقط فاستعمل «الأرشفة».</p><div class="row"><button class="btn sec" id="no">إلغاء</button><button class="btn dng" id="ok">حذف نهائي</button></div>`, s => {
      s.querySelector('#no').onclick = closeSheet;
      s.querySelector('#ok').onclick = () => { const b = db.batch(); b.delete(col('members').doc(m.id)); S.subs.filter(x => x.memberId === m.id).forEach(x => b.delete(col('subs').doc(x.id))); S.pays.filter(x => x.memberId === m.id).forEach(x => b.delete(col('pays').doc(x.id))); b.commit().catch(fail); closeSheet(); S.view = S.back || 'members'; render(); };
    });
  } };
}

/* ---------- forms ---------- */
function subFields(start, withNone) {
  return `<label>مدة الاشتراك</label><select name="dur">${withNone ? '<option value="0">بدون اشتراك الآن</option>' : ''}<option value="1">شهر واحد</option><option value="3">3 أشهر</option><option value="6">6 أشهر</option><option value="12">12 شهرًا</option><option value="c">مدة أخرى...</option></select>
  <input name="cm" type="number" min="1" step="1" placeholder="عدد الأشهر" style="display:none"><label>السعر (دج)</label><input name="price" type="number" min="0" inputmode="numeric" value="${priceFor(1)}">
  <label>تاريخ البداية</label><input name="start" type="date" value="${start}" required><label>المبلغ المدفوع الآن (نقدًا)</label><input name="paid" type="number" min="0" inputmode="numeric" value="0">
  <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="trial" style="width:auto;margin:0"> مجاني / تجريبي</label>`;
}
function subRead(f) {
  const d = f.get('dur'), months = d === 'c' ? Math.floor(num(f.get('cm'))) : Number(d), trial = f.get('trial') === 'on';
  return { months, start: f.get('start'), price: num(f.get('price')), paid: num(f.get('paid')), trial };
}
function subBind(s) {
  const d = s.querySelector('[name=dur]'), cm = s.querySelector('[name=cm]'), pr = s.querySelector('[name=price]');
  const upd = () => { cm.style.display = d.value === 'c' ? '' : 'none'; const m = d.value === 'c' ? Math.floor(num(cm.value)) : Number(d.value); if (m) pr.value = priceFor(m); };
  d.onchange = upd; cm.oninput = upd; upd();
}
function subValid(x) { if (x.months < 1) return 'حدّد مدة الاشتراك'; if (x.paid > x.price && !x.trial) return 'المبلغ المدفوع أكبر من السعر'; return ''; }

function subForm(m, i, renew) {
  if (i.cur?.pausedAt) return toast('استأنف الاشتراك المجمّد أولًا');
  const start = i.cur && i.cur.end >= today() ? i.cur.end : today();
  sheet(`<h2>تجديد اشتراك — ${esc(m.name)}</h2><form id="f">${subFields(start)}<div class="row"><button type="button" class="btn sec" id="no">إلغاء</button><button class="btn">حفظ</button></div></form>`, s => {
    subBind(s); s.querySelector('#no').onclick = closeSheet;
    s.querySelector('#f').onsubmit = e => { e.preventDefault(); const x = subRead(new FormData(e.target)), er = subValid(x); if (er) return toast(er); addSub(m.id, x); closeSheet(); toast('تم تجديد الاشتراك'); };
  });
}
function payForm(m, i) {
  const open = i.subs.filter(s => s.price - i.paidOf(s.id) > 0);
  if (!open.length) return toast('لا يوجد دين على هذا المنخرط ✅');
  sheet(`<h2>تسجيل دفعة — ${esc(m.name)}</h2><form id="f"><label>الاشتراك</label><select name="sub">${open.map(s => `<option value="${s.id}">${fd(s.start)} ← ${fd(s.end)} (متبقٍ ${money(s.price - i.paidOf(s.id))})</option>`).join('')}</select>
  <label>المبلغ (دج)</label><input name="amt" type="number" min="1" inputmode="numeric" required><label>التاريخ</label><input name="date" type="date" value="${today()}" required>
  <div class="row"><button type="button" class="btn sec" id="no">إلغاء</button><button class="btn">حفظ</button></div></form>`, s => {
    s.querySelector('#no').onclick = closeSheet;
    s.querySelector('#f').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target), sub = open.find(x => x.id === f.get('sub')), a = num(f.get('amt')), left = sub.price - i.paidOf(sub.id);
      if (a <= 0) return toast('أدخل مبلغًا صحيحًا'); if (a > left) return toast(`المبلغ أكبر من المتبقي (${money(left)})`);
      addPay(m.id, sub.id, a, f.get('date')); closeSheet(); toast('تم تسجيل الدفعة'); };
  });
}
function memberForm(m) {
  let photo = m?.photo || '';
  sheet(`<h2>${m ? 'تعديل المنخرط' : 'منخرط جديد'}</h2><form id="f"><div class="ph">${m?.photo ? `<img class="av" id="pv" src="${m.photo}">` : '<div class="av" id="pv">📷</div>'}<button type="button" class="btn sec" id="pb" style="width:auto;padding:8px 16px">إضافة صورة (كاميرا / معرض)</button><input type="file" id="pf" accept="image/*" hidden></div>
  <input name="name" placeholder="الاسم الكامل" required value="${esc(m?.name)}"><input name="phone" type="tel" placeholder="رقم الهاتف" value="${esc(m?.phone)}" dir="ltr">
  <label>تاريخ الميلاد</label><input name="birth" type="date" value="${esc(m?.birth)}"><select name="gender"><option value="">الجنس</option><option value="m" ${m?.gender === 'm' ? 'selected' : ''}>ذكر</option><option value="f" ${m?.gender === 'f' ? 'selected' : ''}>أنثى</option></select>
  <label>تاريخ أول انخراط</label><input name="join" type="date" value="${m?.joinDate || today()}"><textarea name="notes" rows="2" placeholder="ملاحظات">${esc(m?.notes)}</textarea>
  ${m ? '' : `<h3>الاشتراك الأول</h3>${subFields(today(), true)}`}<div class="row"><button type="button" class="btn sec" id="no">إلغاء</button><button class="btn">حفظ</button></div></form>`, s => {
    if (!m) subBind(s); s.querySelector('#no').onclick = closeSheet;
    s.querySelector('#pb').onclick = () => s.querySelector('#pf').click();
    s.querySelector('#pf').onchange = async e => { if (!e.target.files[0]) return; try { photo = await fileToPhoto(e.target.files[0]); s.querySelector('#pv').outerHTML = `<img class="av" id="pv" src="${photo}">`; } catch { toast('تعذّرت قراءة الصورة'); } };
    s.querySelector('#f').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target);
      const data = { name: f.get('name').trim(), phone: f.get('phone').trim(), birth: f.get('birth') || '', gender: f.get('gender'), joinDate: f.get('join') || today(), notes: f.get('notes').trim(), photo };
      if (m) { col('members').doc(m.id).update(data).catch(fail); closeSheet(); return toast('تم الحفظ'); }
      const x = subRead(f); if (x.months > 0) { const er = subValid(x); if (er) return toast(er); }
      const id = col('members').doc().id; col('members').doc(id).set({ ...data, number: nextNumber(), archived: false, createdAt: Date.now() }).catch(fail);
      if (x.months > 0) addSub(id, x); closeSheet(); toast('تمت إضافة المنخرط'); S.sel = id; S.back = S.view; S.view = 'detail'; render(); };
  });
}

function settingsView() {
  const p = prices(), owner = S.profile?.role === 'owner', pend = Object.values(S.pend).some(Boolean), on = navigator.onLine;
  return { html: `<div class="top"><h1>الإعدادات</h1><span class="sync ${pend || !on ? 'p' : ''}"><i></i>${!on ? 'غير متصل — يعمل محليًا' : pend ? 'جاري المزامنة...' : 'تمت المزامنة سحابيًا'}</span></div>
  <div class="main"><form id="f"><h3>بيانات القاعة</h3><input name="gym" value="${esc(S.gym?.name)}" placeholder="اسم القاعة" ${owner ? '' : 'disabled'}><input name="phone" value="${esc(S.gym?.phone)}" placeholder="الهاتف" dir="ltr" ${owner ? '' : 'disabled'}>
  <h3>الأسعار (دج)</h3><div class="grid">${[1, 3, 6, 12].map(k => `<div><label>${k} ${k > 2 && k < 11 ? 'أشهر' : 'شهر'}</label><input name="p${k}" type="number" min="0" value="${p[k]}" ${owner ? '' : 'disabled'}></div>`).join('')}</div>
  <label>التنبيه قبل انتهاء الاشتراك بـ (أيام)</label><input name="ad" type="number" min="1" max="60" value="${S.gym?.alertDays ?? 5}" ${owner ? '' : 'disabled'}>${owner ? '<button class="btn">حفظ الإعدادات</button>' : '<p class="mu">فقط صاحب القاعة يستطيع تعديل الإعدادات.</p>'}</form>
  <h3>الحساب</h3><div class="kv"><div><span>البريد</span><b dir="ltr">${esc(S.user.email)}</b></div><div><span>الدور</span><b>${owner ? 'صاحب القاعة' : 'موظف استقبال'}</b></div></div>
  <div class="stk"><button class="btn sec" id="bk">💾 نسخة احتياطية (ملف JSON)</button><button class="btn dng" id="lo">تسجيل الخروج</button></div><p class="mu" style="text-align:center">GymTrack 1.0.0</p></div>`,
  bind: () => {
    $('#f').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target), pr = {}; [1, 3, 6, 12].forEach(k => pr[k] = num(f.get('p' + k)));
      db.doc('gyms/' + S.gid).update({ name: f.get('gym').trim(), phone: f.get('phone').trim(), prices: pr, alertDays: Math.max(1, num(f.get('ad')) || 5) }).catch(fail); toast('تم حفظ الإعدادات'); };
    $('#bk').onclick = () => { const b = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), gym: S.gym, members: S.members, subs: S.subs, pays: S.pays })], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `gymtrack-backup-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); };
    $('#lo').onclick = () => auth.signOut();
  } };
}
})();
