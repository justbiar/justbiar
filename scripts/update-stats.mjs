import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'assets');
const LOGIN = 'justbiar';

const QUERY = `query {
  user(login: "${LOGIN}") {
    followers { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      restrictedContributionsCount
    }
    pullRequests { totalCount }
  }
}`;

const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

const fmt = (n) => Number(n || 0).toLocaleString('en-US');

async function fetchStats() {
  let payload;
  if (process.env.GITHUB_TOKEN) {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
        'Content-Type': 'application/json',
        'User-Agent': `${LOGIN}-profile-stats`,
      },
      body: JSON.stringify({ query: QUERY }),
    });
    if (!res.ok) throw new Error(`GitHub GraphQL HTTP ${res.status}`);
    payload = await res.json();
  } else {
    const raw = execFileSync('gh', ['api', 'graphql', '-f', `query=${QUERY}`], { encoding: 'utf8' });
    payload = JSON.parse(raw);
  }
  if (payload.errors?.length) {
    throw new Error(payload.errors.map((e) => e.message).join('; '));
  }
  const user = payload.data?.user;
  if (!user) throw new Error('Missing user data in GraphQL response');

  const repos = user.repositories?.nodes || [];
  const stars = repos.reduce((sum, r) => sum + (r.stargazerCount || 0), 0);
  const commits =
    (user.contributionsCollection?.totalCommitContributions || 0) +
    (user.contributionsCollection?.restrictedContributionsCount || 0);
  const prs = user.pullRequests?.totalCount || 0;
  const repoCount = user.repositories?.totalCount || repos.length;
  const followers = user.followers?.totalCount || 0;

  const langMap = new Map();
  for (const repo of repos) {
    if (repo.name === LOGIN) continue;
    for (const edge of repo.languages?.edges || []) {
      const name = edge?.node?.name;
      const size = edge?.size || 0;
      if (!name || size <= 0) continue;
      const prev = langMap.get(name) || { name, size: 0, color: edge.node.color || '#6B7280' };
      prev.size += size;
      langMap.set(name, prev);
    }
  }

  const topRaw = [...langMap.values()].sort((a, b) => b.size - a.size).slice(0, 5);
  const totalBytes = topRaw.reduce((sum, l) => sum + l.size, 0) || 1;
  const langs = topRaw.map((l) => ({
    ...l,
    pct: (l.size / totalBytes) * 100,
  }));

  // Normalize displayed 1-decimal percentages so they sum cleanly to 100.0
  const rounded = langs.map((l) => Math.round(l.pct * 10) / 10);
  const diff = Math.round((100 - rounded.reduce((s, v) => s + v, 0)) * 10) / 10;
  if (rounded.length) rounded[0] = Math.round((rounded[0] + diff) * 10) / 10;
  langs.forEach((l, i) => {
    l.labelPct = rounded[i].toFixed(1);
  });

  return { stars, commits, prs, repoCount, followers, langs };
}

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif";

const PALETTES = {
  light: {
    outerBg: '#F7F7F8',
    outerBorder: '#E5E7EB',
    cardBg: '#FFFFFF',
    cardBorder: '#E8E8ED',
    tileBg: '#F7F7F8',
    tileBorder: '#ECECF1',
    pillBg: '#F3F4F6',
    pillBorder: '#E5E7EB',
    pillText: '#52525B',
    title: '#111111',
    body: '#52525B',
    muted: '#71717A',
    dot: '#111111',
    ring: '#E4E4E7',
    track: '#ECECF1',
    badgeBg: '#111111',
    badgeFg: '#FFFFFF',
    liveDot: '#16A34A',
    langPalette: ['#111111', '#EC4899', '#8B5CF6', '#3B82F6', '#F59E0B'],
  },
  dark: {
    outerBg: '#0D1117',
    outerBorder: '#21262D',
    cardBg: '#161B22',
    cardBorder: '#30363D',
    tileBg: '#0D1117',
    tileBorder: '#262C36',
    pillBg: '#21262D',
    pillBorder: '#30363D',
    pillText: '#A1A1AA',
    title: '#F4F4F5',
    body: '#A1A1AA',
    muted: '#8B949E',
    dot: '#F4F4F5',
    ring: '#30363D',
    track: '#262C36',
    badgeBg: '#F4F4F5',
    badgeFg: '#111111',
    liveDot: '#22C55E',
    langPalette: ['#F4F4F5', '#F472B6', '#A78BFA', '#60A5FA', '#FBBF24'],
  },
};

function halftoneSphere(cx, cy, R, color) {
  const dots = [];
  const step = 9.5;
  for (let y = -R; y <= R; y += step) {
    for (let x = -R; x <= R; x += step) {
      const d2 = x * x + y * y;
      if (d2 > R * R) continue;
      const z = Math.sqrt(Math.max(0, R * R - d2)) / R;
      // Soft directional light from top-left
      const lx = -0.35;
      const ly = -0.45;
      const lz = 0.82;
      const dotL = Math.max(0, (x / R) * lx + (y / R) * ly + z * lz);
      const r = 0.85 + Math.pow(dotL, 0.9) * 2.15;
      const op = (0.14 + dotL * 0.78).toFixed(2);
      const delay = (-((x + y + 120) / 140)).toFixed(2);
      dots.push(`<circle class="hdot" cx="${(cx + x).toFixed(1)}" cy="${(cy + y).toFixed(1)}" r="${r.toFixed(2)}" fill="${color}" fill-opacity="${op}" style="animation-delay:${delay}s"/>`);
    }
  }
  return dots.join('\n      ');
}

function dialTicks(cx, cy, innerR, outerR, color) {
  const parts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const x1 = cx + Math.cos(a) * innerR;
    const y1 = cy + Math.sin(a) * innerR;
    const x2 = cx + Math.cos(a) * outerR;
    const y2 = cy + Math.sin(a) * outerR;
    const strokeW = i === 0 ? 2 : 1.1;
    const op = i === 0 ? 0.85 : 0.45;
    parts.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="${strokeW}" stroke-opacity="${op}" stroke-linecap="round"/>`);
  }
  return parts.join('\n      ');
}

function spectrumBars(startX, baseY, count, spacing, maxH, gradId) {
  const bars = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const env = Math.sin(t * Math.PI);
    const wave = 0.42 + 0.58 * Math.abs(Math.sin(t * Math.PI * 2.8 + 0.35));
    const h = Math.max(3, Math.round(maxH * env * wave));
    const x = startX + i * spacing;
    const y = baseY - h;
    const delay = (-(i * 0.085)).toFixed(2);
    bars.push(`<rect class="wbar" x="${x.toFixed(1)}" y="${y}" width="2.4" height="${h}" rx="1.2" fill="url(#${gradId})" fill-opacity="${(0.55 + 0.4 * env).toFixed(2)}" style="animation-delay:${delay}s"/>`);
  }
  return bars.join('\n      ');
}

function renderHero(mode) {
  const p = PALETTES[mode];
  const gradId = `heroWave-${mode}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="216" viewBox="0 0 840 216" fill="none" role="img" aria-label="Hi, I'm Biar — Founder of ArfDAO">
  <defs>
    <style>
      .wbar { transform-box: fill-box; transform-origin: 50% 100%; animation: wave 2.2s ease-in-out infinite; }
      @keyframes wave { 0%, 100% { transform: scaleY(0.42); } 50% { transform: scaleY(1.18); } }
      .dial { transform-origin: 702px 108px; animation: spin 36s linear infinite; }
      @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      .hdot { animation: shimmer 3.4s ease-in-out infinite; }
      @keyframes shimmer { 0%, 100% { opacity: 0.72; } 50% { opacity: 1; } }
      .ping { transform-box: fill-box; transform-origin: center; animation: ping 2.6s ease-out infinite; }
      @keyframes ping { 0% { transform: scale(1); opacity: 0.55; } 100% { transform: scale(2.4); opacity: 0; } }
      @media (prefers-reduced-motion: reduce) { .wbar, .dial, .hdot, .ping { animation: none !important; } }
    </style>
    <linearGradient id="${gradId}" x1="42" y1="0" x2="546" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#F59E0B"/>
      <stop offset="28%" stop-color="#F472B6"/>
      <stop offset="52%" stop-color="#EC4899"/>
      <stop offset="74%" stop-color="#8B5CF6"/>
      <stop offset="100%" stop-color="#60A5FA"/>
    </linearGradient>
    <filter id="cardShadow-${mode}" x="-2%" y="-2%" width="104%" height="108%">
      <feDropShadow dx="0" dy="1" stdDeviation="2" flood-color="#000000" flood-opacity="${mode === 'light' ? '0.04' : '0.35'}"/>
    </filter>
  </defs>

  <rect x="0.5" y="0.5" width="839" height="215" rx="20" fill="${p.outerBg}" stroke="${p.outerBorder}"/>
  <rect x="12" y="12" width="816" height="192" rx="14" fill="${p.cardBg}" stroke="${p.cardBorder}" filter="url(#cardShadow-${mode})"/>

  <!-- Status pill -->
  <rect x="42" y="34" width="292" height="24" rx="12" fill="${p.pillBg}" stroke="${p.pillBorder}"/>
  <circle class="ping" cx="56" cy="46" r="3.5" fill="${p.liveDot}"/>
  <circle cx="56" cy="46" r="3.5" fill="${p.liveDot}"/>
  <text x="67" y="50" fill="${p.pillText}" font-family="${FONT}" font-size="10.2" font-weight="600" letter-spacing="0.06em">OPEN SOURCE · AI AGENTS · CRYPTOGRAPHY</text>

  <!-- Heading & subtitle -->
  <text x="42" y="96" fill="${p.title}" font-family="${FONT}" font-size="31" font-weight="700" letter-spacing="-0.03em">Hi, I&apos;m Biar</text>
  <text x="42" y="124" fill="${p.body}" font-family="${FONT}" font-size="13.8" font-weight="400">Founder of ArfDAO — building local-first open-source AI agent tools,</text>
  <text x="42" y="145" fill="${p.body}" font-family="${FONT}" font-size="13.8" font-weight="400">privacy-first crypto infrastructure (FHE / ZKP), and MCP servers.</text>

  <!-- Bottom spectrum waveform -->
  ${spectrumBars(42, 184, 52, 9.7, 22, gradId)}

  <!-- Right radial dial + halftone dotted sphere -->
  <circle cx="702" cy="108" r="76" stroke="${p.ring}" stroke-width="1"/>
  <g class="dial">
    <circle cx="702" cy="108" r="62" stroke="${p.ring}" stroke-width="1" stroke-dasharray="2 4"/>
    ${dialTicks(702, 108, 68, 76, p.dot)}
  </g>
  ${halftoneSphere(702, 108, 52, p.dot)}
</svg>
`;
}

function renderStats(mode, stats) {
  const p = PALETTES[mode];
  const gradId = `statsWave-${mode}`;
  const metrics = [
    { label: 'Stars', value: fmt(stats.stars) },
    { label: 'Commits (1Y)', value: fmt(stats.commits) },
    { label: 'Pull Requests', value: fmt(stats.prs) },
    { label: 'Public Repos', value: fmt(stats.repoCount) },
  ];

  const tileCoords = [
    [34, 72],
    [211, 72],
    [34, 134],
    [211, 134],
  ];

  const tilesSvg = metrics
    .map((m, i) => {
      const [x, y] = tileCoords[i];
      return `<rect x="${x}" y="${y}" width="167" height="52" rx="10" fill="${p.tileBg}" stroke="${p.tileBorder}"/>
  <text x="${x + 14}" y="${y + 21}" fill="${p.muted}" font-family="${FONT}" font-size="11" font-weight="500">${esc(m.label)}</text>
  <text x="${x + 14}" y="${y + 42}" fill="${p.title}" font-family="${FONT}" font-size="19" font-weight="700" letter-spacing="-0.02em">${esc(m.value)}</text>`;
    })
    .join('\n  ');

  // Segmented language bar inside right card (x: 450..806 -> width 356)
  const barX = 450;
  const barY = 74;
  const barW = 356;
  const barH = 12;
  const clipId = `langClip-${mode}`;
  let curX = barX;
  const segs = stats.langs
    .map((l, i) => {
      const w = i === stats.langs.length - 1 ? barX + barW - curX : Math.max(4, (l.pct / 100) * barW);
      const col = p.langPalette[i % p.langPalette.length];
      const seg = `<rect x="${curX.toFixed(1)}" y="${barY}" width="${Math.max(0, w - (i < stats.langs.length - 1 ? 2 : 0)).toFixed(1)}" height="${barH}" fill="${col}"/>`;
      curX += w;
      return seg;
    })
    .join('\n    ');

  // Clean 2-column legend for top 5 languages
  const legendCoords = [
    [450, 120],
    [634, 120],
    [450, 148],
    [634, 148],
    [450, 176],
  ];

  const legendSvg = stats.langs
    .map((l, i) => {
      const [x, y] = legendCoords[i];
      const col = p.langPalette[i % p.langPalette.length];
      const pctX = i === 4 ? 806 : x + 172;
      const lineW = i === 4 ? 356 : 172;
      return `<rect x="${x}" y="${y + 7}" width="${lineW}" height="1" fill="${p.tileBorder}" fill-opacity="0.7"/>
  <circle cx="${x + 5}" cy="${y - 4}" r="4.2" fill="${col}"/>
  <text x="${x + 17}" y="${y}" fill="${p.title}" font-family="${FONT}" font-size="12.5" font-weight="600">${esc(l.name)}</text>
  <text x="${pctX}" y="${y}" text-anchor="end" fill="${p.muted}" font-family="${FONT}" font-size="12" font-weight="500">${esc(l.labelPct)}%</text>`;
    })
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="230" viewBox="0 0 840 230" fill="none" role="img" aria-label="GitHub Overview and Top Languages for ${LOGIN}">
  <defs>
    <style>
      .wbar { transform-box: fill-box; transform-origin: 50% 100%; animation: wave 2.6s ease-in-out infinite; }
      @keyframes wave { 0%, 100% { transform: scaleY(0.45); } 50% { transform: scaleY(1.18); } }
      .spark { animation: glow 3.2s ease-in-out infinite; }
      @keyframes glow { 0%, 100% { opacity: 0.72; } 50% { opacity: 1; } }
      @media (prefers-reduced-motion: reduce) { .wbar, .spark { animation: none !important; } }
    </style>
    <clipPath id="${clipId}">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6"/>
    </clipPath>
    <linearGradient id="${gradId}" x1="450" y1="0" x2="806" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#F59E0B"/>
      <stop offset="35%" stop-color="#EC4899"/>
      <stop offset="70%" stop-color="#8B5CF6"/>
      <stop offset="100%" stop-color="#60A5FA"/>
    </linearGradient>
    <filter id="statsShadow-${mode}" x="-2%" y="-2%" width="104%" height="108%">
      <feDropShadow dx="0" dy="1" stdDeviation="2" flood-color="#000000" flood-opacity="${mode === 'light' ? '0.04' : '0.35'}"/>
    </filter>
  </defs>

  <rect x="0.5" y="0.5" width="839" height="229" rx="20" fill="${p.outerBg}" stroke="${p.outerBorder}"/>

  <!-- Left card: GitHub Overview -->
  <rect x="12" y="12" width="400" height="206" rx="14" fill="${p.cardBg}" stroke="${p.cardBorder}" filter="url(#statsShadow-${mode})"/>
  <rect x="34" y="30" width="26" height="26" rx="7" fill="${p.badgeBg}"/>
  <g class="spark">
    <path d="M41.5 47.5L45 44L47.5 46.5L52.5 41.5" stroke="${p.badgeFg}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="52.5" cy="41.5" r="1.4" fill="${p.badgeFg}"/>
  </g>
  <text x="69" y="48" fill="${p.title}" font-family="${FONT}" font-size="14.5" font-weight="700" letter-spacing="-0.01em">GitHub Overview</text>
  <rect x="310" y="32" width="68" height="22" rx="11" fill="${p.pillBg}" stroke="${p.pillBorder}"/>
  <text x="344" y="47" text-anchor="middle" fill="${p.pillText}" font-family="${FONT}" font-size="10.5" font-weight="600">@${LOGIN}</text>

  ${tilesSvg}

  <text x="34" y="203" fill="${p.muted}" font-family="${FONT}" font-size="10.5">Auto-updated daily · zero external widgets</text>

  <!-- Right card: Top Languages -->
  <rect x="428" y="12" width="400" height="206" rx="14" fill="${p.cardBg}" stroke="${p.cardBorder}" filter="url(#statsShadow-${mode})"/>
  <text x="450" y="48" fill="${p.title}" font-family="${FONT}" font-size="14.5" font-weight="700" letter-spacing="-0.01em">Top Languages</text>
  <rect x="688" y="32" width="118" height="22" rx="11" fill="${p.pillBg}" stroke="${p.pillBorder}"/>
  <text x="747" y="47" text-anchor="middle" fill="${p.pillText}" font-family="${FONT}" font-size="10.2" font-weight="500">Across public repos</text>

  <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6" fill="${p.track}"/>
  <g clip-path="url(#${clipId})">
    ${segs}
  </g>
  ${spectrumBars(450, 99, 44, 8.2, 8, gradId)}

  ${legendSvg}

  <text x="450" y="203" fill="${p.muted}" font-family="${FONT}" font-size="10.5">${fmt(stats.followers)} followers · ${fmt(stats.repoCount)} public repos</text>
</svg>
`;
}

async function main() {
  const stats = await fetchStats();
  fs.mkdirSync(ASSETS, { recursive: true });
  fs.writeFileSync(path.join(ASSETS, 'hero-light.svg'), renderHero('light'));
  fs.writeFileSync(path.join(ASSETS, 'hero-dark.svg'), renderHero('dark'));
  fs.writeFileSync(path.join(ASSETS, 'stats-light.svg'), renderStats('light', stats));
  fs.writeFileSync(path.join(ASSETS, 'stats-dark.svg'), renderStats('dark', stats));
  console.log('Generated SVGs:', stats);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
