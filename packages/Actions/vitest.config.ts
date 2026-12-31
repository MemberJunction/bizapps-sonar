import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));
const localEntitiesDist = resolve(here, "../Entities/dist/index.js");
const localEngineDist = resolve(here, "../Engine/dist/index.js");

export default defineConfig({
    resolve: {
        alias: [
            ...(existsSync(localEntitiesDist)
                ? [{ find: /^@mj-biz-apps\/sonar-entities$/, replacement: localEntitiesDist }]
                : []),
            ...(existsSync(localEngineDist)
                ? [{ find: /^@mj-biz-apps\/sonar-engine$/, replacement: localEngineDist }]
                : []),
        ],
    },
    test: {
        environment: "node",
        include: ["src/**/*.test.ts"],
    },
});
