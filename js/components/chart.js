// components/chart.js — Line charts over time, using the bundled Chart.js (js/vendor), loaded
// only when a chart is first shown. Dark-theme styling lives here so every chart looks the same.

let loading = null;

function loadChartJs() {
  if (window.Chart) return Promise.resolve(window.Chart);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = './js/vendor/chart.umd.min.js';
      s.onload = () => resolve(window.Chart);
      s.onerror = () => { loading = null; reject(new Error('Could not load the chart library')); };
      document.head.append(s);
    });
  }
  return loading;
}

const COLORS = { accent: '#4ade80', blue: '#60a5fa', amber: '#fbbf24', muted: '#9aa3b5', grid: '#2e3340' };
export const CHART_COLORS = COLORS;

const shortDate = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const longDate = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// Draws a chart into a new box and returns { node, destroy }.
// series: [{ label, points: [{ x: ms, y }], color, line: true|false, dots: true|false, dashed }]
// yFormat: number → text for axis and tooltip. reverse: flip the y axis (e.g. faster pace on top).
export function timeChart({ series, yFormat = (v) => String(v), reverse = false, height = 220, title }) {
  const canvas = document.createElement('canvas');
  const box = document.createElement('div');
  box.className = 'chart-box';
  box.style.height = height + 'px';
  box.append(canvas);
  const wrap = document.createElement('div');
  wrap.className = 'chart-card';
  if (title) {
    const h = document.createElement('div');
    h.className = 'chart-title';
    h.textContent = title;
    wrap.append(h);
  }
  wrap.append(box);

  let chart = null;
  let destroyed = false;
  loadChartJs().then((Chart) => {
    if (destroyed) return;
    chart = new Chart(canvas, {
      type: 'line',
      data: {
        datasets: series.map((s) => ({
          label: s.label,
          data: s.points,
          borderColor: s.color || COLORS.accent,
          backgroundColor: s.color || COLORS.accent,
          borderWidth: s.line === false ? 0 : 2,
          showLine: s.line !== false,
          pointRadius: s.dots === false ? 0 : 3,
          pointHoverRadius: s.dots === false ? 0 : 5,
          borderDash: s.dashed ? [6, 4] : [],
          tension: 0,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'nearest', intersect: false },
        plugins: {
          legend: { display: series.length > 1, labels: { color: COLORS.muted, boxWidth: 12 } },
          tooltip: {
            callbacks: {
              title: (items) => (items[0] ? longDate(items[0].parsed.x) : ''),
              label: (item) => `${item.dataset.label}: ${yFormat(item.parsed.y)}`,
            },
          },
        },
        scales: {
          x: {
            type: 'linear',
            grid: { color: COLORS.grid },
            ticks: { color: COLORS.muted, maxTicksLimit: 5, callback: (v) => shortDate(v) },
          },
          y: {
            reverse,
            grid: { color: COLORS.grid },
            ticks: { color: COLORS.muted, maxTicksLimit: 6, callback: (v) => yFormat(v) },
          },
        },
      },
    });
  }).catch((err) => {
    box.textContent = err.message;
    box.classList.add('muted', 'small');
  });

  return { node: wrap, destroy: () => { destroyed = true; chart?.destroy(); } };
}

// Points from the last `days` days (null = all).
export function inRange(points, days) {
  if (!days) return points;
  const from = Date.now() - days * 86400000;
  return points.filter((p) => p.x >= from);
}
