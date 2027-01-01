// 圖表：明細的圓環（SPEC 3.5）、對帳的帳戶存款折線圖（SPEC 3.6）。自己用 SVG 畫

// 前 6 個是日常分類，後 10 個是不分類的。編號由 calc.js 的 breakdown 決定，兩邊的數量要一樣
export const PALETTE = ['#3fb950', '#a99be0', '#3987e5', '#d29922', '#d55181', '#6e7681',
  '#90f0e0', '#9030c0', '#e6d84a', '#208020', '#f0b0b0', '#5040f0', '#e040d0', '#b06020', '#30d0f0', '#a0a090'];
export const colorOf = (index) => PALETTE[index];

// parts：[{ ratio, colorIndex }]，從 12 點鐘方向順時針
export function donutSvg(parts, label) {
  const R = 62;
  const C = 2 * Math.PI * R;
  let from = 0;
  const arcs = parts.map((p) => {
    const gap = parts.length > 1 ? 2 : 0;
    const arc = `<circle cx="74" cy="74" r="${R}" fill="none" stroke="${colorOf(p.colorIndex)}" stroke-width="20"
      stroke-dasharray="${Math.max(1, p.ratio * C - gap).toFixed(2)} ${C.toFixed(2)}" transform="rotate(${(from * 360 - 90).toFixed(2)} 74 74)"/>`;
    from += p.ratio;
    return arc;
  });
  return `<svg width="148" height="148" viewBox="0 0 148 148" role="img" aria-label="${label}">${arcs.join('')}</svg>`;
}

// points：[{ label, bank, actual }]，沒對帳的期 bank、actual 是 null（線在那裡斷開）
export function savingsChart(points, selected) {
  const W = 342;
  const values = points.flatMap((p) => (p.bank === null ? [] : [p.bank, p.actual]));
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo) * 0.1 || 1000;
  const x = (i) => (points.length === 1 ? W / 2 : 18 + (i / (points.length - 1)) * (W - 36));
  const y = (v) => 150 - ((v - lo + pad) / (hi - lo + pad * 2)) * 140;
  const line = (key, color) => {
    let d = '';
    points.forEach((p, i) => {
      if (p[key] === null) return;
      d += `${i > 0 && points[i - 1][key] !== null ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`;
    });
    const dots = points.map((p, i) => (p[key] === null ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(p[key]).toFixed(1)}" r="${i === selected ? 6 : 4}" fill="${color}"/>`)).join('');
    return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.5"/>${dots}`;
  };
  const step = points.length > 7 ? 2 : 1;   // 期數多時，月份標籤隔一個顯示，不會擠在一起
  const labels = points.map((p, i) => ((points.length - 1 - i) % step ? '' : `<text x="${x(i).toFixed(1)}" y="172">${p.label}</text>`)).join('');
  const w = points.length === 1 ? W : (W - 36) / (points.length - 1);
  const hits = points.map((p, i) => `<rect class="hit" data-action="point" data-i="${i}" x="${(x(i) - w / 2).toFixed(1)}" y="0" width="${w.toFixed(1)}" height="180"/>`).join('');
  const cross = selected === null ? '' : `<line x1="${x(selected)}" x2="${x(selected)}" y1="4" y2="150" stroke="#30363d"/>`;
  return `<svg class="chart" viewBox="0 0 ${W} 180" role="img" aria-label="最近 ${points.length} 期的主帳戶和實際還有，詳細數字在下方表格">
    <path d="M0 10H${W}M0 80H${W}" stroke="#21262d"/><path d="M0 150H${W}" stroke="#30363d"/>${cross}
    ${line('bank', '#8b949e')}${line('actual', '#3fb950')}${labels}${hits}</svg>`;
}
