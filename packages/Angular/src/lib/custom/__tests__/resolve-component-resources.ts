import { ɵresolveComponentResources as resolveComponentResources } from '@angular/core';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * JIT specs can't load `templateUrl`/`styleUrls` on their own (ngc inlines them at build time).
 * Resolve each URL against the given component directories, first match wins, and hand Angular
 * the file text. Call once before `TestBed.configureTestingModule` for a component with external
 * resources.
 */
export async function ResolveComponentResourcesFrom(componentDirs: string[]): Promise<void> {
    await resolveComponentResources((url: string) => {
        const path = componentDirs.map((dir) => resolve(dir, url)).find((candidate) => existsSync(candidate));
        if (!path) return Promise.reject(new Error(`Component resource not found: ${url}`));
        return Promise.resolve(readFileSync(path, 'utf8'));
    });
}
