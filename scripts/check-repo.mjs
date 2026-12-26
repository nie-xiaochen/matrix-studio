import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { posix } from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding:'utf8', maxBuffer:16*1024*1024 });
if (!existsSync('.git')) {
  console.error('Please run this command from the root of a Git checkout.');
  process.exit(1);
}
const entries = git('ls-files', '--stage', '-z').split('\0').filter(Boolean);
const files = new Set();
const issues = [];
const contents = new Map();
const patterns = [
  [/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/, 'private key'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{25,}|AKIA[0-9A-Z]{16})\b/, 'possible access token'],
  [/\bwx[a-f0-9]{16}\b/i, 'application identifier'],
  [/(?:[a-z]:[\\/]Users[\\/]|\/Users\/|\/home\/)[^/\\\s]+[\\/]/i, 'local user path'],
  [/https?:\/\/[^/\s@]+:[^/\s@]+@/i,'embedded credentials'],
];
for (const entry of entries) {
  const tab = entry.indexOf('\t');
  const [mode,oid,stage] = entry.slice(0,tab).split(' ');
  const path = entry.slice(tab+1);
  files.add(path);
  if (!/^100(644|755)$/.test(mode) || stage !== '0') {
    issues.push([path,'unexpected file mode or unresolved merge']);
    continue;
  }
  if (/(^|\/)(data|node_modules|profiles|uploads|\.npmrc|\.env(\..*)?|\.research|storage[-_]?state.*\.json|cookies.*\.json)(\/|$)|\.(sqlite.*|db|pem|pfx|key|log|har|zip|mov|m4v|mp4)$/i.test(path) && path !== '.env.example') {
    issues.push([path,'unexpected runtime or secret file']);
    continue;
  }
  if (/^docs\/screenshots\/[^/]+\.png$/.test(path)) continue;
  const text = git('cat-file','blob',oid);
  contents.set(path,text);
  if (text.includes('\0')) issues.push([path,'unexpected binary']);
  for (const [pattern,reason] of patterns) if (pattern.test(text)) issues.push([path,reason]);
}
for (const required of ['LICENSE','README.md','SECURITY.md','.env.example','package.json','package-lock.json']) {
  if (!files.has(required)) issues.push([required,'missing repository file']);
}
for (const [path,text] of contents) {
  if (!path.endsWith('.md')) continue;
  for (const match of text.matchAll(/\]\(([^)\s]+)\)|(?:src|srcset|href)="([^"]+)"/g)) {
    const link = (match[1]||match[2]).split('#')[0];
    if (!link || link.includes('://') || link.startsWith('mailto:')) continue;
    const target = posix.join(posix.dirname(path),link);
    if (!files.has(target) && ![...files].some(f=>f.startsWith(target.replace(/\/$/,'')+'/'))) {
      issues.push([path,'missing link: '+link]);
    }
  }
}
if (issues.length) {
  for(const [path,reason] of issues) console.error(path+' — '+reason);
  process.exitCode=1;
} else {
  console.log('Checked '+files.size+' tracked files and local documentation links.');
}