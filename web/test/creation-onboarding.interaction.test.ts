import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("gift trial and recommendation disclosure use real components", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/creation-onboarding.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 30000 });
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    expect(result.exitCode, output).toBe(0);
    expect(output).toContain("5 pass");
});
