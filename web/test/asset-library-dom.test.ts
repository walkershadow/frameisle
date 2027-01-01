import { expect, test } from "bun:test";
import { resolve } from "node:path";

// Motion 在模块初始化时缓存 window 是否存在，DOM 测试结束后不能与服务端渲染共用该实例。
for (const [fixture, count] of [
    ["admin-pose-library-systems", 3],
    ["gallery-entry", 2],
] as const) {
    test(`${fixture} 在独立 DOM 环境运行`, () => {
        const result = Bun.spawnSync([process.execPath, "test", `./test/fixtures/${fixture}.harness.tsx`], { cwd: resolve(import.meta.dir, ".."), timeout: 30000 });
        const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
        expect(result.exitCode, output).toBe(0);
        expect(output).toContain(`${count} pass`);
        expect(output).toContain("0 fail");
    }, 35000);
}
