// Builds assets/stats.svg from live GitHub data: contribution totals and a
// last-year heatmap. No dependencies. Needs GITHUB_TOKEN (or GH_TOKEN).
// Usage: GITHUB_TOKEN=... node scripts/stats.mjs [login]
import { writeFileSync } from "node:fs";

const login = process.argv[2] || "illonaaddae";
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
if (!token) throw new Error("Set GITHUB_TOKEN or GH_TOKEN");

const query = `query($login:String!){user(login:$login){
  createdAt
  repositories(ownerAffiliations:OWNER, privacy:PUBLIC){totalCount}
  pullRequests(states:MERGED){totalCount}
  contributionsCollection{
    totalCommitContributions totalPullRequestContributions restrictedContributionsCount
    contributionCalendar{totalContributions weeks{contributionDays{contributionCount date}}}
  }}}`;

const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ query, variables: { login } }),
  signal: AbortSignal.timeout(20_000),
});
if (!res.ok) throw new Error(`GitHub API ${res.status}`);
const { data, errors } = await res.json();
if (errors) throw new Error(errors.map((e) => e.message).join("; "));

const u = data.user;
const cal = u.contributionsCollection.contributionCalendar;
const days = cal.weeks.flatMap((w) => w.contributionDays);

// Longest and current daily streaks.
let longest = 0, run = 0;
for (const d of days) { run = d.contributionCount > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
let current = 0;
for (let i = days.length - 1; i >= 0; i--) {
  if (days[i].contributionCount > 0) current++;
  else if (i === days.length - 1) continue; // today may not have activity yet
  else break;
}
const activeDays = days.filter((d) => d.contributionCount > 0).length;

const fmt = (n) => n.toLocaleString("en-US");
const stats = [
  [fmt(cal.totalContributions), "contributions in the last year"],
  [fmt(u.pullRequests.totalCount), "pull requests merged, all time"],
  [`${longest} days`, "longest streak"],
  [`${activeDays} days`, `active, out of the last ${days.length}`],
];

// Heatmap: 53 columns x 7 rows, quantised against the busiest day.
const max = Math.max(...days.map((d) => d.contributionCount), 1);
const shades = ["#0e2a3a", "#0e4f66", "#0e7490", "#22d3ee", "#a5f3fc"];
const level = (c) => (c === 0 ? 0 : Math.min(4, 1 + Math.floor((Math.sqrt(c) / Math.sqrt(max)) * 3.999)));
const cell = 13, gap = 3, gx = 60, gy = 196;
let cells = "";
cal.weeks.forEach((w, x) => w.contributionDays.forEach((d) => {
  const y = new Date(d.date + "T00:00:00Z").getUTCDay();
  const delay = (x * 0.02).toFixed(2);
  cells += `<rect class="c" style="animation-delay:${delay}s" x="${gx + x * (cell + gap)}" y="${gy + y * (cell + gap)}" width="${cell}" height="${cell}" rx="3" fill="${shades[level(d.contributionCount)]}"/>`;
}));

const statX = [60, 340, 620, 900];
const statBlocks = stats.map(([v, l], i) => `
  <g class="rise" style="animation-delay:${0.1 + i * 0.12}s">
    <text x="${statX[i]}" y="112" class="v">${v}</text>
    <text x="${statX[i]}" y="140" class="l">${l}</text>
  </g>`).join("");

const updated = new Date().toISOString().slice(0, 10);
const desc = `${stats.map(([v, l]) => `${v} ${l}`).join(", ")}. Includes private work. Updated ${updated}.`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 360" width="1200" height="360" role="img" aria-labelledby="st sd">
  <title id="st">Illona Addae on GitHub, by the numbers</title>
  <desc id="sd">${desc}</desc>
  <defs>
    <linearGradient id="sbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#03121c"/><stop offset="1" stop-color="#0b3a4f"/></linearGradient>
  </defs>
  <style>
    .k { font: 600 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; fill: #67e8f9; letter-spacing: .08em; }
    .v { font: 700 40px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; fill: #ffffff; }
    .l { font: 400 16px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; fill: #9cc9ef; }
    .f { font: 400 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; fill: #6b93b3; }
    .rise { opacity: 0; animation: rise .8s ease-out forwards; }
    .c { opacity: 0; animation: pop .4s ease-out forwards; }
    @keyframes rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
    @keyframes pop { to { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .rise, .c { animation: none; opacity: 1; } }
  </style>
  <rect width="1200" height="360" rx="20" fill="url(#sbg)"/>
  <text x="60" y="56" class="k">GITHUB ACTIVITY · LAST 12 MONTHS</text>
  ${statBlocks}
  ${cells}
  <text x="960" y="214" class="f">less</text>
  ${shades.map((s, i) => `<rect x="${1000 + i * 18}" y="203" width="13" height="13" rx="3" fill="${s}"/>`).join("")}
  <text x="1094" y="214" class="f">more</text>
  <text x="960" y="252" class="l">Every square is a day.</text>
  <text x="960" y="276" class="l">Brighter means busier.</text>
  <text x="60" y="336" class="f">Public and private work · ${fmt(u.repositories.totalCount)} public repos · current streak ${current} days · updated ${updated}</text>
</svg>
`;

writeFileSync(new URL("../assets/stats.svg", import.meta.url), svg);
console.log(desc);
