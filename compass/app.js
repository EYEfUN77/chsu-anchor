{
const EXAMPLES = [['여비', '울산에서 부산으로 당일 출장을 가면 여비를 얼마나 받을 수 있나요?'], ['사업비', '앵커 사업비로 외부 강사에게 특강료를 주려고 합니다. 한도와 필요한 증빙을 알려 주세요.'], ['교원 복무', '다른 기관에서 강의 요청을 받았습니다. 출강하려면 어떤 절차를 거쳐야 하나요?'], ['개인정보·AI', '학생 상담 내용을 생성형 AI에 넣어 요약해도 되나요?']];
const VERDICT = { '가능': 'v-ok', '조건부 가능': 'v-mid', '불가': 'v-no', '규정에 없음': 'v-etc', '추가 정보 필요': 'v-etc', '안내': 'v-etc' };
const TAG = { '현행': 'ok', '확인 필요': 'mid', '개정·제정 예고': 'mid', '안·초안': 'mid', '이전판': 'no', '폐지': 'no' };
const NOW = new Set(['현행', '확인 필요']);

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tag = s => `<span class="tag ${TAG[s] || ''}">${esc(s)}</span>`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const list = a => (Array.isArray(a) ? a : a ? [a] : []).map(String).filter(s => s.trim());

const sq = s => String(s ?? '').replace(/\s+/g, '').toLowerCase();
let role = '', key = sessionStorage.getItem('reg-key') || '', docs = [], built = '', aiOn = true, folder = ''; // role: '' | 'user' | 'admin'. 판단은 서버가 하고 여기 값은 화면을 고르는 데만 쓴다
let turns = [], threadId = null, busy = null, shelf = null, focusChunk = null;
let dev = localStorage.getItem('reg-dev'); if (!dev) { dev = crypto.randomUUID() + '-' + crypto.randomUUID().slice(0, 8); localStorage.setItem('reg-dev', dev); }

/* ---------- 서버와 주고받기 ---------- */
async function api(a, q, signal) {
  if (!API_URL) throw Error('서버가 아직 연결되지 않았습니다.');
  let r; const limit = AbortSignal.timeout(a === 'answer' ? 375000 : a === 'plan' || a === 'testAi' ? 220000 : 120000);
  try { r = await (await fetch(API_URL, { method: 'POST', body: JSON.stringify({ ...q, a, key }), signal: signal ? AbortSignal.any([signal, limit]) : limit, credentials: 'omit' })).json(); }
  catch (e) { if (signal?.aborted) throw e; if (limit.aborted) throw Error('서버의 답이 너무 늦어 멈췄습니다. 잠시 뒤 다시 시도해 주세요.'); throw Error('서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.'); }
  if (r.err) { if (['login', 'admin'].includes(r.code) && role) { leave(); route(); } throw Object.assign(Error(r.err), { code: r.code }); }
  return r;
}
globalThis.api = api;
function leave() { shelf = null; role = key = folder = ''; docs = []; aiOn = true; read.clear(); sessionStorage.removeItem('reg-key'); ready(); drawTurns(); }
async function enter(r) {
  key = r.key || key; sessionStorage.setItem('reg-key', key);
  const x = await api('docs'), f = r.role === 'admin' ? (await api('state')).folder : '';
  docs = x.docs; built = x.built; aiOn = x.ai; folder = /^https:\/\//.test(f) ? f : ''; role = r.role; fillCats(); ready(); drawTurns(); if (location.hash === '#login') history.replaceState(null, '', '#ask'); route();
}
const say = html => { $('load').hidden = false; $('load').innerHTML = html; };
async function start() {
  document.body.classList.add('guest'); if (key) document.body.classList.add('shut');
  if (!key) { ready(); route(); try { const h = await api('hello'); if (!role && !key) { aiOn = h.ai; ready(); } } catch {} return; }
  for (const n of ['ask', 'find', 'doc', 'src', 'log', 'data', 'origin', 'admin']) $('v-' + n).hidden = n !== 'ask';
  say('<span class="work">접속을 확인하는 중입니다.</span>');
  try { const h = await api('hello'); if (h.role) return await enter(h); leave(); } catch { leave(); }
  route();
}
const showBox = id => `<label class="row sub" style="margin-top:8px;font-weight:400"><input type="checkbox" data-show="${id}" style="width:20px;min-height:20px;margin:0"> 입력한 코드 보기</label>`;
document.addEventListener('change', e => { const s = e.target.dataset?.show; if (s) $(s).type = e.target.checked ? 'text' : 'password'; });
// 폼 하나를 보낸다. 보내는 동안 단추를 막고, 잘못되면 이유를 보여 준다
function wire(form, msg, run) {
  $(form).onsubmit = async e => { e.preventDefault(); const b = e.target.querySelector('.main'), m = $(msg); b.disabled = true; m.className = 'sub'; m.textContent = '확인하는 중입니다.';
    try { await run(); } catch (x) { if (m.isConnected) { m.className = 'fail'; m.textContent = x.message; } } b.disabled = false; };
}

/* ---------- 접속 코드 ---------- */
function drawLogin() {
  if ($('loginform')) { $('load').hidden = false; return; }
  say(`<form id="loginform"><label for="passcode"><strong>접속 코드</strong></label><p class="sub">관리자에게 받은 코드를 넣으면 규정 찾기와 문의 기록까지 쓸 수 있습니다. 문의하기와 자료 현황은 코드 없이도 됩니다.</p>
    <div class="row"><input id="passcode" type="password" autocomplete="off" style="max-width:320px"><button class="main">열기</button></div>${showBox('passcode')}<p id="loginmsg" class="sub" role="alert"></p></form>
    <p class="sub" style="margin:0">코드를 잊으셨으면 관리자에게 새 코드를 받으세요. 관리자는 <a href="#admin">관리자 메뉴</a>로 들어오세요.</p>`);
  wire('loginform', 'loginmsg', async () => { const code = $('passcode').value; if (!code) throw Error('코드를 넣어 주세요.'); const r = await api('login', { code, dev }); if (r.need) { location.hash = 'admin'; $('load').innerHTML = ''; route(); drawPin($('adminout'), 'login'); } else { await enter(r); } });
}
function drawGate(out) {
  Viewer.stop(); $('originout').innerHTML = $('adminout').innerHTML = $('srcout').innerHTML = '';
  $('load').hidden = true;
  out.innerHTML = `<form class="card" id="gateform"><label for="gatecode"><strong>관리자 접속 코드</strong></label><p class="sub">관리자만 열 수 있습니다. 규정을 볼 때 쓰는 접속 코드로는 열리지 않습니다.</p>
    <div class="row"><input id="gatecode" type="password" autocomplete="off" style="max-width:320px"><button class="main">확인</button></div>${showBox('gatecode')}<p id="gatemsg" role="alert"></p>
    <button type="button" id="forgot">접속 코드 초기화</button></form>`;
  wire('gateform', 'gatemsg', async () => { const code = $('gatecode').value; if (!code) throw Error('코드를 넣어 주세요.'); const r = await api('login', { code, dev, admin: 1 }); if (r.need) drawPin(out, 'login'); else await enter(r); });
  $('forgot').onclick = () => {
    out.innerHTML = `<form class="card" id="sendform"><h3 style="margin-top:0">접속 코드 초기화</h3><p>등록된 관리자 메일로 확인 번호 6자리를 보냅니다. 번호를 넣으면 새 관리자 접속 코드를 정할 수 있습니다.</p>
      <div class="row"><button class="main">확인 번호 보내기</button><button type="button" id="gateback">돌아가기</button></div><p id="sendmsg" role="status"></p></form>`;
    $('gateback').onclick = () => drawGate(out);
    wire('sendform', 'sendmsg', async () => { await api('forgot', { dev }); drawPin(out, 'reset'); });
  };
}
function drawPin(out, why) {
  out.innerHTML = `<form class="card" id="pinform"><h3 style="margin-top:0">메일로 확인하기</h3><p>${why === 'login' ? '처음 쓰는 기기라 등록된 관리자 메일로 확인 번호를 보냈습니다. 한 번 확인한 기기에서는 다시 묻지 않습니다.' : '등록된 관리자 메일로 확인 번호를 보냈습니다.'} 10분 안에 넣어 주세요.</p>
    <div class="fields"><label>확인 번호<input id="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label>${why === 'reset' ? `<label>새 관리자 접속 코드<input id="pincode" type="password" autocomplete="new-password"></label></div>${showBox('pincode')}<p class="sub">6자 이상, 글자와 숫자를 섞어 주세요. 이전 코드는 더 쓸 수 없습니다.</p>` : '</div>'}
    <div class="row" style="margin-top:14px"><button class="main">확인</button><button type="button" id="gateback">돌아가기</button></div><p id="pinmsg" role="alert"></p></form>`;
  $('gateback').onclick = () => drawGate(out); $('pin').focus();
  wire('pinform', 'pinmsg', async () => enter(await api(why === 'login' ? 'verify' : 'reset', { dev, pin: $('pin').value, code: $('pincode')?.value })));
}

/* ---------- 원본 규정 확인 ---------- */
const srcLink = id => `<a class="btn small" href="#src-${esc(id)}">원본 보기</a>`;
async function drawSource(id) {
  const out = $('srcout'); if (role !== 'admin') return drawGate(out);
  const d = docs.find(x => x.id === id); if (!d) { out.innerHTML = '<p class="card">없는 규정입니다.</p>'; return; }
  out.innerHTML = `<button type="button" id="srcback">뒤로</button><h2 style="margin-top:14px">${esc(d.n)}</h2><p class="sub" id="srcname"></p>
    <div id="srcmsg" role="status"><span class="work">원본을 찾는 중입니다.</span></div><div id="srcpages"></div><p class="sub" id="srcwhere"></p>`;
  $('srcback').onclick = () => history.length > 1 ? history.back() : (location.hash = 'origin');
  const say = (text, cls) => { const m = $('srcmsg'); if (m) { m.className = cls || 'sub'; m.textContent = text; } };
  try {
    const f = await api('origin', { id }); if (location.hash !== '#src-' + id || !$('srcname')) return;
    $('srcname').textContent = f.path.split('/').pop();
    $('srcwhere').innerHTML = `위치: ${esc(f.path.replace(/\(그룹웨어\)/g, ''))} <a href="${esc(/^https:\/\//.test(f.url) ? f.url : folder)}" target="_blank" rel="noopener">구글 드라이브에서 열기</a>`;
    Viewer.open($('srcpages'), say, id, f.path, f.size);
  } catch (e) { say(e.message, 'fail'); }
}
function drawOrigin() {
  const out = $('originout'); if (role !== 'admin') return drawGate(out);
  out.innerHTML = `<div class="card"><div class="row"><a class="btn" href="${esc(folder)}" target="_blank" rel="noopener">구글 드라이브 원본 폴더 열기</a></div>
    <label for="originq" style="display:block;margin-top:16px">규정 이름으로 찾기</label><input id="originq" type="search" style="margin-top:6px"></div><p class="sub" id="origincount" role="status"></p><div id="originlist"></div>`;
  const list = () => {
    const q = sq($('originq').value), hit = docs.filter(d => !q || sq(d.n).includes(q));
    $('origincount').textContent = `${hit.length}개${hit.length > 60 ? ' 가운데 60개를 보여 줍니다. 이름을 넣어 좁혀 주세요.' : ''}`;
    $('originlist').innerHTML = hit.slice(0, 60).map(d => `<div class="src"><div><strong>${src(d)}${esc(d.n)}</strong>${tag(d.s)}</div>${srcLink(d.id)}</div>`).join('');
  };
  $('originq').oninput = list; list();
}
// 로그아웃: 서버의 접속을 끊고 화면을 새로 열어 답변, 원본, 쓰던 글을 모두 지운다. 서버가 늦어도 3초 뒤에는 나간다
document.addEventListener('click', async e => {
  if (e.target.id !== 'signout') return;
  e.target.disabled = true; e.target.textContent = '나가는 중';
  const gone = api('out', {}).catch(() => {}); sessionStorage.removeItem('reg-key');
  await Promise.race([gone, new Promise(r => setTimeout(r, 3000))]);
  sessionStorage.removeItem('reg-key'); document.querySelectorAll('input,textarea').forEach(x => { x.value = ''; });
  history.replaceState(null, '', location.pathname); location.reload();
});

/* ---------- 관리자 메뉴 ---------- */
async function drawAdmin(S, note) {
  const out = $('adminout'); if (role !== 'admin') return drawGate(out);
  if (!S) { out.innerHTML = '<p class="card"><span class="work">설정을 불러오는 중입니다.</span></p>'; try { S = await api('state'); } catch (e) { if (role) out.innerHTML = `<p class="card">${esc(e.message)}</p>`; return; } if (location.hash !== '#admin') return; }
  if (S.key) { key = S.key; sessionStorage.setItem('reg-key', key); } aiOn = !!(S.ai || S.claude); ready();
  const A = S.ai || { kind: 'gemini', model: 'gemini-3.8-flash', url: '', id: '' };
  out.innerHTML = `${note ? `<p class="note" role="status" style="background:var(--okb);color:var(--ok)">${esc(note)}</p>` : ''}
  <div class="card"><h3 style="margin-top:0">원본 보기</h3><p>규정마다 원본을 열려면 <a href="#origin">원본 규정 확인</a>에서 이름으로 찾으세요.</p><div class="row"><a class="btn" href="${esc(folder)}" target="_blank" rel="noopener">구글 드라이브 원본 폴더 열기</a></div></div>
  <form class="card" id="setcode"><h3 style="margin-top:0">다른 분께 알려 주는 접속 코드</h3><p>${S.user ? `접속 코드를 쓰고 있습니다. ${esc(S.user)}에 정했습니다.` : '접속 코드가 없습니다. 지금은 관리자만 규정 찾기와 문의 기록을 쓸 수 있습니다.'}</p>
    <p class="sub">규정 찾기와 문의 기록을 여는 코드입니다. 문의하기와 자료 현황은 코드가 없어도 열립니다. 이 코드로는 관리자 메뉴와 원본 규정 확인이 열리지 않습니다. 코드를 바꾸면 쓰던 분도 새 코드를 넣어야 합니다.</p>
    <label for="newpass">새 접속 코드</label><div class="row" style="margin-top:6px"><input id="newpass" type="password" autocomplete="new-password" style="max-width:320px"><button class="main">${S.user ? '코드 바꾸기' : '코드 정하기'}</button>${S.user ? '<button type="button" id="nocode">코드 없애기</button>' : ''}</div>${showBox('newpass')}<p class="sub">6자 이상, 글자와 숫자를 섞어 주세요. 코드는 다시 볼 수 없으니 따로 적어 두세요.</p><p id="setmsg" role="status"></p></form>
  <form class="card" id="setgate"><h3 style="margin-top:0">관리자 접속 코드</h3><p>관리자 메뉴와 원본 규정 확인을 여는 코드입니다. ${esc(S.admin)}에 정했습니다. 메일로 확인한 기기 ${S.dev}대에서 쓰고 있습니다.</p>
    <label for="newgate">새 관리자 접속 코드</label><div class="row" style="margin-top:6px"><input id="newgate" type="password" autocomplete="new-password" style="max-width:320px"><button class="main">코드 바꾸기</button>${S.dev > 1 ? '<button type="button" id="others">다른 기기 모두 끊기</button>' : ''}</div>${showBox('newgate')}<p id="setgatemsg" role="status"></p></form>
  <form class="card" id="setai"><h3 style="margin-top:0">${S.claude ? '다른 분께 답하는 AI' : 'AI 연결'}</h3><p>${S.ai ? `${S.ai.kind === 'gemini' ? '구글 AI' : '연구실 AI'}(${esc(S.ai.model)})를 쓰고 있습니다. ${esc(S.ai.date)}에 연결했습니다.` : 'AI가 연결되지 않았습니다. 규정 찾기는 쓸 수 있지만 문의하기는 쓸 수 없습니다.'}</p><p class="sub">구글의 모델이 붐벼 답하지 않으면 다른 구글 모델이 대신 답합니다.</p>
    <div class="fields"><label>쓸 AI<select id="aikind"><option value="gemini">구글 AI (Gemini)</option><option value="openai">연구실 AI (OpenAI 형식 주소)</option></select></label>
    <label>모델 이름<input id="aimodel" value="${esc(A.model)}" autocomplete="off"></label>
    <label data-lab>주소<input id="aiurl" value="${esc(A.url)}" placeholder="https://로 시작하고 /v1로 끝나는 주소" autocomplete="off"></label>
    <label>열쇠(API 키)<input id="aikey" type="password" autocomplete="off" placeholder="${S.ai?.key ? '저장되어 있습니다. 바꿀 때만 넣으세요' : ''}"></label>
    <label data-lab>Cloudflare Access 아이디(쓸 때만)<input id="aiid" value="${esc(A.id)}" autocomplete="off"></label><label data-lab>Cloudflare Access 비밀 값(쓸 때만)<input id="aisecret" type="password" autocomplete="off"></label></div>
    <p class="sub" style="margin-top:10px">열쇠는 서버에만 저장되고 이 화면에 다시 나오지 않습니다.</p><div class="row"><button class="main">저장하고 연결 확인</button></div><p id="aimsg" role="status"></p></form>
  <form class="card" id="setclaude"><h3 style="margin-top:0">관리자에게 답하는 AI (클로드)</h3><p>${S.claude ? `관리자로 접속하면 클로드(${esc(S.claude.model)})가 답합니다. ${esc(S.claude.date)}에 연결했습니다.` : '연결하지 않았습니다. 지금은 관리자에게도 위의 AI가 답합니다.'}</p>
    <p class="sub">접속 코드로 들어온 다른 분에게는 쓰이지 않습니다. 쓴 만큼 요금이 나오며, 답변마다 어림한 사용료를 보여 줍니다.</p>
    <div class="fields"><label>모델 이름<input id="clmodel" value="${esc(S.claude?.model || 'claude-opus-5-6')}" autocomplete="off"></label><label>클로드 열쇠(API 키)<input id="clkey" type="password" autocomplete="off" placeholder="${S.claude ? '저장되어 있습니다. 바꿀 때만 넣으세요' : 'sk-ant-로 시작합니다'}"></label></div>
    <div class="row" style="margin-top:10px"><button class="main">저장하고 연결 확인</button>${S.claude ? '<button type="button" id="noclaude">클로드 연결 끊기</button>' : ''}</div><p id="clmsg" role="status"></p></form>
  <form class="card" id="setlimit"><h3 style="margin-top:0">하루 문의 수</h3><p>오늘 로그인한 분이 ${S.used}건, 로그인하지 않은 분이 ${S.guestUsed}건을 썼습니다. 따로 세므로 한쪽을 다 써도 다른 쪽은 계속 쓸 수 있습니다.</p><div class="fields"><label>로그인한 분<input id="limit" type="number" min="0" max="5000" value="${S.limit}"></label><label>로그인하지 않은 분<input id="glimit" type="number" min="0" max="5000" value="${S.guest}"></label></div><p class="sub" style="margin-top:10px">로그인하지 않은 분을 0으로 하면 로그인해야만 물을 수 있습니다.</p><div class="row"><button class="main">저장</button></div><p id="limitmsg" role="status"></p></form>`;
  const kind = () => { const lab = $('aikind').value === 'openai'; for (const l of out.querySelectorAll('[data-lab]')) l.hidden = !lab; };
  $('aikind').value = A.kind; kind(); $('aikind').onchange = () => { kind(); $('aimodel').value = $('aikind').value === A.kind ? A.model : $('aikind').value === 'gemini' ? 'gemini-3.8-flash' : ''; };
  wire('setcode', 'setmsg', async () => drawAdmin(await api('setUser', { code: $('newpass').value }), '접속 코드를 저장했습니다.'));
  wire('setgate', 'setgatemsg', async () => drawAdmin(await api('setAdmin', { code: $('newgate').value }), '관리자 접속 코드를 바꾸었습니다.'));
  wire('setlimit', 'limitmsg', async () => drawAdmin(await api('setLimit', { n: $('limit').value, g: $('glimit').value }), '하루 문의 수를 저장했습니다.'));
  wire('setai', 'aimsg', async () => { const s = await api('setAi', { kind: $('aikind').value, model: $('aimodel').value, url: $('aiurl').value, token: $('aikey').value, id: $('aiid').value, secret: $('aisecret').value }); aiOn = true; ready(); $('aimsg').textContent = '저장했습니다. 연결을 확인하는 중입니다.'; const t = await api('testAi'); drawAdmin(s, `AI를 연결했습니다. 시험 답변까지 ${(t.ms / 1000).toFixed(1)}초 걸렸습니다.${t.by.model !== t.by.first ? ` ${t.by.first} 모델이 붐벼 ${t.by.model} 모델이 답했습니다.` : ''}`); });
  wire('setclaude', 'clmsg', async () => { const s = await api('setClaude', { model: $('clmodel').value, token: $('clkey').value }); aiOn = true; ready(); $('clmsg').textContent = '저장했습니다. 연결을 확인하는 중입니다.'; const t = await api('testAi', { who: 'claude' }); drawAdmin(s, `클로드를 연결했습니다. 시험 답변까지 ${(t.ms / 1000).toFixed(1)}초 걸렸습니다.`); });
  const twice = (id, run) => { if ($(id)) $(id).onclick = async e => { if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = '한 번 더 눌러 주세요'; return; } try { await run(); } catch (x) { $('setmsg').textContent = x.message; } }; };
  twice('noclaude', async () => drawAdmin(await api('setClaude', { off: 1 }), '클로드 연결을 끊었습니다.')); twice('nocode', async () => drawAdmin(await api('setUser', { off: 1 }), '접속 코드를 없앴습니다.')); twice('others', async () => drawAdmin(await api('forget', { dev }), '다른 기기의 접속을 끊었습니다.'));
}
function ready() { $('go').disabled = $('topform').querySelector('.main').disabled = !aiOn || !!busy; $('noai').hidden = aiOn; }

/* ---------- 문의 ---------- */
const past = () => turns.filter(t => t.a).slice(-4).map(t => ({ q: t.q, a: `[${t.a.verdict}] ${t.a.summary}\n근거: ${t.a.basis.map(b => `${b.doc} ${b.label}`).join('; ')}` }));
async function ask(q) {
  const stop = new AbortController(), before = past(), turn = { q, at: Date.now(), stage: '관련 규정을 고르고 있습니다.' };
  busy = stop; turns.push(turn); drawTurns(); ready();
  try {
    const p = await api('plan', { q, past: before }, stop.signal);
    turn.stage = '조문을 읽고 답을 쓰고 있습니다. 1~2분 걸릴 수 있습니다.'; drawTurns();
    const r = await api('answer', { q, past: before, docs: p.docs, searches: p.searches, t: p.t }, stop.signal); turn.a = r.a;
    if (r.by) turn.by = { ...r.by, usd: r.by.usd == null ? null : r.by.usd + (p.by?.usd || 0) };
    delete turn.stage; if (turns.includes(turn) && role) saveThread();
  } catch (e) { delete turn.stage; turn.err = stop.signal.aborted ? '확인을 멈췄습니다.' : e.message; }
  if (busy === stop) busy = null; drawTurns(); ready();
}

const src = d => d?.g ? `<span class="gtag">[${esc(d.g)}]</span> ` : '';
const origin = b => b.tag ? { g: b.tag, w: b.where } : docs.find(d => d.id === b.docId); // 예전 기록에는 구분이 없어 목록에서 찾는다
const block = (t, a, o) => a?.length ? `<h3>${t}</h3><${o || 'ul'}>${a.map(x => `<li>${esc(x)}</li>`).join('')}</${o || 'ul'}>` : '';
function answerHTML(a) {
  return `<span class="verdict ${VERDICT[a.verdict]}">${esc(a.verdict)}</span><p class="sum">${esc(a.summary)}</p>
  ${a.notes.map(n => `<p class="note">${esc(n)}</p>`).join('')}
  ${a.basis.length ? `<h3>근거</h3>${a.basis.map(b => `<div class="basis"><b>${src(origin(b))}${esc(b.doc)}</b>${origin(b)?.w ? `<span class="where">위치: ${esc(origin(b).w)}</span>` : ''}${b.label ? `${esc(b.label)}${b.clause ? ` ${esc(b.clause)}` : ''} ` : ''}
    <span class="row" style="margin-top:4px">${b.state ? tag(b.state) : ''}${b.ok ? '<span class="tag ok">원문 일치</span>' + (b.fixed ? '<span class="sub">AI가 다르게 옮긴 번호나 문장 끝을 원문대로 바로잡음</span>' : '') : '<span class="tag no">원문과 다름, 확인 필요</span>'}${b.ocr ? '<span class="tag mid">스캔 문서, 숫자 확인</span>' : ''}${b.date ? `<span class="sub">기준일 ${esc(b.date)}</span>` : ''}</span>
    <blockquote>${esc(b.quote)}</blockquote><p>${esc(b.point)}</p>${b.docId ? `<button type="button" class="link" data-doc="${esc(b.docId)}" data-chunk="${esc(b.chunk)}">조문 전체 보기${role ? '' : ' (접속 코드 필요)'}</button>` : ''}</div>`).join('')}` : ''}
  ${block('절차', a.steps, 'ol')}${block('필요한 증빙', a.documents)}${block('주의할 점', a.cautions)}${block('다른 방법', a.alternatives)}${block('더 알려 주시면 정확해집니다', a.ask)}
  ${a.department ? `<h3>문의할 곳</h3><p>${esc(a.department)}</p>` : ''}`;
}
const byLine = b => b ? `<p class="sub" style="margin-top:14px">${b.kind === 'claude' ? '클로드' : b.kind === 'gemini' ? '구글 AI' : '연구실 AI'}(${esc(b.model)})가 답했습니다.${b.model !== b.first ? ` ${esc(b.first)} 모델이 답하지 못해 대신 답했습니다.` : ''}${b.usd != null ? ` 사용료는 약 ${b.usd.toFixed(2)}달러입니다.` : ''}</p>` : '';
function drawTurns() {
  $('turns').innerHTML = turns.map((t, i) => `<article class="card"><p class="q">${esc(t.q)}</p>${t.a ? answerHTML(t.a) + byLine(t.by) + `<div class="row" style="margin-top:14px"><button type="button" data-copy="${i}">답변 복사</button></div>`
    : t.err ? `<p class="note">${esc(t.err)}</p><button type="button" data-retry="${i}">다시 시도</button>`
    : `<div class="row end" style="margin:0"><span class="work">${esc(t.stage)}</span><button type="button" data-stop>멈추기</button></div>`}</article>`).join('');
  const on = turns.length > 0;
  $('v-ask').classList.toggle('on', on); $('examples').hidden = on; $('fresh').hidden = !on; $('qlabel').textContent = on ? '이어서 묻기' : '문의 내용';
  $('topform').hidden = !on; $('undo').hidden = on || !shelf;
}
const plain = t => { const a = t.a, sec = (h, l) => l.length ? `\n\n[${h}]\n${l.map(x => `- ${x}`).join('\n')}` : ''; return `질문: ${t.q}\n판정: ${a.verdict}\n${a.summary}${sec('확인', a.notes)}${sec('근거', a.basis.map(b => `${origin(b)?.g ? `[${origin(b).g}] ` : ''}${b.doc} ${b.label}${b.clause ? ` ${b.clause}` : ''} (${origin(b)?.w ? `위치: ${origin(b).w}, ` : ''}${b.state || '출처 불명'}${b.ok ? '' : ', 원문 대조 안 됨'}): "${b.quote}"`))}${sec('절차', a.steps)}${sec('증빙', a.documents)}${sec('주의', a.cautions)}${sec('다른 방법', a.alternatives)}${a.department ? `\n\n문의할 곳: ${a.department}` : ''}`; };

$('turns').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.doc) openDoc(b.dataset.doc, b.dataset.chunk);
  else if ('stop' in b.dataset) busy?.abort();
  else if (b.dataset.retry && !busy) { const [t] = turns.splice(+b.dataset.retry, 1); ask(t.q); }
  else if (b.dataset.copy) { try { await navigator.clipboard.writeText(plain(turns[+b.dataset.copy])); b.textContent = '복사했습니다'; } catch { b.textContent = '복사하지 못했습니다'; } }
});
function send(field, msg) {
  const q = $(field).value.trim(); $(msg).hidden = true;
  if (!q) return $(field).focus();
  if (!aiOn || busy) return;
  const pii = /\d{6}\s*-\s*[1-8]\d{6}/.test(q) ? '주민등록번호' : /01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/.test(q) ? '휴대전화 번호' : /[\w.+-]+@[\w-]+\.\w/.test(q) ? '이메일 주소' : '';
  if (pii) { $(msg).hidden = false; $(msg).textContent = `${pii}로 보이는 내용이 있어 보내지 않았습니다. 지우고 다시 눌러 주세요.`; return; }
  shelf = null; $(field).value = ''; $(field).dispatchEvent(new Event('input', { bubbles: true })); ask(q);
  if (field === 'topq') $('turns').lastElementChild?.scrollIntoView({ block: 'start' });
}
$('askform').addEventListener('submit', e => { e.preventDefault(); send('question', 'piimsg'); });
$('topform').addEventListener('submit', e => { e.preventDefault(); if (!$('topq').value.trim() && $('question').value.trim()) send('question', 'toppii'); else send('topq', 'toppii'); });
$('question').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('askform').requestSubmit(); });
// 새 문의: 답을 쓰는 중이면 멈추고 화면을 비운다. 방금 내용은 다음 문의 전까지 되돌릴 수 있다
function fresh() {
  if (turns.length) { busy?.abort(); busy = null; shelf = { turns, threadId }; turns = []; threadId = null; for (const f of ['question', 'topq']) { $(f).value = ''; $(f).dispatchEvent(new Event('input', { bubbles: true })); } for (const m of ['piimsg', 'toppii']) $(m).hidden = true; }
  drawTurns(); ready(); scrollTo(0, 0); $('question').focus({ preventScroll: true });
}
document.querySelectorAll('[data-fresh]').forEach(b => b.onclick = fresh);
document.querySelector('nav a[href="#ask"]').addEventListener('click', fresh);
$('undo').onclick = () => { if (!shelf) return; ({ turns, threadId } = shelf); shelf = null; drawTurns(); scrollTo(0, 0); };
document.querySelector('.eg').innerHTML = EXAMPLES.map(([k, x]) => `<button type="button" data-q="${esc(x)}"><small>${esc(k)}</small>${esc(x)}<svg class="ar" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16M13 5l7 7-7 7"/></svg></button>`).join('');
document.querySelector('.eg').onclick = e => { const b = e.target.closest('button'); if (b) { $('question').value = b.dataset.q; $('question').dispatchEvent(new Event('input', { bubbles: true })); $('question').focus(); } };

/* ---------- 규정 찾기 ---------- */
let page = 20;
const mode = d => ({ now: NOW.has(d.s), only: d.s === '현행', all: true })[$('findstate').value];
function fillCats() { const s = $('findcat'), v = s.value; s.length = 1; for (const c of [...new Set(docs.map(d => d.c))].sort()) s.add(new Option(c.slice(3), c)); s.value = v; }
function snip(text, terms) {
  // 띄어쓰기가 달라도 찾은 자리를 표시한다.
  const res = terms.map(t => [...t].map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'));
  const re = new RegExp(res.join('|'), 'gi'), m = re.exec(text), from = Math.max(0, (m?.index ?? 0) - 50), cut = text.slice(from, from + 190);
  let out = '', p = 0; re.lastIndex = 0;
  for (const x of cut.matchAll(re)) { out += esc(cut.slice(p, x.index)) + `<mark>${esc(x[0])}</mark>`; p = x.index + x[0].length; }
  return (from ? '… ' : '') + out + esc(cut.slice(p)) + (from + 190 < text.length ? ' …' : '');
}
let turn = 0;
async function find() {
  const my = ++turn; if (!role) return;
  const q = $('findq').value.trim(), cat = $('findcat').value, key = sq(q);
  const named = docs.filter(d => mode(d) && (!cat || d.c === cat) && (!key || sq(d.n).includes(key)));
  const row = d => `<button class="item" data-doc="${esc(d.id)}"><strong>${src(d)}${esc(d.n)}</strong>${tag(d.s)} <span class="sub">${esc(d.c.slice(3))}${d.d ? `, 기준일 ${esc(d.d)}` : ''}</span></button>`;
  let html = named.slice(0, key ? 8 : page).map(row).join('');
  if (key.length < 2) { if (named.length > (key ? 8 : page) && !key) html += '<p><button type="button" data-more>더 보기</button></p>'; $('findn').textContent = `규정 ${named.length}건`; $('findout').innerHTML = html; return; }
  const head = named.length ? `<h3>규정 이름</h3>${html}` : '';
  $('findn').innerHTML = `<span class="work">이름이 맞는 규정 ${named.length}건. 본문에서 찾는 중입니다.</span>`; $('findout').innerHTML = head;
  let r; try { r = await api('find', { q, cat, state: $('findstate').value, limit: Math.min(80, page) }); } catch (e) { if (my === turn) $('findn').textContent = e.message; return; }
  if (my !== turn) return;
  const n = r.hits.length, full = n >= Math.min(80, page);
  $('findn').textContent = `이름이 맞는 규정 ${named.length}건, 본문에서 찾은 조문 ${n}${full ? '개 이상' : '개'}`;
  html = head + (n ? `<h3>본문</h3>${r.hits.map(h => { const d = docs.find(x => x.id === h.id); return `<button class="item" data-doc="${esc(h.id)}" data-chunk="${h.i}"><strong>${src(d)}${esc(d.n)}</strong>${tag(d.s)} ${esc(h.label)}<span class="snip">${snip(h.text, r.terms)}</span></button>`; }).join('')}` : '');
  if (full && page < 80) html += '<p><button type="button" data-more>더 보기</button></p>';
  $('findout').innerHTML = html || '<p class="card">찾은 내용이 없습니다. 낱말을 줄이거나 상태를 "이전판·폐지 포함"으로 바꿔 보세요.</p>';
}
let wait; const again = () => { page = 20; find(); };
$('findq').addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(again, 700); });
$('findcat').onchange = $('findstate').onchange = again;
$('findout').onclick = e => { const b = e.target.closest('button'); if (!b) return; if ('more' in b.dataset) { page += 20; find(); } else openDoc(b.dataset.doc, b.dataset.chunk); };

/* ---------- 규정 전문 ---------- */
function openDoc(id, chunk) { focusChunk = /^\d+$/.test(chunk ?? '') ? +chunk : null; if (location.hash === '#doc-' + id) route(); else location.hash = 'doc-' + id; }
const read = new Map(); // 한 번 읽은 전문은 화면을 닫을 때까지 다시 받지 않는다
async function drawDoc(id) {
  const d = docs.find(x => x.id === id), out = $('docout'), at = focusChunk;
  if (!d) { out.innerHTML = '<p class="card">없는 규정입니다.</p>'; return; }
  out.innerHTML = `<button type="button" id="back">뒤로</button><h2 style="margin-top:14px">${src(d)}${esc(d.n)}</h2>${d.w ? `<p class="where">위치: ${esc(d.w)}</p>` : ''}<p>${tag(d.s)} ${esc(d.org)}, ${esc(d.k)}${d.d ? `, 기준일 ${esc(d.d)} (${esc(d.db)})` : ', 기준일 확인 못 함'}</p>
  ${d.m ? `<p>${esc(d.m)}</p>` : ''}<div class="adminbox"><span class="tag no">관리자 전용</span> ${role === 'admin' ? srcLink(id) : '<a href="#origin">원본 규정 확인</a>'}</div>${d.ocr ? '<p class="note">스캔 문서를 글자로 바꾼 것이라 틀린 글자가 있을 수 있습니다. 금액과 날짜는 원본에서 확인하세요.</p>' : ''}
  <div class="card" id="doctext">${d.z ? '<span class="work">본문을 불러오는 중입니다.</span>' : '글자로 옮긴 본문이 없습니다. 원본 파일을 확인하세요.'}</div>`;
  $('back').onclick = () => history.length > 1 ? history.back() : (location.hash = 'find'); scrollTo(0, 0);
  if (!d.z) return; const box = $('doctext');
  try { if (!read.has(id)) read.set(id, (await api('doc', { id })).chunks); } catch (e) { box.textContent = e.message; return; }
  if (!box.isConnected) return;
  box.innerHTML = read.get(id).map(c => `<div class="art${c.i === at ? ' hit' : ''}" id="a${c.i}">${c.label ? `<h4>${esc(c.label)}</h4>` : ''}<div>${esc(c.text)}</div></div>`).join('');
  if (at != null) requestAnimationFrame(() => $('a' + at)?.scrollIntoView({ block: 'start' }));
}

/* ---------- 문의 기록 ---------- */
// 기록은 서버로 보내지 않고 이 브라우저에만 둔다
const LOG = 'reg-log', logs = () => { try { return JSON.parse(localStorage.getItem(LOG)) || []; } catch { return []; } };
function keep(l) { localStorage.setItem(LOG, JSON.stringify(l.slice(0, 100))); }
function saveThread() {
  threadId ||= 'q' + Date.now().toString(36);
  try { keep([{ id: threadId, at: Date.now(), turns: turns.filter(t => t.a).slice(-10) }, ...logs().filter(l => l.id !== threadId)]); }
  catch { turns.at(-1).a.notes.push('이 문답을 기록에 저장하지 못했습니다. 필요하면 답변을 복사해 두세요.'); }
}
function drawLog() {
  const all = logs();
  $('logout').innerHTML = !all.length ? '<p class="card">아직 문의한 내용이 없습니다. <a href="#ask">첫 문의하기</a></p>'
    : all.map(l => { const t = l.turns?.[0], z = l.turns?.at(-1); if (!t?.a) return ''; const d = new Date(l.at); return `<div class="card"><strong>${esc(t.q)}</strong><p class="sub" style="margin:4px 0">${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. ${l.turns.length > 1 ? `문답 ${l.turns.length}개` : ''}</p><span class="tag ${{ 'v-ok': 'ok', 'v-mid': 'mid', 'v-no': 'no' }[VERDICT[z.a.verdict]] || ''}">${esc(z.a.verdict)}</span>
    <div class="row" style="margin-top:10px"><button type="button" data-open="${esc(l.id)}">다시 보기</button><button type="button" class="link" data-del="${esc(l.id)}">삭제</button></div></div>`; }).join('') + '<p style="margin-top:18px"><button type="button" data-del="*">기록 모두 삭제</button></p>';
}
$('logout').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.open && !busy) { const l = logs().find(x => x.id === b.dataset.open); turns = l.turns; threadId = l.id; drawTurns(); location.hash = 'ask'; }
  else if (b.dataset.del) {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '한 번 더 누르면 삭제됩니다'; return; }
    const id = b.dataset.del; keep(id === '*' ? [] : logs().filter(l => l.id !== id)); if (id === '*' || threadId === id) threadId = null; drawLog();
  }
};

/* ---------- 자료 현황 ---------- */
let info = null;
async function drawData() {
  const out = $('dataout');
  if (!info) {
    out.innerHTML = '<p class="card"><span class="work">자료 현황을 불러오는 중입니다.</span></p>';
    try { info = await api('info'); } catch (e) { out.innerHTML = `<p class="card">${esc(e.message)}</p>`; return; }
  }
  const bars = (m, name, byName) => { const e = Object.entries(m).sort((a, b) => byName ? a[0].localeCompare(b[0]) : b[1] - a[1]), x = Math.max(...e.map(v => v[1])); return e.map(([k, n]) => `<div class="bar"><span>${esc(name(k))}</span><i style="width:${n / x * 100}%"></i><span>${n}</span></div>`).join(''); };
  out.innerHTML = `<p class="sub">${esc(info.built)}에 모은 규정 ${info.n}건입니다. 그 뒤 바뀐 규정은 들어 있지 않습니다.</p>
  <div class="duo"><div class="card"><h3 style="margin-top:0">상태</h3>${bars(info.s, k => k)}<p class="sub" style="margin-top:12px">현행은 그룹웨어 게시본처럼 근거가 있는 것만 표시했습니다. 확인 필요는 시행 여부를 확인하지 못한 자료입니다.</p></div>
  <div class="card"><h3 style="margin-top:0">분류</h3>${bars(info.c, k => k.slice(3), true)}</div></div>
  <div class="card"><h3 style="margin-top:0">알아 두실 점</h3><ul>
  <li>앵커사업: 교육부 운영규정(훈령 제575호)과 집행 지침 5차 개정, 우리 대학 사업비 집행세칙(2026.12.08. 개정)은 확정본을 반영했습니다. 우리 대학의 「앵커사업 운영 규정」만 개정안 상태로 있어, 그 부분은 2025년 「RISE사업 운영 규정」을 기준으로 답합니다.</li>
  <li>스캔 문서라 글자가 틀릴 수 있는 자료 ${info.ocr.length}건: ${info.ocr.map(esc).join(', ')}</li>
  ${info.none.length ? `<li>본문을 글자로 옮기지 못한 자료: ${info.none.map(esc).join(', ')}</li>` : ''}<li>주민등록번호, 휴대전화 번호, 이메일, 계좌번호는 가렸습니다.</li></ul></div>`;
}

/* ---------- 화면 전환 ---------- */
function route() {
  const h = location.hash.slice(1) || 'ask', doc = h.match(/^doc-(R\d+)$/), src = h.match(/^src-(R\d+)$/), v = doc ? 'doc' : src ? 'src' : ['ask', 'find', 'log', 'data', 'origin', 'admin'].includes(h) ? h : 'ask';
  if (v !== 'src') { Viewer.stop(); $('srcout').innerHTML = ''; }
  // 문의하기와 자료 현황은 누구나 연다. 나머지는 서버도 코드 없이는 답하지 않는다
  const login = h === 'login' && !role, shut = !role && (login || !['ask', 'data'].includes(v));
  for (const n of ['ask', 'find', 'doc', 'src', 'log', 'data', 'origin', 'admin']) $('v-' + n).hidden = n !== v;
  for (const a of document.querySelectorAll('nav a')) a.getAttribute('href') === '#' + (login ? 'login' : doc ? 'find' : src ? 'origin' : v) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  document.body.classList.toggle('shut', shut); document.body.classList.toggle('guest', !role);
  if (shut && !['origin', 'admin', 'src'].includes(v)) { drawLogin(); scrollTo(0, 0); return; }
  $('load').hidden = true;
  if (v === 'find') find(); else if (v === 'doc') drawDoc(doc[1]); else if (v === 'src') drawSource(src[1]); else if (v === 'log') drawLog(); else if (v === 'data') drawData(); else if (v === 'origin') drawOrigin(); else if (v === 'admin') drawAdmin();
  if (v !== 'doc') { focusChunk = null; scrollTo(0, 0); }
}
addEventListener('hashchange', route);
start();
}
