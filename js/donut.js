// 首頁圓環（SPEC 4.4）：自己用 SVG 畫
// 一整圈 = 可以花。從 12 點鐘方向順時針：已花（灰）→ 還剩（綠）→ 留給約會（粉紅）
// 白線 = 今天在這一期的位置；可以花 ≤ 0 或超支時整圈紅色；出差時畫虛線

const SIZE = 272;
const R = 120;
const STROKE = 16;
const C = 2 * Math.PI * R;

// parts：calc.ringParts 的結果；elapsed：已過天數 ÷ D（0～1）
export function ringSvg(parts, elapsed, label) {
  const circle = (color, from, len) => (len <= 0 ? '' : `
    <circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${R}" fill="none" stroke="${color}" stroke-width="${STROKE}"
      stroke-dasharray="${(len * C).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-from * C).toFixed(2)}"
      transform="rotate(-90 ${SIZE / 2} ${SIZE / 2})"/>`);

  let arcs;
  if (parts.red) {
    arcs = `<circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${R}" fill="none" stroke="var(--red)" stroke-width="${STROKE}"/>`;
  } else {
    arcs = `<circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${R}" fill="none" stroke="#21262d" stroke-width="${STROKE}"/>`
      + circle('var(--border)', 0, parts.spent)
      + circle('var(--green)', parts.spent, parts.green)
      + circle('var(--pink)', parts.spent + parts.green, parts.pink);
  }
  const tick = elapsed > 0 ? `
    <line x1="${SIZE / 2}" y1="4" x2="${SIZE / 2}" y2="30" stroke="var(--text)" stroke-width="3"
      transform="rotate(${(elapsed * 360).toFixed(1)} ${SIZE / 2} ${SIZE / 2})"/>` : '';
  return `<svg viewBox="0 0 ${SIZE} ${SIZE}" role="img" aria-label="${label}">${arcs}${tick}</svg>`;
}

// 出差中、回來還沒對帳：灰色虛線圓
export function dashedRingSvg() {
  return `<svg viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true">
    <circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${R}" fill="none" stroke="#484f58" stroke-width="2" stroke-dasharray="6 8"/></svg>`;
}
