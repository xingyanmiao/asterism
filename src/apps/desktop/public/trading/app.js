'use strict';

// 全部行情、成交和时间均为可复现的演示数据。
const initial = 100000;
const symbols = ['AAPL', 'MSFT'];
const dates = [];
for (let day = Date.UTC(2026, 9, 1); day <= Date.UTC(2026, 11, 4); day += 86400000) {
  const date = new Date(day);
  const iso = date.toISOString().slice(0, 10);
  if (date.getUTCDay() % 6 && iso !== '2026-11-26') dates.push(iso);
}
const last = dates.length - 1;
const cutoff = dates[last];
const demoCloseAdjustments = { [last - 1]: -4, [last]: 7 };
const prices = Object.fromEntries(['AAPL', 'MSFT', 'SPY'].map((symbol, series) => [
  symbol, dates.map((date, i) => {
    const close = [226, 417, 607][series] + i * [.25, .38, .51][series]
      + Math.sin(i * .43 + series * 1.5) * [3.2, 8, 6][series]
      + Math.sin(i * 2.17 + series) * [1.2, 2.6, 2.2][series]
      + (series === 0 ? (demoCloseAdjustments[i] ?? 0) : 0);
    const open = close + Math.sin(i * 1.34 + series) * [2.4, 4, 3][series];
    return { date, open, close, high: Math.max(open, close) + 1.1 + i % 4 / 3,
      low: Math.min(open, close) - 1 - i % 3 / 3, volume: 11 + (i * 17 + series * 11) % 36 };
  })
]));
const $ = id => document.getElementById(id);
const money = amount => Number(amount.toFixed(2)).toLocaleString('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2
});
const pct = rate => (rate * 100).toFixed(2) + '%';
const signed = rate => (rate > 0 ? '+' : '') + pct(rate);
const tint = number => number > 0 ? 'positive' : number < 0 ? 'negative' : '';
const cents = number => Math.round(number * 100) / 100;
const fee = 1;

function readStorage(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function writeStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* 浏览器关闭本地存储时，本次打开仍可演练。 */ }
}
const state = readStorage('paper-dashboard-state-v1', {
  mode: 'manual', cap: initial, order: 10, stock: 20, loss: 5,
  halt: null, stress: false, fills: [], rejected: []
});
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
let theme = readStorage('paper-dashboard-theme', null);
function renderTheme() {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  $('theme').textContent = (theme === 'dark' || (!theme && systemTheme.matches)) ? '切换浅色' : '切换深色';
}
$('theme').onclick = () => {
  theme = (theme === 'dark' || (!theme && systemTheme.matches)) ? 'light' : 'dark';
  writeStorage('paper-dashboard-theme', theme);
  renderTheme();
};
systemTheme.addEventListener('change', renderTheme);
renderTheme();

const seedFills = [
  [last - 13, 'AAPL', 15], [last - 12, 'AAPL', 30],
  [last - 11, 'MSFT', 20], [last - 10, 'MSFT', 17],
  [last - 8, 'MSFT', -7], [last - 6, 'AAPL', 15],
  [last - 4, 'AAPL', -5], [last - 2, 'MSFT', -3]
].map(([i, symbol, qty]) => ({
  date: dates[i], symbol, qty, price: cents(prices[symbol][i].open * (qty > 0 ? 1.001 : .999))
}));

function ledger(fills) {
  let cash = initial;
  const holdings = Object.fromEntries(symbols.map(symbol => [symbol, { qty: 0, basis: 0 }]));
  const trades = fills.map(fill => {
    const holding = holdings[fill.symbol];
    const amount = cents(Math.abs(fill.qty) * fill.price);
    let pnl = null;
    if (fill.qty > 0) {
      cash -= amount + fee;
      holding.basis += amount + fee;
    } else {
      const basis = holding.basis * (-fill.qty / holding.qty);
      pnl = amount - fee - basis;
      holding.basis -= basis;
      cash += amount - fee;
    }
    holding.qty += fill.qty;
    return { ...fill, pnl };
  });
  return { cash, holdings, trades };
}
function valuation(book, marks) {
  const marketValue = symbols.reduce((sum, symbol) => sum + book.holdings[symbol].qty * marks[symbol], 0);
  return { marketValue, equity: book.cash + marketValue };
}
function marksAt(i) {
  return Object.fromEntries(symbols.map(symbol => [symbol, prices[symbol][i].close]));
}
const closeMarks = marksAt(last);
const openingMarks = Object.fromEntries(symbols.map((symbol, index) => [
  symbol, cents(closeMarks[symbol] * (index === 0 ? 1.004 : .997))
]));
const currentMarks = () => Object.fromEntries(symbols.map(symbol => [
  symbol, (state.fills.length ? openingMarks : closeMarks)[symbol] * (state.stress ? .7 : 1)
]));
const currentBook = () => ledger([...seedFills, ...state.fills]);
const avg = (bars, i, n) => bars.slice(i - n + 1, i + 1).reduce((sum, bar) => sum + bar.close, 0) / n;

function getSignal(symbol, i, holdings) {
  if (i < 20) return { label: '数据不足', reason: '需要至少 21 根连续演示日线。' };
  const bars = prices[symbol];
  const fast = avg(bars, i, 5);
  const slow = avg(bars, i, 20);
  const prevFast = avg(bars, i - 1, 5);
  const prevSlow = avg(bars, i - 1, 20);
  const down = prevFast >= prevSlow && fast < slow;
  const qty = holdings[symbol].qty;
  const type = prevFast <= prevSlow && fast > slow ? 'buy' : down && qty ? 'sell' : null;
  const label = type === 'buy' ? '模拟买入候选' : type === 'sell' ? '模拟卖出候选' : '观望';
  const reason = type === 'buy' ? '5 日均线向上穿过 20 日均线。'
    : type === 'sell' ? '5 日均线向下穿过 20 日均线，且该标的有持仓。'
      : down ? '5 日均线下穿 20 日均线，当前无持仓。' : '本交易日没有出现均线交叉。';
  return { type, label, reason, fast, slow, prevFast, prevSlow };
}

function riskCheck(book, marks, order) {
  const account = valuation(book, marks);
  const threshold = initial * (1 - state.loss / 100);
  if (account.equity <= threshold + 1e-7) {
    return `总权益 ${money(account.equity)} 触及止损线 ${money(threshold)}。`;
  }
  const buying = order?.qty > 0;
  const cost = buying ? cents(order.qty * order.price) + fee : 0;
  if (cost > state.cap * state.order / 100 + 1e-7) {
    return `单笔买入含费用 ${money(cost)}，上限 ${money(state.cap * state.order / 100)}。`;
  }
  if (cost > book.cash) return `买入需 ${money(cost)}，现金仅 ${money(book.cash)}。`;
  let added = buying ? order.qty * marks[order.symbol] : 0;
  if (account.marketValue + added > state.cap) {
    return `预计持仓市值 ${money(account.marketValue + added)}，上限 ${money(state.cap)}。`;
  }
  for (const symbol of symbols) {
    added = buying && order.symbol === symbol ? order.qty * marks[symbol] : 0;
    const exposure = book.holdings[symbol].qty * marks[symbol] + added;
    if (exposure > state.cap * state.stock / 100 + 1e-7) {
      return `${symbol} 预计仓位 ${money(exposure)}，上限 ${money(state.cap * state.stock / 100)}。`;
    }
  }
  return '';
}
function halt(reason) {
  state.halt ??= { reason, time: new Date().toLocaleString('zh-CN', { timeZone: 'America/New_York' }) };
  state.mode = 'pause';
}
function candidate(symbol, book) {
  const signal = getSignal(symbol, last, book.holdings);
  if (!signal.type || state.fills.some(fill => fill.symbol === symbol)
    || state.rejected.some(order => order.symbol === symbol)) return null;
  const price = cents(closeMarks[symbol] * (signal.type === 'buy' ? 1.001 : .999));
  const qty = signal.type === 'buy' ? Math.floor((5000 - fee) / price) : -book.holdings[symbol].qty;
  return { symbol, qty, price, date: '2026-12-07' };
}
function submit(symbol) {
  if (state.halt || state.mode === 'pause') return '';
  const book = currentBook();
  const order = candidate(symbol, book);
  if (!order) return '';
  const reason = riskCheck(book, currentMarks(), order);
  // 独立生成下一交易日开盘价，再按同一股数和开盘估值复核。
  const fill = { ...order, price: cents(openingMarks[symbol] * (order.qty > 0 ? 1.001 : .999)) };
  const failure = reason || riskCheck(book, openingMarks, fill);
  if (failure) {
    halt(failure);
    state.rejected.push({ date: order.date, symbol, reason: failure });
    return failure;
  }
  state.fills.push(fill);
  return `${symbol} 在演示开盘以 ${money(fill.price)} ${fill.qty > 0 ? '买入' : '卖出'} ${Math.abs(fill.qty)} 股。`;
}

let selected = 'AAPL';
let range = 20;
const metric = (label, value, detail = '', color = '') =>
  `<div class="metric"><span>${label}</span><strong class="${color}">${value}</strong>${detail ? `<small>${detail}</small>` : ''}</div>`;

function marketChart(bars, benchmark) {
  const width = $('chart').clientWidth || 700;
  const height = width < 480 ? 230 : 289;
  const left = 47, right = width - 9, top = 12, bottom = height - 80;
  const step = (right - left) / bars.length;
  const x = i => left + (i + .5) * step;
  const low = Math.min(...bars.map(b => b.low), ...benchmark);
  const high = Math.max(...bars.map(b => b.high), ...benchmark);
  const y = value => top + (high - value) / (high - low) * (bottom - top);
  const grids = Array.from({ length: 5 }, (_, i) => {
    const value = high - (high - low) * i / 4;
    return `<path d="M${left} ${y(value)}H${right}" stroke="var(--line)"/>
      <text x="0" y="${y(value) + 4}">${value.toFixed(0)}</text>`;
  });
  const maxVolume = Math.max(...bars.map(bar => bar.volume));
  const candles = bars.map((bar, i) => {
    const color = bar.close >= bar.open ? 'var(--green)' : 'var(--red)';
    const w = Math.min(step * .64, 15);
    const volume = bar.volume / maxVolume * 35;
    return `<g fill="${color}"><title>${bar.date} · 开 ${money(bar.open)} · 高 ${money(bar.high)} · 低 ${money(bar.low)} · 收 ${money(bar.close)} · 量 ${bar.volume} 百万股</title>
      <path d="M${x(i)} ${y(bar.high)}V${y(bar.low)}" stroke="${color}"/>
      <rect x="${x(i) - w / 2}" y="${y(Math.max(bar.open, bar.close))}" width="${w}" height="${Math.max(1, Math.abs(y(bar.close) - y(bar.open)))}"/>
      <rect x="${x(i) - w / 2}" y="${height - 25 - volume}" width="${w}" height="${volume}" opacity=".43"/></g>`;
  });
  const ticks = [0, Math.floor((bars.length - 1) / 2), bars.length - 1].map(i =>
    `<text x="${x(i)}" y="${height - 5}" text-anchor="${i === 0 ? 'start' : i === bars.length - 1 ? 'end' : 'middle'}">${bars[i].date.slice(5)}</text>`);
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="日 K 线、SPY 对比与成交量">
    ${grids.join('')}${candles.join('')}
    <polyline points="${benchmark.map((v, i) => `${x(i)},${y(v)}`).join(' ')}" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="4 4" pointer-events="none"/>
    <text x="0" y="${height - 26}">成交量</text>${ticks.join('')}</svg>`;
}

function renderMarket() {
  $('symbols').innerHTML = symbols.map(symbol => `<button data-symbol="${symbol}" aria-pressed="${symbol === selected}">${symbol}</button>`).join('');
  $('ranges').innerHTML = [5, 20, 40].map(days => `<button data-range="${days}" aria-pressed="${days === range}">${days} 日</button>`).join('');
  const bars = prices[selected].slice(-range);
  const spy = prices.SPY.slice(-range);
  const close = bars.at(-1).close;
  const change = close / bars.at(-2).close - 1;
  $('quote').innerHTML = `<div class="meta">${selected} · 纳斯达克 · USD</div><span class="price">${money(close)}</span> <span class="${tint(change)}">${signed(change)}</span>`;
  $('chart').innerHTML = marketChart(bars, spy.map(bar => bar.close / spy[0].close * bars[0].close));
  $('quote-meta').textContent = `演示日终 · 纽约时间（ET） · 行情 ${cutoff} 16:00 · 模拟获取 16:05`;
}
$('symbols').onclick = event => {
  if (!event.target.dataset.symbol) return;
  selected = event.target.dataset.symbol;
  renderMarket();
  renderSignal(currentBook());
  $('symbols').querySelector('[aria-pressed=true]').focus();
};
$('ranges').onclick = event => {
  if (!event.target.dataset.range) return;
  range = Number(event.target.dataset.range);
  renderMarket();
  $('ranges').querySelector('[aria-pressed=true]').focus();
};
new ResizeObserver(() => {
  const bars = prices[selected].slice(-range);
  const spy = prices.SPY.slice(-range);
  $('chart').innerHTML = marketChart(bars, spy.map(bar => bar.close / spy[0].close * bars[0].close));
}).observe($('market'));

function renderSignal(book) {
  const signal = getSignal(selected, last, book.holdings);
  const order = candidate(selected, book);
  const filled = state.fills.some(fill => fill.symbol === selected);
  $('signal').innerHTML = `<p class="meta">${selected} · 简单双均线（SMA 5 / 20）</p>
    <p class="signal-title ${signal.type === 'buy' ? 'positive' : signal.type === 'sell' ? 'negative' : ''}">${signal.label}</p>
    <p>${signal.reason}</p><div class="stats">
    ${metric('5 日均线', money(signal.fast), '前日 ' + money(signal.prevFast))}
    ${metric('20 日均线', money(signal.slow), '前日 ' + money(signal.prevSlow))}</div>
    <p class="meta">行情 ${cutoff} 16:00 ET<br>信号生成 ${cutoff} 16:06 ET</p>
    ${filled ? '<p class="note">该标的候选已完成本地模拟成交。</p>' : ''}
    ${order && state.mode !== 'pause' ? `<p class="meta">候选单 · ${order.qty > 0 ? '买入' : '卖出'} ${Math.abs(order.qty)} 股 · 估价 ${money(order.price)} / 股 · 费用 ${money(fee)}</p>
    <div class="actions"><button type="button" class="primary" id="execute">${state.mode === 'auto' ? '运行自动演练' : '确认并回放开盘'}</button></div>` : ''}`;
  if ($('execute')) $('execute').onclick = () => update(submit(selected));
}

function equityChart(values) {
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  return `<svg class="equity-chart" viewBox="0 0 1000 108" preserveAspectRatio="none" role="img" aria-label="演示历史日末权益曲线">
    <path d="M0 1H1000 M0 54H1000 M0 107H1000" stroke="var(--line)" vector-effect="non-scaling-stroke"/>
    <polyline points="${values.map((value, i) => `${i * 1000 / (values.length - 1)},${103 - (value - low) * 98 / span}`).join(' ')}" fill="none" stroke="var(--fg)" stroke-width="1.7" vector-effect="non-scaling-stroke"/></svg>`;
}
function table(label, headers, rows) {
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="${label}"><table>
    <thead><tr>${headers.map(header => `<th scope="col">${header}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
}
const equityHistory = dates.map((date, i) =>
  valuation(ledger(seedFills.filter(fill => fill.date <= date)), marksAt(i)).equity);
function renderAccount(book, marks) {
  const { marketValue, equity } = valuation(book, marks);
  const rate = equity / initial - 1;
  $('overview').innerHTML = [
    metric('总权益', money(equity), '虚拟美元'),
    metric('累计收益率', signed(rate), (rate > 0 ? '+' : '') + money(equity - initial), tint(rate)),
    metric('可用现金', money(book.cash), '模拟账户'),
    metric('持仓市值', money(marketValue), '初始资金 ' + money(initial))
  ].join('');
  const holdingRows = symbols.filter(symbol => book.holdings[symbol].qty).map(symbol => {
    const { qty, basis } = book.holdings[symbol];
    const pnl = qty * marks[symbol] - basis;
    return [symbol, qty, money(basis / qty), money(marks[symbol]),
      state.stress ? '止损演练估值' : state.fills.length ? '12-07 09:30 ET' : '12-04 16:00 ET',
      `<span class="${tint(pnl)}">${money(pnl)}</span>`];
  });
  const trades = book.trades.slice().reverse().map(fill => [
    fill.date + ' 09:30 ET', fill.symbol, fill.qty > 0 ? '买入' : '卖出', Math.abs(fill.qty),
    money(fill.price), money(fee), fill.pnl === null ? '—' : money(fill.pnl)
  ]);
  $('account-content').innerHTML = `<p class="meta">日末权益曲线 · ${dates[0]} 至 ${cutoff}（虚拟美元）</p>
    ${equityChart(equityHistory)}<p class="meta">起始 ${money(initial)} · 期末 ${money(equityHistory.at(-1))}</p>
    <h3>持仓明细</h3>${holdingRows.length ? table('持仓明细', ['标的', '数量', '平均成本', '估值价格', '估值时间', '浮动盈亏'], holdingRows) : '<p>当前空仓</p>'}
    <h3>成交明细</h3>${table('成交明细', ['模拟成交时间', '标的', '方向', '股数', '成交价', '费用', '已实现盈亏'], trades)}`;
}
function renderReview(book) {
  const start = last - 5;
  const week = equityHistory.slice(start);
  let peak = week[0], drawdown = 0;
  for (const equity of week) {
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, (peak - equity) / peak);
  }
  const trades = book.trades.filter(fill => fill.date > dates[start] && fill.date <= cutoff);
  const exits = trades.filter(fill => fill.pnl !== null);
  const wins = exits.filter(fill => fill.pnl > 0).length;
  const spy = prices.SPY[last].close / prices.SPY[start].close - 1;
  let signals = 0;
  for (let i = start + 1; i <= last; i++) {
    const snapshot = ledger(seedFills.filter(fill => fill.date <= dates[i]));
    signals += symbols.filter(symbol => getSignal(symbol, i, snapshot.holdings).type).length;
  }
  const rate = week.at(-1) / week[0] - 1;
  $('review-content').innerHTML = `<div class="stats">
    ${metric('周收益率', signed(rate), money(week[0]) + ' → ' + money(week.at(-1)), tint(rate))}
    ${metric('最大回撤', pct(drawdown), '按日末权益计算')}
    ${metric('胜率', exits.length ? pct(wins / exits.length) : '无样本', wins + ' 盈利 / ' + exits.length + ' 笔平仓')}
    ${metric('SPY 同期收益', signed(spy), '价格收益基准', tint(spy))}</div>
    <p class="meta">信号 ${signals} 条 · 成交 ${trades.length} 笔 · 费用 ${money(trades.length * fee)} · 周内风控暂停 0 次</p>
    <p class="note">历史演示未成交原因：示例信号未在开盘前确认。下周待验证：滑点从 0.10% 调到 0.20% 后，净收益会变化多少？</p>
    ${state.rejected.length ? `<p class="meta">本次演练拒绝记录（周报期外） · ${state.rejected.at(-1).reason}</p>` : ''}`;
}

function update(message) {
  const book = currentBook();
  const marks = currentMarks();
  const reason = riskCheck(book, marks);
  if (reason) halt(reason);
  writeStorage('paper-dashboard-state-v1', state);
  $('halt').hidden = !state.halt;
  $('halt').textContent = state.halt ? `风控暂停 · ${state.halt.time} ET · ${state.halt.reason} 调整条件后请在资金权限中手动确认恢复。` : '';
  $('mode').value = state.mode;
  $('mode').disabled = Boolean(state.halt);
  $('risk-status').textContent = { manual: '手动确认', auto: '全自动', pause: '暂停' }[state.mode];
  $('resume').hidden = !state.halt;
  $('restore').hidden = !state.stress;
  for (const field of ['cap', 'order', 'stock', 'loss']) $('limits').elements[field].value = state[field];
  $('order-value').textContent = money(state.cap * state.order / 100);
  $('stock-value').textContent = money(state.cap * state.stock / 100);
  const drop = Math.max(0, 1 - valuation(book, marks).equity / initial);
  $('baseline').textContent = `止损基准 ${money(initial)} · 当前跌幅 ${pct(drop)} · 止损权益 ${money(initial * (1 - state.loss / 100))}`;
  if (message !== undefined) $('feedback').textContent = message;
  renderAccount(book, marks);
  renderSignal(book);
  renderReview(book);
}
$('limits').onsubmit = event => {
  event.preventDefault();
  for (const field of ['cap', 'order', 'stock', 'loss']) state[field] = event.target.elements[field].valueAsNumber;
  update('限额已保存。');
};
$('mode').onchange = event => {
  if (state.halt) return;
  state.mode = event.target.value;
  const messages = state.mode === 'auto' ? symbols.map(submit).filter(Boolean) : [];
  update(messages.join(' ') || '下单模式已更新。');
};
$('test-limit').onclick = () => {
  if (state.halt) return update('当前已风控暂停，请先手动恢复。');
  const price = cents(closeMarks.AAPL * 1.001);
  const qty = Math.floor(state.cap * state.order / 100 / price) + 1;
  const reason = riskCheck(currentBook(), currentMarks(), { symbol: 'AAPL', price, qty });
  halt(reason);
  state.rejected.push({ date: '2026-12-07', reason });
  update('超限演练订单已拒绝。');
};
$('test-loss').onclick = () => {
  state.stress = true;
  update(riskCheck(currentBook(), currentMarks())
    ? '演示估值已下调。恢复演示估值后，仍需手动确认恢复。'
    : '演示估值已下调，当前权益仍高于止损线。');
};
$('restore').onclick = () => {
  state.stress = false;
  update('演示估值已恢复。');
};
$('resume').onclick = () => {
  const reason = riskCheck(currentBook(), currentMarks());
  if (reason) return update('暂不能恢复。' + reason);
  state.halt = null;
  state.mode = 'manual';
  update('已恢复为手动确认模式。');
};

renderMarket();
update();
