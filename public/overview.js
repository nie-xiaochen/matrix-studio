// Overview illustrations and charts are generated locally from the current state.
// Layered vector icons rendered in the dashboard's own color palette.
export function tileArtwork(tone) {
  const [light, mid, deep] = ({
    blue: ['#a6adff','#695bf8','#4632c9'], green: ['#7ce9d3','#19c4a5','#0a968f'],
    amber: ['#ffd98c','#ffad3d','#ed7522'], red: ['#ffa9bd','#fc7084','#d93e65'],
  })[tone];
  const paint = 'url(#coat-' + tone + ')';
  const side = 'url(#edge-' + tone + ')';
  const layer = '<path d="M13 34Q9 32 13 29L45 13Q50 10 55 13L87 29Q91 32 87 34L55 51Q50 54 45 51Z"/>';
  const disk = '<circle cx="49" cy="43" r="28"/>';
  const triangle = '<path d="M43 18Q50 8 57 18L84 62Q89 73 76 73H24Q11 73 16 62Z"/>';
  const shape = tone === 'red' ? triangle : disk;
  const face = tone === 'green' ? '<path d="m36 43 9 9 17-19"/>' :
    tone === 'amber' ? '<path d="M49 25v18l12 6"/><circle cx="49" cy="43" r="1"/>' :
    '<path d="M50 34v15m0 11v.5"/>';
  return `<svg viewBox="0 0 100 92" class="tile-art stat-icon ${tone}" aria-hidden="true">
    <defs>
      <linearGradient id="coat-${tone}" x1=".2" y1="0" x2=".8" y2="1">
        <stop stop-color="${light}"/><stop offset=".78" stop-color="${mid}"/><stop offset="1" stop-color="${mid}"/>
      </linearGradient>
      <linearGradient id="edge-${tone}"><stop stop-color="${deep}"/><stop offset=".7" stop-color="${mid}"/><stop offset="1" stop-color="${deep}"/></linearGradient>
      <radialGradient id="blur-${tone}"><stop stop-color="${mid}" stop-opacity=".4"/><stop offset="1" stop-color="${mid}" stop-opacity="0"/></radialGradient>
    </defs>
    <ellipse cx="51" cy="80" rx="42" ry="10" fill="url(#blur-${tone})"/>
    <path fill="${light}" d="M12 17q1 5 5 5-4 1-5 6-1-5-5-6 4 0 5-5M87 5q1 7 7 7-6 1-7 8-1-7-7-8 6 0 7-7"/>
    ${tone === 'blue' ? [28,14,0].map((y,i)=>`<g transform="translate(0 ${y})" opacity="${[.48,.76,1][i]}">
      <g transform="translate(0 5)" fill="${side}">${layer}</g>
      <g fill="${paint}" stroke="white" stroke-opacity=".65">${layer}</g></g>`).join('') :
      `<g transform="rotate(${tone==='amber' ? 12 : -10} 50 46)">
        <g transform="translate(5 4)" fill="${side}">${shape}</g>
        <g fill="${paint}" stroke="white" stroke-opacity=".5" stroke-width="1.4">${shape}</g>
        <g fill="none" stroke="white" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${face}</g>
      </g>`}
  </svg>`;
}

const platformColors = ['#6956ed','#fa7897','#ffaf4c','#46a5ff','#2bc6a3'];
const dateKey = date => [date.getFullYear(),date.getMonth()+1,date.getDate()].join('-');

export function summarizeRange(tasks, length, now = new Date()) {
  const days = Array.from({length}, (_,i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - length + i + 1);
    return { key: dateKey(date), label: `${date.getMonth()+1}/${date.getDate()}`, created: 0, success: 0 };
  });
  const byDate = new Map(days.map(d => [d.key, d]));
  const totals = new Map();
  for (const task of tasks) {
    const day = byDate.get(dateKey(new Date(task.createdAt)));
    if (!day) continue;
    day.created++;
    if (task.status === 'published') day.success++;
    const platform = task.platform || 'douyin';
    totals.set(platform, (totals.get(platform) ?? 0) + 1);
  }
  return {days, totals};
}

// Horizontal tangents avoid overshooting the daily counts between samples.
function trendPath(points) {
  return points.reduce((path, [x, y], i) => {
    if (!i) return `M${x} ${y}`;
    const [px, py] = points[i-1];
    const middle = (px + x) / 2;
    return path + ` C${middle} ${py} ${middle} ${y} ${x} ${y}`;
  }, '');
}

function trendPlot(values) {
  const maximum = Math.max(...values.map(day => day.created));
  const step = Math.max(1, Math.ceil(maximum / 4));
  const width = 600;
  const x = i => width * i / (values.length - 1);
  const traces = ['created','success'].map(field => {
    const points = values.map((day,i) => [x(i), 160 - day[field] * 40 / step]);
    const path = trendPath(points);
    return `<g class="trace-${field}">
      <defs><linearGradient id="wash-${field}" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="currentColor" stop-opacity=".21"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/>
      </linearGradient></defs>
      <path fill="url(#wash-${field})" d="${path} L600 160H0Z"/>
      <path d="${path}" fill="none" stroke="currentColor" stroke-width="2.6" vector-effect="non-scaling-stroke"/>
      ${values.length===7 ? points.map(([cx,cy])=>`<circle cx="${cx}" cy="${cy}" r="3.4" stroke-width="2.2" stroke="currentColor" fill="var(--surface)" vector-effect="non-scaling-stroke"/>`).join('') : ''}
    </g>`;
  }).join('');
  return `<div class="plot">
    ${[4,3,2,1,0].map(n=>`<div class="grid-line" style="bottom:${n*25}%"><span>${n*step}</span></div>`).join('')}
    <svg viewBox="0 0 600 160" preserveAspectRatio="none" aria-hidden="true">${traces}</svg>
    ${values.map((day,i)=>{
      const position = x(i)/6;
      const tick = values.length===7 || i%5===0 && i<26 || i===29;
      return `<div class="sample" style="left:${position}%;width:${100/(values.length-1)}%" tabindex="0" role="img"
        aria-label="${day.label}，新建 ${day.created}，已发布 ${day.success}">
        ${tick ? `<span class="tick">${day.label}</span>` : ''}
        <span class="chart-tip ${position<25?'at-start':position>75?'at-end':''}" aria-hidden="true">
          <b>${day.label}</b><span>新建任务 <b>${day.created}</b></span><span>其中已发布 <b>${day.success}</b></span>
        </span>
      </div>`;
    }).join('')}
  </div>`;
}

function distribution(totals, registry, esc) {
  const sum = Array.from(totals.values()).reduce((a,b)=>a+b,0);
  let offset = 0;
  const platforms = Object.values(registry).map(({id,name},i) => {
    const value = totals.get(id) || 0;
    const percent = sum ? 100*value/sum : 0;
    const color = platformColors[i % platformColors.length];
    const gap = percent===100 ? 0 : Math.min(percent/4, .85);
    const arc = value ? `<circle cx="60" cy="60" r="47" pathLength="100" stroke="${color}"
      stroke-dasharray="${percent-gap} ${100-percent+gap}" stroke-dashoffset="-${offset}"/>` : '';
    offset += percent;
    return {arc, row:`<div><i style="background:${color}"></i>${esc(name)}<strong>${value}</strong></div>`};
  });
  return `<div class="distribution">
    <div class="donut"><svg viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke-width="14">
      <circle cx="60" cy="60" r="47" stroke="var(--surface-soft)"/>${platforms.map(p=>p.arc).join('')}
    </svg><div><strong>${sum}</strong>新建任务</div></div>
    <div class="distribution-legend">${platforms.map(p=>p.row).join('')}</div>
  </div>`;
}

export function reportPanels(tasks, days, registry, esc) {
  const range = summarizeRange(tasks, days);
  const capped = tasks.length >= 200;
  return `<section class="panel trend-panel">
      <div class="board-head"><h2>发布趋势</h2>
        <div class="segmented" role="group" aria-label="趋势与分布统计周期">
          ${[7,30].map(n=>`<button data-action="period" data-days="${n}" aria-pressed="${days===n}">近 ${n} 天</button>`).join('')}
        </div>
      </div>
      <div class="chart-key"><span>新建任务</span><span>其中已发布</span><small>${capped?'最近 200 条 · ':''}按创建日期</small></div>
      ${trendPlot(range.days)}
    </section>
    <section class="panel distribution-panel">
      <div class="board-head"><h2>平台分布</h2><small>近 ${days} 天${capped?' · 最近 200 条':''}</small></div>
      ${distribution(range.totals, registry, esc)}
    </section>`;
}
