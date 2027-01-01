// Run with "node scripts/clocks.js" and librsvg installed when the design changes.
// Pre-render the 16 picker positions so sending mail needs no graphics runtime.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const folder = new URL('../lib/clocks/', import.meta.url);
mkdirSync(folder, { recursive: true });

function tick(angle, major) {
  const y = major ? 109 : 120;
  return `<path transform="rotate(${angle})" d="M 0 -${y} V -130"
    stroke="${major ? '#f5f5f7' : '#86868b'}" stroke-width="${major ? 5 : 2.2}"/>`;
}

function hand(angle, length, width) {
  return `<g transform="rotate(${angle})" stroke="#f5f5f7">
    <path d="M 0 0 V -36" stroke-width="6"/>
    <path d="M 0 -30 V -${length}" stroke-width="${width}" stroke-linecap="round"/>
  </g>`;
}

for (let t = 9 * 60; t < 17 * 60; t += 30) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="432" height="432" viewBox="-144 -144 288 288">
    <circle r="142" fill="#1d1d1f" stroke="#424245" stroke-width="2"/>
    ${Array.from({ length: 60 }, (_, i) => tick(i * 6, i % 5 === 0)).join('')}
    ${hand(t / 2, 64, 14)}
    ${hand(t % 60 * 6, 99, 11)}
    <circle r="10" fill="#f5f5f7"/><circle r="4" fill="#1d1d1f"/>
  </svg>`;
  const png = execFileSync('rsvg-convert', [], { input: svg });
  writeFileSync(new URL(t + '.png', folder), png);
}
