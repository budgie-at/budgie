import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import linguiConfig from '../../lingui.config.mjs';
import { SUPPORTED_LOCALES } from '../../src/i18n/supported-locales.constant.mjs';

const LANDING_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE_LOCALE = linguiConfig.sourceLocale;
const TRANSLATION_LOCALES = SUPPORTED_LOCALES.filter(locale => locale !== SOURCE_LOCALE);
const TOKEN_PATTERN = /\{\w+\}|<\/?\d+>|<\d+\/>/g;
const USAGE = `Usage:
  node scripts/i18n/translation-batch.mjs extract <locale> --source <path> [--source <path> ...] [--out <file>] [--locales-dir <dir>]
  node scripts/i18n/translation-batch.mjs merge <locale> <file|-> [--locales-dir <dir>]`;

const fail = message => {
    process.stderr.write(`${message}\n`);
    process.exit(1);
};

const placeholderProblem = (text, label) => {
    const tokens = text.match(TOKEN_PATTERN) ?? [];

    if (/[{}]/.test(text.replace(TOKEN_PATTERN, ''))) {
        return `${label} has a malformed or unsupported brace (only {name} and {0} are allowed)`;
    }

    const openTags = [];

    for (const tag of tokens.filter(token => token.startsWith('<') && !token.endsWith('/>'))) {
        if (!tag.startsWith('</')) {
            openTags.push(tag.slice(1));
        } else if (openTags.pop() !== tag.slice(2)) {
            return `${label} has mismatched tags`;
        }
    }

    return openTags.length > 0 ? `${label} has an unclosed tag` : null;
};

const tokenSignature = text => (text.match(TOKEN_PATTERN) ?? []).sort().join(' ');

const translationProblem = (message, translation) =>
    placeholderProblem(message, 'source') ??
    placeholderProblem(translation, 'translation') ??
    (tokenSignature(message) === tokenSignature(translation) ? null : 'placeholders or tags changed');

const messageText = (id, message) => message.message ?? id;

const batchProblem = (catalog, id, translation) => {
    if (id === undefined) {
        return 'Unknown key';
    }

    if (typeof translation !== 'string' || translation.trim() === '') {
        return 'Blank translation';
    }

    return catalog[id].translation === '' ? translationProblem(messageText(id, catalog[id]), translation) : 'Already translated';
};

const readCatalog = (localesDir, locale) => {
    const catalogPath = join(localesDir, locale, 'messages.po');
    const content = readFileSync(catalogPath, 'utf8');
    const catalog = linguiConfig.format.parse(content, { locale, sourceLocale: SOURCE_LOCALE, filename: catalogPath });
    const keyed = new Map();

    for (const [id, message] of Object.entries(catalog)) {
        if (!message.obsolete) {
            const text = messageText(id, message);
            const key = message.context === undefined ? text : `[${message.context}] ${text}`;

            if (keyed.has(key)) {
                fail(`Duplicate batch key ${JSON.stringify(key)}; the catalog cannot be addressed by message text`);
            }

            keyed.set(key, id);
        }
    }

    return { catalogPath, content, catalog, keyed };
};

const extract = (locale, localesDir, sources, out) => {
    if (sources.length === 0) {
        fail(`extract needs at least one --source path or prefix\n${USAGE}`);
    }

    const { catalog, keyed } = readCatalog(localesDir, locale);
    const prefixes = sources.map(source => source.replace(/\/+$/, ''));
    const batch = {};

    for (const [key, id] of keyed) {
        const isInSource = (catalog[id].origin ?? []).some(([file]) =>
            prefixes.some(prefix => file === prefix || file.startsWith(`${prefix}/`))
        );

        if (catalog[id].translation === '' && isInSource) {
            batch[key] = '';
        }
    }

    const serialized = `${JSON.stringify(batch, null, 2)}\n`;

    if (out === undefined) {
        process.stdout.write(serialized);
    } else {
        writeFileSync(out, serialized);
    }

    process.stderr.write(`Extracted ${Object.keys(batch).length} empty ${locale} entries\n`);
};

const merge = (locale, localesDir, inputPath) => {
    const batch = JSON.parse(readFileSync(inputPath === '-' ? 0 : inputPath, 'utf8'));

    if (typeof batch !== 'object' || batch === null || Array.isArray(batch)) {
        fail('Batch must be a JSON object of { message: translation }');
    }

    const { catalogPath, content, catalog, keyed } = readCatalog(localesDir, locale);
    const errors = [];

    for (const [key, translation] of Object.entries(batch)) {
        const id = keyed.get(key);
        const problem = batchProblem(catalog, id, translation);

        if (problem === null) {
            catalog[id].translation = translation;
        } else {
            errors.push(`${problem}: ${JSON.stringify(key)}${typeof translation === 'string' ? ` -> ${JSON.stringify(translation)}` : ''}`);
        }
    }

    if (errors.length > 0) {
        fail(`${errors.join('\n')}\nMerge rejected; ${catalogPath} was not written`);
    }

    writeFileSync(
        catalogPath,
        linguiConfig.format.serialize(catalog, { locale, sourceLocale: SOURCE_LOCALE, filename: catalogPath, existing: content })
    );
    process.stderr.write(`Merged ${Object.keys(batch).length} ${locale} translations\n`);
};

const parseArguments = () => {
    try {
        return parseArgs({
            allowPositionals: true,
            options: {
                source: { type: 'string', multiple: true, default: [] },
                out: { type: 'string' },
                'locales-dir': { type: 'string', default: join(LANDING_ROOT, 'src', 'i18n', 'locales') }
            }
        });
    } catch (error) {
        return fail(`${error.message}\n${USAGE}`);
    }
};

const parsed = parseArguments();
const [command, locale, inputPath, ...extra] = parsed.positionals;
const localesDir = resolve(parsed.values['locales-dir']);

if (!TRANSLATION_LOCALES.includes(locale)) {
    fail(`Locale must be one of ${TRANSLATION_LOCALES.join(', ')}; got ${JSON.stringify(locale)}\n${USAGE}`);
} else if (command === 'extract' && inputPath === undefined) {
    extract(locale, localesDir, parsed.values.source, parsed.values.out);
} else if (command === 'merge' && inputPath !== undefined && extra.length === 0) {
    merge(locale, localesDir, inputPath);
} else {
    fail(USAGE);
}
