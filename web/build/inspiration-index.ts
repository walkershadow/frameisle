import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import type { Plugin } from "vite";

/** Keep prompt bodies out of the gallery response. Content-addressed details stay cache-safe across releases. */
export function buildInspirationIndex(publicDir: string) {
    const files = new Map<string, string>();
    const entries: Record<string, unknown>[] = [];
    for (const source of ["seedance", "haohaoxue", "youmind"]) {
        const pack = JSON.parse(readFileSync(resolve(publicDir, `inspirations/${source}.json`), "utf8"));
        for (const entry of pack.entries) {
            const body = JSON.stringify(entry);
            const hash = createHash("sha256").update(body).digest("hex").slice(0, 24);
            const detailPath = `/inspirations/details/${hash}.json`;
            files.set(detailPath, body);
            const { prompt: _prompt, originalPrompt: _original, promptZh: _zh, english, ...card } = entry;
            entries.push({ ...card, prompt: "", detailPath, ...(english ? { english: { ...english, prompt: "" } } : {}) });
        }
    }
    files.set("/inspirations/index.json", JSON.stringify({ entries }));
    return files;
}

export function inspirationIndexPlugin(): Plugin {
    let files: Map<string, string>;
    return {
        name: "inspiration-card-index",
        configResolved(config) { files = buildInspirationIndex(config.publicDir); },
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const body = files.get((req.url ?? "").split("?")[0]);
                if (!body) return next();
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.end(body);
            });
        },
        generateBundle() {
            for (const [path, source] of files) this.emitFile({ type: "asset", fileName: path.slice(1), source });
        },
    };
}
