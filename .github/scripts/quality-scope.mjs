import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const keys = ['web', 'web_logic', 'previs', 'backend', 'agent', 'payment'];
export function classify(paths, forceFull = false) {
    const result = Object.fromEntries(keys.map(key => [key, false]));
    const full = () => Object.assign(result, Object.fromEntries(keys.map(key => [key, true])));
    if (forceFull) return full();
    for (const path of paths) {
        if (/^(VERSION|CHANGELOG\.md|README(?:\.[^/]+)?|AGENTS\.md|LICENSE)$/.test(path) || /^docs\/.*\.(md|mdx)$/.test(path)) continue;
        if (path.startsWith('web/')) {
            result.web = true;
            if (!/\.(css|scss)$/.test(path)) result.web_logic = true;
            if (/previs|^web\/(package\.json|bun\.lock|vite[^/]*|tsconfig[^/]*|scripts\/)|^web\/src\/(router\.tsx|application\.tsx|main\.tsx|layouts\/|styles\/|themes\/|lib\/|stores\/|services\/|hooks\/|components\/(canvas\/|layout\/|ui\/))/.test(path)) result.previs = true;
        } else if (path.startsWith('backend/')) {
            result.backend = true;
            // Architecture rules also cover imports into the Agent from other domains.
            result.agent = true;
            if (/payment|stripe|^backend\/(Dockerfile|go\.(mod|sum))/.test(path)) result.payment = true;
            if (/previs|canvas|^backend\/internal\/(handler\/|auth\/)/.test(path)) result.previs = result.web = true;
        } else if (path.startsWith('plugin-packages/')) {
            result.backend = true;
            if (/^plugin-packages\/(official-payment-|[^/]*payment[^/]*\.(sh|mjs)$)/.test(path)) result.payment = true;
        } else if (path.startsWith('yingce-agent/')) {
            result.agent = result.backend = true;
        } else {
            // Unknown build/deployment/CI changes must never silently bypass checks.
            full();
        }
    }
    return result;
}

export function ancestorBaseline(candidates, head, git) {
    return candidates.find(sha => /^[a-f0-9]{40}$/.test(sha) && sha !== head && git.isAncestor(sha, head));
}

async function main() {
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const head = git('rev-parse', 'HEAD');
    let base;
    let reason = 'No proven baseline; full checks';
    if (process.env.EVENT_NAME === 'pull_request' && /^[a-f0-9]{40}$/.test(process.env.PR_BASE || '')) {
        try { base = git('merge-base', process.env.PR_BASE, head); reason = 'PR merge base'; } catch { /* Full checks below. */ }
    } else if (process.env.EVENT_NAME === 'push') {
        try {
            const repo = process.env.GITHUB_REPOSITORY;
            if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) throw new Error('Invalid repository');
            const response = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/publish-images.yml/runs?branch=main&event=push&status=success&per_page=100`, {
                headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000),
            });
            if (!response.ok) throw new Error('Baseline unavailable');
            const runs = (await response.json()).workflow_runs;
            base = ancestorBaseline(runs.map(run => run.head_sha), head, {
                isAncestor(sha, target) { try { git('merge-base', '--is-ancestor', sha, target); return true; } catch { return false; } },
            });
            if (base) reason = 'Latest successful ancestral main checks';
        } catch { reason = 'Baseline lookup failed; full checks'; }
    }
    // Deletions and both sides of renames matter to the affected subsystem.
    const paths = base ? git('diff', '--name-only', '--no-renames', '-z', base, head).split('\0').filter(Boolean) : [];
    const scope = classify(paths, !base);
    console.log(JSON.stringify({ base: base || null, head, reason, files: paths.length, scope }, null, 2));
    for (const [key, value] of Object.entries({ ...scope, base: base || '' })) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Validation scope\n${reason}\n\nBase: ${base || 'unavailable (full)'}\n\n${keys.map(key => `- ${key}: ${scope[key] ? 'required' : 'not affected'}`).join('\n')}\n`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
