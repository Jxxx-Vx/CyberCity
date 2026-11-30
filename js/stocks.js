// stocks.js — Fetches SPY, Gold, Bitcoin prices + draws sparkline graphs

const YAHOO_BASE = 'https://query1.finance.yahoo.com/v8/finance/chart/';

const TICKERS = [
  { symbol: 'SPY',     query: 'SPY',     priceEl: 'spy-price',  changeEl: 'spy-change',  canvasEl: 'spy-spark'  },
  { symbol: 'GOLD',    query: 'GC=F',    priceEl: 'gold-price', changeEl: 'gold-change', canvasEl: 'gold-spark' },
  { symbol: 'BTC',     query: 'BTC-USD',  priceEl: 'btc-price',  changeEl: 'btc-change',  canvasEl: 'btc-spark'  },
];

let stocksInterval = null;

export function initStocks() {
  fetchAll();
  stocksInterval = setInterval(fetchAll, 5 * 60 * 1000);
}

export function pauseStocks() {
  clearInterval(stocksInterval);
  stocksInterval = null;
}

export function resumeStocks() {
  if (stocksInterval) return;
  stocksInterval = setInterval(fetchAll, 5 * 60 * 1000);
}

function fetchAll() {
  for (const ticker of TICKERS) {
    fetchTicker(ticker);
  }
}

async function fetchTicker(ticker) {
  try {
    const url = `${YAHOO_BASE}${encodeURIComponent(ticker.query)}?interval=1d&range=1mo`;
    const res = await fetch(url);
    if (!res.ok) return;  // 429/404/etc. — keep last good values, don't clobber

    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const closeSeries = result?.indicators?.quote?.[0]?.close;
    if (!result?.meta || !Array.isArray(closeSeries)) return;

    const meta = result.meta;
    const closes = closeSeries.filter(v => v != null);

    if (closes.length === 0) return;

    const currentPrice = meta.regularMarketPrice;
    const prevClose = meta.previousClose || closes[closes.length - 2] || currentPrice;
    const change = ((currentPrice - prevClose) / prevClose) * 100;

    // Update price
    const priceEl = document.getElementById(ticker.priceEl);
    priceEl.textContent = formatPrice(currentPrice, ticker.symbol);

    // Update change badge
    const changeEl = document.getElementById(ticker.changeEl);
    const isUp = change >= 0;
    changeEl.textContent = (isUp ? '+' : '') + change.toFixed(2) + '%';
    changeEl.className = 'stock-change ' + (isUp ? 'up' : 'down');

    // Draw sparkline
    drawSparkline(ticker.canvasEl, closes, isUp);
  } catch {
    // Silently fail — stocks are non-critical
  }
}

function formatPrice(price, symbol) {
  if (symbol === 'BTC') {
    return '$' + price.toLocaleString('en-US', { maximumFractionDigits: 0 });
  }
  return '$' + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function drawSparkline(canvasId, prices, isUp) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  if (prices.length < 2) return;  // need ≥2 points to span a line (avoids /0 in stepX)

  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const range = max - min || 1;
  const pad = 2;

  const stepX = (w - pad * 2) / (prices.length - 1);

  // Gradient fill under the line
  const gradient = ctx.createLinearGradient(0, 0, 0, h);
  if (isUp) {
    gradient.addColorStop(0, 'rgba(57, 255, 20, 0.15)');
    gradient.addColorStop(1, 'rgba(57, 255, 20, 0.0)');
  } else {
    gradient.addColorStop(0, 'rgba(255, 45, 123, 0.15)');
    gradient.addColorStop(1, 'rgba(255, 45, 123, 0.0)');
  }

  // Build path
  ctx.beginPath();
  for (let i = 0; i < prices.length; i++) {
    const x = pad + i * stepX;
    const y = pad + (1 - (prices[i] - min) / range) * (h - pad * 2);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }

  // Stroke the line
  ctx.strokeStyle = isUp ? '#39ff14' : '#ff2d7b';
  ctx.lineWidth = 1.5;
  ctx.shadowColor = isUp ? 'rgba(57, 255, 20, 0.5)' : 'rgba(255, 45, 123, 0.5)';
  ctx.shadowBlur = 4;
  ctx.stroke();

  // Fill area under curve
  ctx.shadowBlur = 0;
  const lastX = pad + (prices.length - 1) * stepX;
  ctx.lineTo(lastX, h);
  ctx.lineTo(pad, h);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();
}
