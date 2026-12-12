import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));
const localEntitiesDist = resolve(here, "../Entities/dist/index.js");

export default defineConfig({
    resolve: {
        alias: [
            ...(existsSync(localEntitiesDist)
                ? [{ find: /^@mj-biz-apps\/sonar-entities$/, replacement: localEntitiesDist }]
                : []),
        ],
    },
    test: {
        environment: "node",
        include: ["src/**/*.test.ts"],
    },
});
