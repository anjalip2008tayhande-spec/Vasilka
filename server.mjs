import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import path from 'node:path';
import { collectConcepts } from './learn-concepts.mjs';

const root = process.cwd();
const mime = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml' };

function parseRepo(input) {
  let u;
  try { u = new URL(input); } catch { throw new Error('Enter a valid GitHub repository URL.'); }
  if (u.protocol !== 'https:' || u.hostname.toLowerCase() !== 'github.com') throw new Error('Use an https://github.com/owner/repository URL.');
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts.length < 2 || parts[0].startsWith('.') || parts[1].startsWith('.')) throw new Error('The URL must include an owner and repository name.');
  return { owner: parts[0], repo: parts[1].replace(/\.git$/i, '') };
}

async function gh(url, token) {
  const headers = { 'Accept':'application/vnd.github+json', 'X-GitHub-Api-Version':'2022-11-28', 'User-Agent':'Vasilka-Onboarding-Assistant' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(18000) });
  if (!res.ok) {
    if (res.status === 404) throw new Error('Repository or resource not found. Check the URL and access permissions.');
    if (res.status === 403 || res.status === 429) throw new Error('GitHub API rate limit or access restriction reached. Try again later or provide a token.');
    throw new Error(`GitHub API returned ${res.status}.`);
  }
  return res.json();
}

async function analyze(body) {
  const { owner, repo } = parseRepo(String(body.url || ''));
  const token = String(body.token || '').trim();
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const info = await gh(base, token);
  const [langs, treeRes, issues, pulls] = await Promise.all([
    gh(`${base}/languages`, token).catch(() => ({})),
    gh(`${base}/git/trees/${encodeURIComponent(info.default_branch)}?recursive=1`, token),
    gh(`${base}/issues?state=open&per_page=100`, token).catch(() => []),
    gh(`${base}/pulls?state=open&per_page=20`, token).catch(() => [])
  ]);
  const tree = treeRes.tree || [];
  const docs = tree.filter(x => x.type === 'blob' && /(^|\/)(?:readme|contributing|code_of_conduct|security|architecture|development|install|installation|changelog|roadmap|support|maintain|faq)(?:\.(?:md|markdown|txt))?$|\.(?:md|markdown)$/i.test(x.path)).slice(0, 16);
  const techCandidates = tree.filter(x => x.type === 'blob' && /(^|\/)(package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod|composer\.json|gemfile|dockerfile|docker-compose\.ya?ml|makefile|tsconfig\.json|vite\.config\.[cm]?[jt]s|webpack\.config\.[cm]?[jt]s|\.gitignore|\.prettierrc(?:\.json)?)$|^\.github\/workflows\/[^/]+\.ya?ml$/i.test(x.path)).slice(0, 12);
  const sourceCandidates = tree.filter(x => x.type === 'blob' && /\.(?:[cm]?[jt]sx?|py|go|rs|java|cpp|c|h)$/i.test(x.path)).sort((a,b)=>{
    const priority=p=>/(^|\/)(main|app|server|index|script|api_router|security|models|database|extractor|ml_pipeline)\.[^/]+$/i.test(p)?0:/(^|\/)(test|tests|spec|vendor|node_modules)\//i.test(p)?2:1;
    return priority(a.path)-priority(b.path)||a.path.localeCompare(b.path);
  }).slice(0, 18);
  const markdown = await Promise.all(docs.map(async file => {
    try {
      const d = await gh(`${base}/contents/${file.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(info.default_branch)}`, token);
      const content = Buffer.from(d.content || '', 'base64').toString('utf8');
      return { path:file.path, url:d.html_url || `https://github.com/${owner}/${repo}/blob/${info.default_branch}/${file.path}`, content:content.slice(0, 18000), truncated:content.length > 18000 };
    } catch { return { path:file.path, url:`https://github.com/${owner}/${repo}/blob/${info.default_branch}/${file.path}`, content:'', unavailable:true }; }
  }));
  const techFiles = await Promise.all(techCandidates.map(async file => {
    try {
      const d = await gh(`${base}/contents/${file.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(info.default_branch)}`, token);
      return { path:file.path, url:d.html_url || `https://github.com/${owner}/${repo}/blob/${info.default_branch}/${file.path}`, content:Buffer.from(d.content || '', 'base64').toString('utf8').slice(0,12000), truncated:(d.size||0)>12000 };
    } catch { return { path:file.path, url:`https://github.com/${owner}/${repo}/blob/${info.default_branch}/${file.path}`, content:'', unavailable:true }; }
  }));
  const sourceFiles = await Promise.all(sourceCandidates.map(async file => {
    try {
      const d = await gh(`${base}/contents/${file.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(info.default_branch)}`, token);
      const content = Buffer.from(d.content || '', 'base64').toString('utf8');
      return { path:file.path, url:d.html_url || `https://github.com/${owner}/${repo}/blob/${info.default_branch}/${file.path}`, content:content.slice(0,12000), truncated:content.length>12000 };
    } catch { return { path:file.path, url:`https://github.com/${owner}/${repo}/blob/${info.default_branch}/${file.path}`, content:'', unavailable:true }; }
  }));
  const openIssues = issues.filter(x => !x.pull_request);
  const candidates = openIssues.map(x => {
    const labels = x.labels.map(l => typeof l === 'string' ? l : l.name);
    const text = `${x.title} ${x.body || ''} ${labels.join(' ')}`.toLowerCase();
    let score = labels.some(l => /good first issue|first-timers-only|beginner/i.test(l)) ? 5 : 0;
    if (labels.some(l => /help wanted/i.test(l))) score += 3;
    if (/documentation|\bdocs\b|typo|spelling|broken link/.test(text)) score += 2;
    if (/\b(add|write|improve|fix|expand)\b.{0,35}\b(tests?|coverage)\b|\b(tests?|coverage)\b.{0,35}\b(missing|add|improve|failing|fails)\b/.test(text)) score += 2;
    if (/\b(automation|automated|bot-generated|test issue)\b/.test(text)) score -= 3;
    if (x.assignees?.length) score -= 1;
    return { ...x, score, labels, recent:Date.now() - Date.parse(x.updated_at) < 1000*60*60*24*90 };
  }).sort((a,b) => b.score-a.score || Date.parse(b.updated_at)-Date.parse(a.updated_at)).slice(0, 8);
  const data = {
    generatedAt:new Date().toISOString(), repository: { name:info.name, full_name:info.full_name, description:info.description, html_url:info.html_url, homepage:info.homepage, default_branch:info.default_branch, license:info.license?.spdx_id || null, archived:info.archived, created_at:info.created_at, pushed_at:info.pushed_at, stars:info.stargazers_count, topics:info.topics || [], visibility:info.visibility, language:info.language },
    languages:langs, tree:tree.filter(x=>x.type==='blob'||x.type==='tree').map(x=>({path:x.path,type:x.type})).slice(0,500), treeTruncated:treeRes.truncated, docs, markdown, techFiles, sourceFiles, issues:candidates, openIssueCount:openIssues.length, pulls:pulls.map(p=>({title:p.title,number:p.number,url:p.html_url,updated_at:p.updated_at})),
    communication:{discussions:`https://github.com/${owner}/${repo}/discussions`, issues:`https://github.com/${owner}/${repo}/issues`, community:info.community_health_percentage ?? null}
  };
  data.concepts = collectConcepts(data);
  return data;
}

const server = http.createServer(async (req,res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST' && url.pathname === '/api/analyze') {
    let raw=''; req.on('data',c=>raw+=c); req.on('end',async()=>{ try { const data=await analyze(JSON.parse(raw)); res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}); res.end(JSON.stringify(data)); } catch(e) { res.writeHead(400,{'Content-Type':'application/json','Cache-Control':'no-store'}); res.end(JSON.stringify({error:e.message || 'Analysis failed.'})); } }); return;
  }
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  if (rel.includes('..') || path.isAbsolute(rel)) { res.writeHead(400); res.end(); return; }
  try { const file=await readFile(path.join(root,'public',rel)); res.writeHead(200,{'Content-Type':mime[path.extname(rel)]||'application/octet-stream'}); res.end(file); }
  catch { res.writeHead(404); res.end('Not found'); }
});
server.listen(Number(process.env.PORT)||3000, '0.0.0.0', ()=>console.log(`Vasilka listening on http://localhost:${Number(process.env.PORT)||3000}`));
