import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const requireFromPkg = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const repoRootPkg = resolve(here, '../../package.json');
const parentRootPkg = resolve(here, '../../../package.json');
const grandParentRootPkg = resolve(here, '../../../../package.json');
const mainRepoAngularPkg = resolve(here, '../../../../bizapps-sonar/packages/Angular/package.json');
const baseResolvers = [
    requireFromPkg,
    ...(existsSync(repoRootPkg) ? [createRequire(repoRootPkg)] : []),
    ...(existsSync(parentRootPkg) ? [createRequire(parentRootPkg)] : []),
    ...(existsSync(grandParentRootPkg) ? [createRequire(grandParentRootPkg)] : []),
    ...(existsSync(mainRepoAngularPkg) ? [createRequire(mainRepoAngularPkg)] : []),
];
const localEntitiesDist = resolve(here, '../Entities/dist/index.js');

const ANCHOR_PACKAGES = [
    '@angular/core',
    '@angular/common',
    '@angular/forms',
    '@memberjunction/ng-shared',
    '@memberjunction/ng-dashboard-viewer',
    '@memberjunction/ui-primitives-core',
] as const;

function buildResolvers(): NodeRequire[] {
    const all: NodeRequire[] = [...baseResolvers];
    for (const anchor of ANCHOR_PACKAGES) {
        for (const base of baseResolvers) {
            try {
                const entry = realpathSync(base.resolve(anchor));
                all.push(createRequire(entry));
                break;
            } catch {
                // Anchor not resolvable from this base resolver
            }
        }
    }
    return all;
}

const resolvers = buildResolvers();

const SINGLETON_PACKAGES = [
    '@angular/core',
    '@angular/core/testing',
    '@angular/core/primitives/signals',
    '@angular/core/primitives/di',
    '@angular/core/rxjs-interop',
    '@angular/common',
    '@angular/common/testing',
    '@angular/common/http',
    '@angular/compiler',
    '@angular/forms',
    '@angular/platform-browser',
    '@angular/platform-browser/testing',
    '@memberjunction/core',
    '@memberjunction/core-entities',
    '@memberjunction/global',
    '@memberjunction/ng-base-types',
    '@memberjunction/ng-dashboard-viewer',
    '@memberjunction/ng-shared',
    '@memberjunction/ui-primitives-core',
    '@memberjunction/ui-primitives-core/angular',
    'apexcharts',
    'ng-apexcharts',
] as const;

function tryResolveCanonical(pkg: string): string | null {
    for (const resolver of resolvers) {
        try {
            return realpathSync(resolver.resolve(pkg));
        } catch {
            // Try fallback resolver if package is hoisted to workspace root
        }
    }
    return null;
}

function buildExactAliases(packages: readonly string[]): Array<{ find: RegExp; replacement: string }> {
    const aliases: Array<{ find: RegExp; replacement: string }> = [];
    for (const pkg of packages) {
        const resolved = tryResolveCanonical(pkg);
        if (resolved) {
            aliases.push({
                find: new RegExp(`^${pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
                replacement: resolved,
            });
        }
    }
    return aliases;
}

export default defineConfig({
    resolve: {
        alias: [
            ...buildExactAliases(SINGLETON_PACKAGES),
            ...(existsSync(localEntitiesDist)
                ? [{ find: /^@mj-biz-apps\/sonar-entities$/, replacement: localEntitiesDist }]
                : []),
        ],
        dedupe: [
            '@angular/core',
            '@angular/common',
            '@angular/compiler',
            '@angular/forms',
            '@angular/platform-browser',
            '@memberjunction/core',
            '@memberjunction/global',
        ],
    },
    test: {
        include: ['src/**/*.{test,spec}.ts'],
        environment: 'jsdom',
        globals: false,
        server: {
            deps: {
                inline: [
                    /@angular\/cdk/,
                    /@memberjunction\/ng-/,
                    /@memberjunction\/ui-primitives-core/,
                    /\/MJ\/packages\/Angular\//,
                    /\/MJ\/packages\/UI\//,
                ],
            },
        },
    },
});
