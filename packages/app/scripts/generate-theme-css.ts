import { readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

registerHooks({
    resolve: (specifier, context, nextResolve) => {
        const isRelative = specifier.startsWith('.');
        const hasExtension = /\.[cm]?[jt]s$/u.test(specifier);

        if (!isRelative || hasExtension) {
            return nextResolve(specifier, context);
        }

        try {
            return nextResolve(`${specifier}.js`, context);
        } catch {
            return nextResolve(`${specifier}/index.js`, context);
        }
    }
});

const { DEFAULT_DARK_PALETTE, DEFAULT_LIGHT_PALETTE, DEFAULT_THEME_SCALES, resolveThemeColors, resolveThemeScales } =
    await import('@budgie/contracts');

const GLOBAL_CSS_FILE = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'src', 'global.css');
const THEME_START = '@theme {';
const LAYER_START = '@layer theme {';

const declarations = (variables: Record<string, string>, indent: string): string =>
    Object.entries(variables)
        .map(([name, value]) => `${indent}${name}: ${value};`)
        .join('\n');

const findBlockEnd = (css: string, start: number): number => {
    let depth = 0;

    for (let index = css.indexOf('{', start); index < css.length; index += 1) {
        depth += css[index] === '{' ? 1 : css[index] === '}' ? -1 : 0;

        if (depth === 0) {
            return index + 1;
        }
    }

    return css.length;
};

const generatedBlocks = [
    `${THEME_START}\n${declarations(resolveThemeScales(DEFAULT_THEME_SCALES), '    ')}\n}`,
    [
        LAYER_START,
        '    :root {',
        '        @variant light {',
        declarations(resolveThemeColors(DEFAULT_LIGHT_PALETTE), '            '),
        '        }',
        '',
        '        @variant dark {',
        declarations(resolveThemeColors(DEFAULT_DARK_PALETTE), '            '),
        '        }',
        '    }',
        '}'
    ].join('\n')
].join('\n\n');

const current = readFileSync(GLOBAL_CSS_FILE, 'utf8');
const start = current.indexOf(THEME_START);
const end = findBlockEnd(current, current.indexOf(LAYER_START));
const next = `${current.slice(0, start)}${generatedBlocks}${current.slice(end)}`;

if (process.argv.includes('--check')) {
    if (next !== current) {
        process.stderr.write('global.css theme tokens are stale: run pnpm --filter @budgie-at/app theme:css\n');
        process.exitCode = 1;
    }
} else {
    writeFileSync(GLOBAL_CSS_FILE, next);
}
