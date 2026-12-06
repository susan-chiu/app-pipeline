{
const STAGES = [
  { k: 'plan', n: '規劃', bot: '需求機器人（第三階段）' },
  { k: 'develop', n: '開發', bot: '開發機器人（第三階段）' },
  { k: 'test', n: '測試', bot: '測試機器人（第二階段）' },
  { k: 'optimize', n: '優化', bot: '優化機器人（第三階段）' },
  { k: 'retest', n: '再測試', bot: '測試機器人（第二階段）' },
  { k: 'build', n: '打包', bot: 'GitHub Actions 自動回報', auto: true },
  { k: 'video', n: '影片', bot: '影片機器人（第二階段）' },
  { k: 'release', n: '上架', bot: 'Google Play API（第一階段建置中）' },
  { k: 'promote', n: '宣傳', bot: '宣傳機器人（第二階段）' }
];
const PS = { idle: '待排程', running: '運轉中', waiting: '等待中', blocked: '卡關', done: '完成' };
const SS = { queued: '排隊', running: '執行中', waiting: '等待', passed: '通過', failed: '失敗', skipped: '略過' };
const $ = id => document.getElementById(id);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const idx = k => STAGES.findIndex(s => s.k === k);
const fmt = ts => { if (!ts) return ''; const d = new Date(ts); return d.toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); };
const safeUrl = u => /^https:\/\//i.test(u || '') ? u : '';

const cfg = window.PIPELINE_CONFIG;
const sb = window.supabase.createClient(cfg.url, cfg.anonKey);

let projects = [], latest = {}, sel = null, reloadTimer = null, channel = null;

const show = signedIn => {
  $('authView').classList.toggle('hidden', signedIn);
  $('appView').classList.toggle('hidden', !signedIn);
  $('who').classList.toggle('hidden', !signedIn);
};
const say = (el, text, err) => { el.textContent = text || ''; el.classList.toggle('err', !!err); };

// ---------- 登入 ----------
$('authForm').addEventListener('submit', async e => {
  e.preventDefault();
  say($('authMsg'), '登入中…');
  const { error } = await sb.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
  if (error) say($('authMsg'), error.message === 'Email not confirmed' ? '信箱還沒確認，請先到信箱點確認連結。' : '登入失敗：' + error.message, true);
});
$('signUp').addEventListener('click', async () => {
  const email = $('email').value.trim(), password = $('password').value;
  if (!email || password.length < 6) { say($('authMsg'), '請填 Email 和至少 6 碼的密碼。', true); return; }
  say($('authMsg'), '註冊中…');
  const { data, error } = await sb.auth.signUp({ email, password });
  if (error) { say($('authMsg'), '註冊失敗：' + error.message, true); return; }
  say($('authMsg'), data.session ? '註冊完成。' : '已寄出確認信，請到信箱點連結後回來登入。');
});
$('signOut').addEventListener('click', () => sb.auth.signOut());

sb.auth.onAuthStateChange((_evt, session) => {
  show(!!session);
  if (session) { $('whoEmail').textContent = session.user.email || ''; start(); }
  else { stop(); }
});

// ---------- 讀資料 ----------
async function load() {
  const p = await sb.from('projects')
    .select('id,name,github_repo,platforms,current_stage,status,report_token,updated_at')
    .order('created_at', { ascending: true });
  if (p.error) { say($('boardMsg'), '讀取工單失敗：' + p.error.message, true); return; }
  const s = await sb.from('stage_runs')
    .select('id,stage,status,attempt,summary,log_url,started_at,finished_at,created_at,runs!inner(project_id)')
    .order('created_at', { ascending: false })
    .limit(1000);
  if (s.error) { say($('boardMsg'), '讀取執行紀錄失敗：' + s.error.message, true); return; }
  projects = p.data || [];
  latest = {};
  for (const r of s.data || []) {
    const pid = r.runs.project_id;
    latest[pid] = latest[pid] || {};
    if (!latest[pid][r.stage]) latest[pid][r.stage] = r;
  }
  if (!projects.find(x => x.id === sel)) sel = projects[0]?.id || null;
  say($('boardMsg'), '');
  render();
}
const reloadSoon = () => { clearTimeout(reloadTimer); reloadTimer = setTimeout(load, 300); };

function start() {
  load();
  if (channel) return;
  channel = sb.channel('board')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, reloadSoon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'stage_runs' }, reloadSoon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'runs' }, reloadSoon)
    .subscribe();
}
function stop() {
  if (channel) { sb.removeChannel(channel); channel = null; }
  projects = []; latest = {}; sel = null;
}

// ---------- 畫面 ----------
const doneAt = (p, i) => p.status === 'done' || (p.current_stage ? i < idx(p.current_stage) : false);
const curIdx = p => p.current_stage ? idx(p.current_stage) : -1;

function kpis() {
  const n = s => projects.filter(p => p.status === s).length;
  const shipped = projects.filter(p => p.status === 'done' || curIdx(p) >= idx('promote')).length;
  $('kpis').innerHTML = [
    ['', projects.length, '工單（App）'], ['good', n('running'), '機器人運轉中'], ['bad', n('blocked'), '卡關中'],
    ['', n('waiting'), '等待下一步'], ['', shipped, '已上架']
  ].map(([c, v, l]) => `<div class="kpi ${c}"><b class="num">${v}</b><span>${l}</span></div>`).join('');
}

function board() {
  if (!projects.length) {
    $('grid').innerHTML = '<div class="empty" style="grid-column:1/-1">還沒有工單。在上方輸入 App 名稱，按「開新工單」。</div>';
    $('cards').innerHTML = '<div class="empty">還沒有工單。</div>';
    return;
  }
  let h = '<div class="sh"></div>' + STAGES.map((s, i) => `<div class="sh${s.auto ? ' auto' : ''}"><span class="num">${i + 1}</span>${s.n}</div>`).join('');
  h += projects.map(p => {
    const ci = curIdx(p);
    const cells = STAGES.map((s, i) => {
      if (doneAt(p, i)) return '<div><span class="seg"></span></div>';
      if (i === ci) return `<div><span class="tok ${esc(p.status)}">${esc(PS[p.status] || p.status)}</span></div>`;
      return '<div><span class="seg off"></span></div>';
    }).join('');
    return `<div class="row${p.id === sel ? ' sel' : ''}" data-id="${esc(p.id)}" role="button" tabindex="0"><div class="nm"><span class="lamp s-${esc(p.status)}"></span><span><strong>${esc(p.name)}</strong><small>${esc(p.github_repo || (p.platforms || []).join('・'))}</small></span></div>${cells}</div>`;
  }).join('');
  $('grid').innerHTML = h;
  $('cards').innerHTML = projects.map(p => {
    const ci = curIdx(p);
    const bar = STAGES.map((s, i) => `<i class="${doneAt(p, i) ? 'd' : i === ci ? 'c ' + esc(p.status) : ''}"></i>`).join('');
    const where = p.status === 'done' ? '全部站別完成' : ci >= 0 ? `第 ${ci + 1} 站 ${STAGES[ci].n}・${PS[p.status] || p.status}` : '尚未開始';
    return `<button class="card${p.id === sel ? ' sel' : ''}" data-id="${esc(p.id)}" type="button"><span class="ct"><span class="lamp s-${esc(p.status)}"></span><strong>${esc(p.name)}</strong></span><span class="bar">${bar}</span><span class="cs">${where}</span></button>`;
  }).join('');
}

function panel() {
  const p = projects.find(x => x.id === sel);
  if (!p) { $('wo').innerHTML = '<p class="empty">選一張工單看細節。</p>'; return; }
  const ci = curIdx(p), lr = latest[p.id] || {};
  const repoUrl = p.github_repo && /^[\w.-]+\/[\w.-]+$/.test(p.github_repo) ? `https://github.com/${p.github_repo}` : '';
  const tl = STAGES.map((s, i) => {
    const r = lr[s.k];
    const tag = r ? `<span class="st ${esc(r.status)}">${esc(SS[r.status] || r.status)}</span>` : doneAt(p, i) ? '<span class="st passed">完成</span>' : '<span class="st none">—</span>';
    const link = r && safeUrl(r.log_url) ? `・<a href="${esc(r.log_url)}" target="_blank" rel="noopener">執行紀錄</a>` : '';
    const sub = r ? `${esc(fmt(r.finished_at || r.started_at || r.created_at))}${r.attempt > 1 ? `・第 ${r.attempt} 次` : ''}${r.summary ? '・' + esc(r.summary) : ''}${link}` : esc(s.bot);
    return `<li class="${i === ci ? 'c' : ''}"><span class="n num">${i + 1}</span><span>${s.n}<span class="sub">${sub}</span></span>${tag}</li>`;
  }).join('');
  const opts = STAGES.map(s => `<option value="${s.k}"${s.k === p.current_stage ? ' selected' : ''}>${s.n}</option>`).join('');
  $('wo').innerHTML = `
    <h2>${esc(p.name)}</h2>
    <div class="chip s-${esc(p.status)}"><span class="lamp s-${esc(p.status)}"></span>${ci >= 0 ? `第 ${ci + 1} 站・${STAGES[ci].n}・${esc(PS[p.status] || p.status)}` : '尚未開始'}</div>
    ${repoUrl ? `<div class="repo"><a href="${esc(repoUrl)}" target="_blank" rel="noopener">${esc(p.github_repo)}</a></div>` : ''}
    <div class="ctl">
      <label for="stageSel" style="position:absolute;left:-9999px">目前站別</label>
      <select id="stageSel">${opts}</select>
      <button class="btn ghost" id="setStage" type="button">設為目前站別</button>
    </div>
    <div class="ctl">
      <button class="btn" id="advance" type="button" ${p.status === 'done' ? 'disabled' : ''}>這站完成，推進下一站</button>
      ${p.status === 'blocked'
        ? '<button class="btn ghost" id="unblock" type="button">排除異常</button>'
        : '<button class="btn warn" id="block" type="button">回報卡關</button>'}
    </div>
    <ol class="tl">${tl}</ol>
    <div class="key">
      <h3>機器人回報金鑰</h3>
      只給這個 App 的 GitHub Actions 用，可以回報站別結果，不能讀資料。
      <code id="tokenText">${esc(p.report_token)}</code>
      <button class="btn ghost" id="copyToken" type="button">複製金鑰</button>
      <ol>
        <li>到 App 的 GitHub repo → Settings → Secrets and variables → Actions</li>
        <li>新增 secret，名稱填 PIPELINE_TOKEN，值貼上這把金鑰</li>
        <li>下一次打包時，打包站就會自動亮燈</li>
      </ol>
      <p class="msg" id="woMsg" role="status"></p>
    </div>`;
}

const render = () => { kpis(); board(); panel(); };

// ---------- 操作 ----------
const pick = e => { const r = e.target.closest('[data-id]'); if (r) { sel = r.dataset.id; render(); } };
$('grid').addEventListener('click', pick);
$('grid').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e); } });
$('cards').addEventListener('click', pick);

$('addForm').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('newName').value.trim();
  if (!name) return;
  const platforms = [['android', 'pfAndroid'], ['ios', 'pfIos'], ['web', 'pfWeb']].filter(([, id]) => $(id).checked).map(([k]) => k);
  const repo = $('newRepo').value.trim() || null;
  const { data, error } = await sb.from('projects').insert({ name, github_repo: repo, platforms, current_stage: 'plan', status: 'idle' }).select('id').single();
  if (error) { say($('boardMsg'), '新增失敗：' + error.message, true); return; }
  $('newName').value = ''; $('newRepo').value = '';
  sel = data.id;
  await load();
});

const updateProject = async (patch, okText) => {
  const msg = $('woMsg');
  const { error } = await sb.from('projects').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', sel);
  if (error) { say(msg, '更新失敗：' + error.message, true); return; }
  await load();
  if ($('woMsg')) say($('woMsg'), okText);
};

$('wo').addEventListener('click', async e => {
  const p = projects.find(x => x.id === sel);
  if (!p) return;
  const id = e.target.id;
  if (id === 'setStage') await updateProject({ current_stage: $('stageSel').value, status: 'waiting' }, '已更新目前站別。');
  if (id === 'block') await updateProject({ status: 'blocked' }, '已標記卡關。');
  if (id === 'unblock') await updateProject({ status: 'waiting' }, '已排除異常。');
  if (id === 'advance') {
    const i = curIdx(p);
    if (i >= STAGES.length - 1) await updateProject({ status: 'done' }, '全部站別完成。');
    else await updateProject({ current_stage: STAGES[i + 1].k, status: 'waiting' }, '已推進到下一站。');
  }
  if (id === 'copyToken') {
    try { await navigator.clipboard.writeText(p.report_token); say($('woMsg'), '金鑰已複製。'); }
    catch (err) { say($('woMsg'), '無法自動複製，請手動選取上面的金鑰。', true); }
  }
});

sb.auth.getSession().then(({ data }) => { show(!!data.session); if (data.session) { $('whoEmail').textContent = data.session.user.email || ''; start(); } });
}
