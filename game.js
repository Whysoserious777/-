'use strict';

/* =========================================================
   星尘纪元 —— 游戏逻辑
   核心循环：点击 / 建筑产出星尘 → 里程碑奖励技能点 → 点亮技能树加速成长
   ========================================================= */

/* ---------- 静态数据 ---------- */

// 建筑配置：baseCost 基础造价，baseProd 每秒基础产量
// 造价公式：baseCost × 技能折扣 × 1.15^已持有数量（经典增量曲线）
const BUILDINGS = [
  { name: '星尘采集器', icon: '🧹', color: '#8b9cf7', desc: '一把吸附漂浮星尘的静电刷',   baseCost: 15,        baseProd: 0.5 },
  { name: '采集无人机', icon: '🛸', color: '#6ee7d8', desc: '在星云间巡航采集的小飞机',   baseCost: 120,       baseProd: 3 },
  { name: '精炼工厂',   icon: '🏭', color: '#f8b4d9', desc: '把粗星尘提纯成高能粉末',     baseCost: 1100,      baseProd: 18 },
  { name: '星辰熔炉',   icon: '🔥', color: '#fca5a5', desc: '以恒星之火锻铸星尘锭',       baseCost: 12000,     baseProd: 100 },
  { name: '星域织机',   icon: '🕸️', color: '#a5b4fc', desc: '把星尘编织成能量之网',       baseCost: 130000,    baseProd: 600 },
  { name: '星河奇点',   icon: '⚫', color: '#94a3b8', desc: '微缩黑洞，源源不断泵出星尘', baseCost: 1400000,   baseProd: 8000 },
  { name: '宇宙之心',   icon: '💜', color: '#c084fc', desc: '整个宇宙的心跳为你产出',     baseCost: 20000000,  baseProd: 50000 },
];

// 技能树三大分支
const BRANCHES = [
  { name: '采集系', icon: '⚡', tip: '强化点击', color: 'var(--branch-power)', soft: 'var(--branch-power-soft)' },
  { name: '产出系', icon: '⚙️', tip: '提升产量', color: 'var(--branch-prod)',  soft: 'var(--branch-prod-soft)'  },
  { name: '经济系', icon: '💰', tip: '降低造价', color: 'var(--branch-econ)',  soft: 'var(--branch-econ-soft)'  },
];

// 技能列表：branch 分支序号，tier 层级（0 为起始层），req 前置技能 id
const SKILLS = [
  // 采集系：保证点击在中后期依然有价值
  { id: 'power1', branch: 0, tier: 0, icon: '👊', name: '强化点击', desc: '点击产量 ×2',                    req: null },
  { id: 'power2', branch: 0, tier: 1, icon: '💥', name: '聚能之拳', desc: '点击产量 ×2',                    req: 'power1' },
  { id: 'power3', branch: 0, tier: 2, icon: '🌌', name: '星辰共鸣', desc: '点击额外获得每秒产量的 10%',      req: 'power2' },
  { id: 'power4', branch: 0, tier: 3, icon: '🌠', name: '引力爆发', desc: '点击产量 ×3',                    req: 'power3' },
  // 产出系：滚大自动收入
  { id: 'prod1', branch: 1, tier: 0, icon: '🔧', name: '精密校准', desc: '全局产出 +25%',                   req: null },
  { id: 'prod2', branch: 1, tier: 1, icon: '⚙️', name: '过载引擎', desc: '全局产出 +50%',                   req: 'prod1' },
  { id: 'prod3', branch: 1, tier: 2, icon: '🕸️', name: '协同矩阵', desc: '每种已拥有的建筑，全局产出 +8%',  req: 'prod2' },
  { id: 'prod4', branch: 1, tier: 3, icon: '☀️', name: '恒星聚变', desc: '全局产出 ×2',                     req: 'prod3' },
  // 经济系：扩张更便宜，后期持有量滚雪球
  { id: 'econ1', branch: 2, tier: 0, icon: '🛒', name: '批量采购', desc: '建筑成本 -10%',                    req: null },
  { id: 'econ2', branch: 2, tier: 1, icon: '🚀', name: '星际贸易', desc: '建筑成本 -15%',                    req: 'econ1' },
  { id: 'econ3', branch: 2, tier: 2, icon: '🪙', name: '复利魔法', desc: '每持有 1万 星尘，全局产出 +2%（上限 +100%）', req: 'econ2' },
  { id: 'econ4', branch: 2, tier: 3, icon: '🌊', name: '财富之潮', desc: '建筑成本 -20%',                    req: 'econ3' },
];

// 里程碑：累计星尘达到即 +1 技能点，共 12 点恰好点满技能树
const MILESTONES = [500, 2000, 8000, 30000, 120000, 500000, 2000000, 8000000, 30000000, 120000000, 500000000, 2000000000];

const SAVE_KEY = 'stardust-epoch-v1';
const COST_GROWTH = 1.15;              // 每多持有 1 个建筑，造价 ×1.15
const OFFLINE_CAP_SECONDS = 4 * 3600;  // 离线收益最多结算 4 小时
const TICK_MS = 100;                   // 主循环间隔（毫秒）

/* ---------- 游戏状态 ---------- */

function defaultState() {
  return {
    stardust: 0,       // 当前持有星尘
    totalEarned: 0,    // 累计获得星尘（里程碑依据）
    clicks: 0,         // 总点击次数
    skillPoints: 0,    // 可用技能点
    milestoneIndex: 0, // 已达成的里程碑个数
    skills: {},        // 已学习技能 { 技能id: true }
    buildings: BUILDINGS.map(() => 0),
    buyAmount: 1,      // 购买数量：1 / 10 / 'max'
    lastTick: Date.now(),
  };
}

let state = defaultState();
let pendingConfirm = null; // 弹窗确认后的回调

/* ---------- 工具函数 ---------- */

const $ = sel => document.querySelector(sel);
const hasSkill = id => !!state.skills[id];

// 数字格式化：1000 以下保留 1 位小数，以上使用 K / M / B / T 缩写
const UNITS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];
function fmt(n) {
  if (!isFinite(n)) return '∞';
  if (n < 0) return '-' + fmt(-n);
  if (n < 1000) return String(Math.round(n * 10) / 10);
  const tier = Math.floor(Math.log10(n) / 3);
  if (tier >= UNITS.length) return n.toExponential(2);
  const v = n / Math.pow(10, tier * 3);
  return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + UNITS[tier];
}

// 时长格式化（离线收益提示用）
function fmtDuration(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h} 小时 ${m} 分钟` : `${m} 分钟`;
}

/* ---------- 核心数值计算 ---------- */

// 已拥有的建筑种类数（协同矩阵技能用）
function ownedBuildingTypes() {
  return state.buildings.filter(n => n > 0).length;
}

// 全局每秒产量
function productionPerSec() {
  let base = 0;
  BUILDINGS.forEach((b, i) => { base += b.baseProd * state.buildings[i]; });
  let mult = 1;
  if (hasSkill('prod1')) mult *= 1.25;
  if (hasSkill('prod2')) mult *= 1.5;
  if (hasSkill('prod3')) mult *= 1 + 0.08 * ownedBuildingTypes();
  if (hasSkill('prod4')) mult *= 2;
  if (hasSkill('econ3')) mult *= 1 + Math.min(1, Math.floor(state.stardust / 10000) * 0.02);
  return base * mult;
}

// 单次点击产量
function clickPower() {
  let p = 1;
  if (hasSkill('power1')) p *= 2;
  if (hasSkill('power2')) p *= 2;
  if (hasSkill('power4')) p *= 3;
  if (hasSkill('power3')) p += productionPerSec() * 0.1;
  return p;
}

// 建筑成本折扣系数（经济系技能）
function costDiscount() {
  let m = 1;
  if (hasSkill('econ1')) m *= 0.9;
  if (hasSkill('econ2')) m *= 0.85;
  if (hasSkill('econ4')) m *= 0.8;
  return m;
}

// 购买第 i 种建筑 count 个的总造价
function buildingCost(i, count) {
  const base = BUILDINGS[i].baseCost * costDiscount();
  const owned = state.buildings[i];
  let total = 0;
  for (let k = 0; k < count; k++) total += base * Math.pow(COST_GROWTH, owned + k);
  return total;
}

// 当前星尘最多能买几个第 i 种建筑
function maxAffordable(i) {
  const base = BUILDINGS[i].baseCost * costDiscount();
  const owned = state.buildings[i];
  let count = 0, total = 0;
  while (count < 10000) {
    const next = base * Math.pow(COST_GROWTH, owned + count);
    if (total + next > state.stardust) break;
    total += next;
    count++;
  }
  return { count, total };
}

/* ---------- 收入与里程碑 ---------- */

function earn(amount) {
  state.stardust += amount;
  state.totalEarned += amount;
  checkMilestones();
}

function checkMilestones() {
  while (state.milestoneIndex < MILESTONES.length &&
         state.totalEarned >= MILESTONES[state.milestoneIndex]) {
    state.milestoneIndex++;
    state.skillPoints++;
    toast('🎉 里程碑达成，技能点 +1');
  }
}

/* ---------- 玩家操作 ---------- */

function doClick(evt) {
  const gain = clickPower();
  earn(gain);
  state.clicks++;
  spawnFloatText(evt, `+${fmt(gain)}`);
  pulseClickButton();
  renderNumbers();
}

function buyBuilding(i) {
  let count, cost;
  if (state.buyAmount === 'max') {
    const m = maxAffordable(i);
    if (m.count === 0) { toast('星尘不足，买不起啦'); return; }
    count = m.count;
    cost = m.total;
  } else {
    count = state.buyAmount;
    cost = buildingCost(i, count);
    if (state.stardust < cost) { toast('星尘不足，买不起啦'); return; }
  }
  state.stardust -= cost;
  state.buildings[i] += count;
  renderNumbers();
  updateShop();
  toast(`已购买 ${BUILDINGS[i].name} ×${count}`);
}

function learnSkill(id) {
  const skill = SKILLS.find(s => s.id === id);
  if (!skill || state.skills[id]) return;
  if (skill.req && !state.skills[skill.req]) {
    const prev = SKILLS.find(s => s.id === skill.req);
    toast(`需要先学习「${prev.name}」`);
    return;
  }
  if (state.skillPoints <= 0) { toast('技能点不足，继续采集星尘吧'); return; }
  state.skillPoints--;
  state.skills[id] = true;
  toast(`✨ 已学会「${skill.name}」`);
  renderNumbers();
  updateSkillTree();
  updateShop();
}

function setBuyAmount(amount) {
  state.buyAmount = amount;
  document.querySelectorAll('.buy-toggle button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.amount === String(amount));
  });
  updateShop();
}

/* ---------- 保存 / 读取 ---------- */

function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...state, lastTick: Date.now() }));
  } catch (err) { /* 隐私模式等存储异常时静默忽略 */ }
}

function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    state = { ...defaultState(), ...data };
    // 建筑数量数组与配置对齐（防止旧存档缺项）
    while (state.buildings.length < BUILDINGS.length) state.buildings.push(0);
    return true;
  } catch (err) {
    return false;
  }
}

// 结算离线收益（离线满 1 分钟才提示）
function applyOfflineEarnings() {
  const elapsed = Math.min((Date.now() - state.lastTick) / 1000, OFFLINE_CAP_SECONDS);
  state.lastTick = Date.now();
  if (elapsed >= 60 && productionPerSec() > 0) {
    const gain = productionPerSec() * elapsed;
    earn(gain);
    toast(`🌙 离线收益 +${fmt(gain)} 星尘（离开 ${fmtDuration(elapsed)}）`);
  }
}

/* ---------- DOM 构建 ---------- */

let shopRows = [];     // 建筑行的元素引用缓存
let skillNodes = {};   // 技能节点的元素引用缓存
let connectorEls = []; // 层级连接线引用缓存

function buildShop() {
  const list = $('#shop-list');
  list.innerHTML = '';
  shopRows = BUILDINGS.map((b, i) => {
    const row = document.createElement('div');
    row.className = 'shop-row';
    row.innerHTML = `
      <div class="shop-icon" style="--icon-color:${b.color}">${b.icon}</div>
      <div class="shop-info">
        <div class="shop-name">${b.name}<span class="shop-owned"></span></div>
        <div class="shop-meta">${b.desc} · 单个 ${fmt(b.baseProd)}/秒<span class="meta-prod"></span></div>
      </div>
      <button class="buy-btn">
        <span class="buy-count">购买 ×1</span>
        <span class="buy-cost"></span>
      </button>
    `;
    const buyBtn = row.querySelector('.buy-btn');
    buyBtn.addEventListener('click', () => buyBuilding(i));
    list.appendChild(row);
    return {
      row,
      ownedEl: row.querySelector('.shop-owned'),
      metaProdEl: row.querySelector('.meta-prod'),
      buyBtn,
      buyCountEl: row.querySelector('.buy-count'),
      buyCostEl: row.querySelector('.buy-cost'),
    };
  });
}

function buildSkillTree() {
  const tree = $('#skill-tree');
  tree.innerHTML = '';
  skillNodes = {};
  connectorEls = [];
  BRANCHES.forEach((branch, bi) => {
    const branchEl = document.createElement('div');
    branchEl.className = 'skill-branch';
    // 注入分支主题色，供节点与连接线使用
    branchEl.style.setProperty('--bc', branch.color);
    branchEl.style.setProperty('--bcs', branch.soft);

    const head = document.createElement('div');
    head.className = 'branch-head';
    head.innerHTML = `
      <span class="branch-icon">${branch.icon}</span>
      <span class="branch-name">${branch.name}</span>
      <span class="branch-tip">${branch.tip}</span>
    `;
    branchEl.appendChild(head);

    const branchSkills = SKILLS.filter(s => s.branch === bi).sort((a, b) => a.tier - b.tier);
    branchSkills.forEach((skill, idx) => {
      // 相邻层级之间的连接线
      if (idx > 0) {
        const conn = document.createElement('div');
        conn.className = 'skill-connector';
        branchEl.appendChild(conn);
        connectorEls.push({ el: conn, prevId: branchSkills[idx - 1].id });
      }
      const node = document.createElement('div');
      node.className = 'skill-node';
      node.innerHTML = `
        <div class="node-icon">${skill.icon}</div>
        <div class="node-name">${skill.name}</div>
        <p class="node-desc">${skill.desc}</p>
        <div class="node-state"></div>
      `;
      node.addEventListener('click', () => learnSkill(skill.id));
      branchEl.appendChild(node);
      skillNodes[skill.id] = { el: node, stateEl: node.querySelector('.node-state'), skill };
    });
    tree.appendChild(branchEl);
  });
}

/* ---------- 界面刷新 ---------- */

function updateShop() {
  BUILDINGS.forEach((b, i) => {
    const r = shopRows[i];
    const owned = state.buildings[i];
    r.ownedEl.textContent = owned > 0 ? ` × ${owned}` : '';
    r.metaProdEl.textContent = owned > 0 ? ` · 合计 ${fmt(b.baseProd * owned)}/秒` : '';

    let count, cost;
    if (state.buyAmount === 'max') {
      const m = maxAffordable(i);
      count = Math.max(m.count, 1);
      cost = m.count > 0 ? m.total : buildingCost(i, 1);
      r.buyBtn.disabled = m.count === 0;
    } else {
      count = state.buyAmount;
      cost = buildingCost(i, count);
      r.buyBtn.disabled = state.stardust < cost;
    }
    r.buyCountEl.textContent = `购买 ×${count}`;
    r.buyCostEl.textContent = fmt(cost);
    // 连 1 个都买不起时，整行置灰提示
    r.row.classList.toggle('locked', state.stardust < buildingCost(i, 1));
  });
}

function updateSkillTree() {
  Object.values(skillNodes).forEach(({ el, stateEl, skill }) => {
    const learned = !!state.skills[skill.id];
    const reqOk = !skill.req || !!state.skills[skill.req];
    const canLearn = !learned && reqOk && state.skillPoints > 0;

    el.classList.toggle('learned', learned);
    el.classList.toggle('ready', !learned && reqOk);
    el.classList.toggle('available', canLearn);
    el.classList.toggle('locked', !learned && !reqOk);

    let text;
    if (learned) text = '✓ 已学习';
    else if (!reqOk) text = `🔒 需「${SKILLS.find(s => s.id === skill.req).name}」`;
    else if (state.skillPoints > 0) text = '可学习';
    else text = '技能点不足';
    if (stateEl.textContent !== text) stateEl.textContent = text;
  });
  // 前置技能已学时，连接线点亮
  connectorEls.forEach(({ el, prevId }) => {
    el.classList.toggle('on', !!state.skills[prevId]);
  });
}

function renderNumbers() {
  $('#stardust-display').textContent = fmt(state.stardust);
  $('#prod-display').textContent = fmt(productionPerSec()) + '/秒';
  $('#sp-display').textContent = state.skillPoints;
  $('#sp-display-2').textContent = state.skillPoints;
  $('#click-power').textContent = fmt(clickPower());
  $('#clicks-display').textContent = fmt(state.clicks);
  $('#total-earned').textContent = fmt(state.totalEarned);

  // 里程碑进度条
  if (state.milestoneIndex >= MILESTONES.length) {
    $('#milestone-text').textContent = '✨ 全部里程碑已达成，技能树已点满！';
    $('#milestone-fill').style.width = '100%';
  } else {
    const next = MILESTONES[state.milestoneIndex];
    const prev = state.milestoneIndex > 0 ? MILESTONES[state.milestoneIndex - 1] : 0;
    const ratio = Math.max(0, Math.min(1, (state.totalEarned - prev) / (next - prev)));
    $('#milestone-text').textContent = `下一个技能点：累计 ${fmt(state.totalEarned)} / ${fmt(next)} 星尘`;
    $('#milestone-fill').style.width = `${(ratio * 100).toFixed(1)}%`;
  }
}

/* ---------- 视觉反馈 ---------- */

// 点击飘字：+N 星尘从点击位置上浮消散
function spawnFloatText(evt, text) {
  const layer = $('#float-layer');
  const area = $('#click-area');
  const rect = area.getBoundingClientRect();
  let x = rect.width / 2;
  let y = rect.height / 2;
  // 键盘触发（clientX 为 0）时飘字落在按钮中心
  if (evt && evt.clientX !== undefined && evt.clientX !== 0) {
    x = evt.clientX - rect.left;
    y = evt.clientY - rect.top;
  }
  const span = document.createElement('span');
  span.className = 'float-text';
  span.textContent = text;
  span.style.left = `${x}px`;
  span.style.top = `${y}px`;
  span.style.setProperty('--dx', `${Math.random() * 44 - 22}px`);
  layer.appendChild(span);
  span.addEventListener('animationend', () => span.remove());
  setTimeout(() => span.remove(), 1300); // 兜底清理，防止元素堆积
}

function pulseClickButton() {
  const btn = $('#click-btn');
  btn.classList.remove('pulse');
  void btn.offsetWidth; // 强制重绘以重启动画
  btn.classList.add('pulse');
}

let toastCount = 0;
function toast(msg) {
  if (toastCount >= 5) return; // 防止提示刷屏
  toastCount++;
  const box = $('#toast-container');
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.classList.add('out'), 2400);
  setTimeout(() => { t.remove(); toastCount--; }, 2800);
}

/* ---------- 确认弹窗 ---------- */

function openConfirm(title, text, onConfirm) {
  $('#modal-title').textContent = title;
  $('#modal-text').textContent = text;
  pendingConfirm = onConfirm;
  $('#modal-backdrop').classList.add('show');
}

function closeConfirm() {
  $('#modal-backdrop').classList.remove('show');
  pendingConfirm = null;
}

/* ---------- 主循环与初始化 ---------- */

function tick() {
  const now = Date.now();
  // 用真实时间差结算：后台标签页降频运行也能正确累计产出
  let dt = (now - state.lastTick) / 1000;
  state.lastTick = now;
  if (dt <= 0) return;
  if (dt > OFFLINE_CAP_SECONDS) dt = OFFLINE_CAP_SECONDS; // 防止休眠后一次性暴增
  earn(productionPerSec() * dt);
  renderNumbers();
  updateShop();
  updateSkillTree();
}

function init() {
  const loaded = load();
  buildShop();
  buildSkillTree();
  setBuyAmount(state.buyAmount);
  if (loaded) applyOfflineEarnings();
  renderNumbers();
  updateShop();
  updateSkillTree();

  // 主循环：每 100ms 结算一次产出并刷新界面
  setInterval(tick, TICK_MS);
  // 自动保存：每 15 秒
  setInterval(save, 15000);
  window.addEventListener('beforeunload', save);

  // 事件绑定
  $('#click-btn').addEventListener('click', doClick);
  document.querySelectorAll('.buy-toggle button').forEach(btn => {
    btn.addEventListener('click', () => {
      const v = btn.dataset.amount;
      setBuyAmount(v === 'max' ? 'max' : Number(v));
    });
  });
  $('#save-btn').addEventListener('click', () => { save(); toast('💾 游戏已保存'); });
  $('#reset-btn').addEventListener('click', () => {
    openConfirm('重置游戏', '将永久清除所有进度（星尘、建筑与技能树），确定要重置吗？', () => {
      localStorage.removeItem(SAVE_KEY);
      location.reload();
    });
  });
  $('#modal-cancel').addEventListener('click', closeConfirm);
  $('#modal-confirm').addEventListener('click', () => {
    const fn = pendingConfirm;
    closeConfirm();
    if (fn) fn();
  });
  $('#modal-backdrop').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeConfirm();
  });
}

document.addEventListener('DOMContentLoaded', init);