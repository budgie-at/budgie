import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { normalizeIconSearchText } from '../src/@generic/utils/normalize-icon-search-text.util.ts';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(SCRIPT_DIR, '..');
const SEARCH_INDEX_FILE = join(APP_DIR, 'src', '@generic', 'constant', 'icon-search-index.json');
const EMOJIBASE_DIR = join(APP_DIR, 'node_modules', 'emojibase-data');
const KEYWORDS_DIR = join(SCRIPT_DIR, 'icon-keywords');
const EXTRA_TAGS_FILE = join(SCRIPT_DIR, 'icon-tags.json');
const LEGACY_MAPPING_FILE = join(SCRIPT_DIR, 'icon-legacy-mapping.json');
const SEARCH_KEYWORDS_FILE = join(SCRIPT_DIR, 'icon-search-keywords.json');
const REPO_DIR = resolve(APP_DIR, '../..');
const CORE_GLYPHS_FILE = join(APP_DIR, 'src', '@generic', 'constant', 'reicon-core-glyphs.constant.ts');
const CATALOG_GLYPHS_FILE = join(APP_DIR, 'src', '@generic', 'constant', 'reicon-catalog-glyphs.constant.ts');
const CORE_SCAN_SKIP_DIRS = new Set(['node_modules', 'locales', 'dist', '.next', 'landing', 'scripts', 'test']);
const CORE_SCAN_SKIP_FILES = new Set([
    'reicon-icon-name.enum.ts',
    'user-icon-name.enum.ts',
    'legacy-reicon-icons.constant.ts',
    'reicon-glyphs.constant.ts',
    'reicon-core-glyphs.constant.ts',
    'reicon-catalog-glyphs.constant.ts',
    'icon-search-index.json'
]);
const CONTRACTS_DIR = resolve(APP_DIR, '../contracts/src/@generic');
const REICON_DIR = join(APP_DIR, 'node_modules', 'reicon-react-native');
const REICON_INDEX_FILE = join(REICON_DIR, 'index.d.ts');
const FILLED_ICON_NAMES = ['Star'];
const EMOJI_LANGUAGES = ['en', 'uk', 'de', 'es', 'fr'];
const EMOJI_COMPONENT_GROUP = 2;
const MIN_TRANSLATED_WORD_LENGTH = 3;
const StringArrayRecordSchema = Schema.Record(Schema.String, Schema.Array(Schema.String));
const StringRecordSchema = Schema.Record(Schema.String, Schema.String);

const EmojibaseDataSchema = Schema.Array(
    Schema.Struct({
        emoji: Schema.String,
        label: Schema.String,
        tags: Schema.optional(Schema.Array(Schema.String)),
        group: Schema.optional(Schema.Number)
    })
);

const joinKeywords = (phrases: readonly string[]): string =>
    [...new Set(phrases.map(normalizeIconSearchText).filter(phrase => phrase.length > 0 && !phrase.includes('|')))].join('|');

const joinKeywordSections = (namePhrases: readonly string[], otherPhrases: readonly string[]): string =>
    `${joinKeywords(namePhrases)}||${joinKeywords(otherPhrases)}`;

const readWordTranslations = (): Record<string, string[]>[] =>
    existsSync(KEYWORDS_DIR)
        ? readdirSync(KEYWORDS_DIR)
              .filter(fileName => fileName.endsWith('.json'))
              .sort()
              .map(fileName => {
                  return Schema.decodeUnknownSync(StringArrayRecordSchema)(JSON.parse(readFileSync(join(KEYWORDS_DIR, fileName), 'utf8')));
              })
        : [];

const splitKeywordSection = (section: string): string[] => section.split('|').filter(isNotEmptyString);

const splitIconName = (name: string): string =>
    name.replaceAll(/([a-z0-9])([A-Z])/gu, '$1 $2').replaceAll(/([A-Z])([A-Z][a-z])/gu, '$1 $2');

const buildIconKeywords = (existingKeywords: string, extraTags: readonly string[]): string => {
    const [existingNameKeywords = '', existingOtherKeywords = ''] = existingKeywords.split('||');

    return joinKeywordSections(splitKeywordSection(existingNameKeywords), [...splitKeywordSection(existingOtherKeywords), ...extraTags]);
};

const buildIconIndex = (names: readonly string[], legacyMapping: Record<string, string>): [string, string][] => {
    const extraTagsByName = Schema.decodeUnknownSync(StringArrayRecordSchema)(JSON.parse(readFileSync(EXTRA_TAGS_FILE, 'utf8')));
    const legacyKeywords = Schema.decodeUnknownSync(StringRecordSchema)(JSON.parse(readFileSync(SEARCH_KEYWORDS_FILE, 'utf8')));
    const aliasesByName = new Map<string, string[]>();

    for (const [legacyName, name] of Object.entries(legacyMapping)) {
        aliasesByName.set(name, [...(aliasesByName.get(name) ?? []), legacyName]);
    }

    return names.map(name => {
        const aliases = aliasesByName.get(name) ?? [];
        const keywords = aliases.map(alias => buildIconKeywords(legacyKeywords[alias] ?? '', extraTagsByName[alias] ?? []));
        const namePhrases = keywords.flatMap(value => splitKeywordSection(value.split('||')[0]));
        const otherPhrases = keywords.flatMap(value => splitKeywordSection(value.split('||')[1] ?? ''));

        return [
            `reicon:${name}`,
            joinKeywordSections(
                [splitIconName(name), name, ...aliases.flatMap(alias => [splitIconName(alias), alias]), ...namePhrases],
                [...otherPhrases, ...(extraTagsByName[name] ?? [])]
            )
        ];
    });
};

const enumKey = (name: string): string => splitIconName(name).replaceAll(' ', '_').toUpperCase();

const generateCatalog = (names: readonly string[], legacyMapping: Record<string, string>): void => {
    writeFileSync(
        join(CONTRACTS_DIR, 'enum', 'reicon-icon-name.enum.ts'),
        `export enum ReiconIconNameEnum {\n${names.map(name => `    ${enumKey(name)} = 'reicon:${name}'`).join(',\n')}\n}\n`
    );

    writeFileSync(
        join(APP_DIR, 'src/@generic/constant/legacy-reicon-icons.constant.ts'),
        `import { ReiconIconNameEnum } from '@budgie/contracts';\n\nimport type { UserIconNameEnum } from '@budgie/contracts';\n\nexport const LEGACY_REICON_ICONS = {\n${Object.entries(
            legacyMapping
        )
            .sort(([first], [second]) => first.localeCompare(second, 'en'))
            .map(([legacyName, name]) => `    ${legacyName}: ReiconIconNameEnum.${enumKey(name)}`)
            .join(',\n')}\n} satisfies Record<UserIconNameEnum, ReiconIconNameEnum>;\n`
    );
};

const toGlyphAttributeName = (name: string): string => name.replaceAll(/-([a-z])/gu, (_, letter: string) => letter.toUpperCase());

const readGlyphNumber = (attributes: Record<string, string>, name: string): number => Number(attributes[name] ?? 0);

const buildEllipsePathData = (centerX: number, centerY: number, radiusX: number, radiusY: number): string =>
    `M${centerX - radiusX} ${centerY}A${radiusX} ${radiusY} 0 1 0 ${centerX + radiusX} ${centerY}A${radiusX} ${radiusY} 0 1 0 ${centerX - radiusX} ${centerY}Z`;

const buildPointsPathData = (points: string, isClosed: boolean): string => {
    const [first = '', ...rest] = (points.trim().match(/-?[\d.]+(?:e-?\d+)?/giu) ?? []).reduce<string[]>(
        (pairs, value, index) => (index % 2 === 0 ? [...pairs, value] : [...pairs.slice(0, -1), `${pairs.at(-1)} ${value}`]),
        []
    );

    return `M${first}${rest.map(point => `L${point}`).join('')}${isClosed ? 'Z' : ''}`;
};

const buildRectPathData = (attributes: Record<string, string>): string => {
    const x = readGlyphNumber(attributes, 'x');
    const y = readGlyphNumber(attributes, 'y');
    const width = readGlyphNumber(attributes, 'width');
    const height = readGlyphNumber(attributes, 'height');
    const radiusX = Math.min(Number(attributes.rx ?? attributes.ry ?? 0), width / 2);
    const radiusY = Math.min(Number(attributes.ry ?? attributes.rx ?? 0), height / 2);

    if (radiusX === 0 || radiusY === 0) {
        return `M${x} ${y}H${x + width}V${y + height}H${x}Z`;
    }

    const corner = `A${radiusX} ${radiusY} 0 0 1`;

    return `M${x + radiusX} ${y}H${x + width - radiusX}${corner} ${x + width} ${y + radiusY}V${y + height - radiusY}${corner} ${x + width - radiusX} ${y + height}H${x + radiusX}${corner} ${x} ${y + height - radiusY}V${y + radiusY}${corner} ${x + radiusX} ${y}Z`;
};

const GLYPH_SHAPES: Record<
    string,
    { readonly geometry: readonly string[]; readonly build: (attributes: Record<string, string>) => string }
> = {
    circle: {
        geometry: ['cx', 'cy', 'r'],
        build: attributes =>
            buildEllipsePathData(
                readGlyphNumber(attributes, 'cx'),
                readGlyphNumber(attributes, 'cy'),
                readGlyphNumber(attributes, 'r'),
                readGlyphNumber(attributes, 'r')
            )
    },
    ellipse: {
        geometry: ['cx', 'cy', 'rx', 'ry'],
        build: attributes =>
            buildEllipsePathData(
                readGlyphNumber(attributes, 'cx'),
                readGlyphNumber(attributes, 'cy'),
                readGlyphNumber(attributes, 'rx'),
                readGlyphNumber(attributes, 'ry')
            )
    },
    line: {
        geometry: ['x1', 'y1', 'x2', 'y2'],
        build: attributes =>
            `M${readGlyphNumber(attributes, 'x1')} ${readGlyphNumber(attributes, 'y1')}L${readGlyphNumber(attributes, 'x2')} ${readGlyphNumber(attributes, 'y2')}`
    },
    path: { geometry: ['d'], build: attributes => attributes.d ?? '' },
    polygon: { geometry: ['points'], build: attributes => buildPointsPathData(attributes.points ?? '', true) },
    polyline: { geometry: ['points'], build: attributes => buildPointsPathData(attributes.points ?? '', false) },
    rect: { geometry: ['x', 'y', 'width', 'height', 'rx', 'ry'], build: buildRectPathData }
};
const FULL_VIEWPORT_CLIP_RECT = '<rect width="24" height="24" fill="currentColor"/>';

const parseGlyphMarkup = (iconName: string, markup: string): Record<string, string>[] =>
    markup
        .replaceAll(/<defs>\s*<clipPath id="[^"]+">\s*([^]*?)\s*<\/clipPath>\s*<\/defs>/gu, (clip, content: string) => {
            if (content !== FULL_VIEWPORT_CLIP_RECT) {
                throw new Error(`Unsupported clipPath ${clip} in Reicon ${iconName}`);
            }

            return '';
        })
        .replaceAll(/<g(?: clip-path="url\(#[^)]+\)")?>|<\/[a-zA-Z]+>/gu, '')
        .match(/<[^>]*>|[^<\s]+/gu)
        ?.map(element => {
            const [, tag = '', rawAttributes = ''] = /^<([a-zA-Z]+)([^>]*?)\/?>$/u.exec(element) ?? [];
            const shape = GLYPH_SHAPES[tag];

            if (!isDefined(shape)) {
                throw new Error(`Unsupported ${element} in Reicon ${iconName}`);
            }

            const attributes = Object.fromEntries(
                [...rawAttributes.matchAll(/([a-zA-Z][a-zA-Z0-9-]*)="([^"]*)"/gu)].map(([, attributeName, value]) => [
                    toGlyphAttributeName(attributeName),
                    value
                ])
            );

            return {
                ...Object.fromEntries(Object.entries(attributes).filter(([name]) => !shape.geometry.includes(name))),
                d: shape.build(attributes)
            };
        }) ?? [];

const readGlyphMarkup = (name: string, weight: 'F' | 'O'): string | undefined =>
    readFileSync(join(REICON_DIR, 'icons', `${name}.js`), 'utf8').match(new RegExp(`\\b${weight}: \`([^\`]*)\``, 'u'))?.[1];

const buildGlyphs = (names: readonly string[], weight: 'F' | 'O'): Record<string, Record<string, string>[]> =>
    Object.fromEntries(
        names.map(name => {
            const markup = readGlyphMarkup(name, weight);

            if (!isDefined(markup)) {
                throw new Error(`Missing ${weight} markup for Reicon ${name}`);
            }

            return [`reicon:${name}`, parseGlyphMarkup(name, markup)];
        })
    );

const collectCoreIconNames = (names: readonly string[], legacyMapping: Record<string, string>): ReadonlySet<string> => {
    const allNamesSet = new Set(names);
    const nameByEnumKey = Object.fromEntries(names.map(name => [enumKey(name), name]));
    const coreNames = new Set<string>(['HelpCircle', ...FILLED_ICON_NAMES]);

    const scanDirectory = (directory: string, extensions: readonly string[]): void => {
        if (!existsSync(directory)) {
            return;
        }

        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            const fullPath = join(directory, entry.name);

            if (entry.isDirectory()) {
                if (!CORE_SCAN_SKIP_DIRS.has(entry.name)) {
                    scanDirectory(fullPath, extensions);
                }
            } else if (!CORE_SCAN_SKIP_FILES.has(entry.name) && extensions.some(extension => entry.name.endsWith(extension))) {
                const content = readFileSync(fullPath, 'utf8');

                for (const match of content.matchAll(/ReiconIconNameEnum\.([A-Z0-9_]+)/gu)) {
                    const target = nameByEnumKey[match[1]];

                    if (isDefined(target)) {
                        coreNames.add(target);
                    }
                }

                for (const match of content.matchAll(/UserIconNameEnum\.([A-Za-z0-9_]+)/gu)) {
                    const target = legacyMapping[match[1]];

                    if (isDefined(target)) {
                        coreNames.add(target);
                    }
                }

                for (const match of content.matchAll(/reicon:([A-Za-z0-9]+)/gu)) {
                    if (allNamesSet.has(match[1])) {
                        coreNames.add(match[1]);
                    }
                }

                if (entry.name.endsWith('.sql')) {
                    for (const match of content.matchAll(/'([A-Za-z0-9]+)'/gu)) {
                        const target = legacyMapping[match[1]];

                        if (isDefined(target)) {
                            coreNames.add(target);
                        }
                    }
                }
            }
        }
    };

    scanDirectory(join(REPO_DIR, 'packages'), ['.ts', '.tsx', '.sql']);
    scanDirectory(join(REPO_DIR, 'tests', 'app-tests'), ['.ts', '.tsx', '.js', '.json', '.sql']);

    return coreNames;
};

const generateGlyphs = (names: readonly string[], coreNames: ReadonlySet<string>): void => {
    const styles: string[] = [];
    const serializeGlyphs = (glyphs: Record<string, Record<string, string>[]>): string =>
        `{${Object.entries(glyphs)
            .map(
                ([name, elements]) =>
                    `${JSON.stringify(name)}:[${elements
                        .map(({ d, ...attributes }) => {
                            const style = JSON.stringify(
                                Object.fromEntries(
                                    Object.entries(attributes).sort(([first], [second]) => first.localeCompare(second, 'en'))
                                )
                            );

                            if (!styles.includes(style)) {
                                styles.push(style);
                            }

                            return `[${styles.indexOf(style)},${JSON.stringify(d)}]`;
                        })
                        .join(',')}]`
            )
            .join(',')}}`;
    const coreList = names.filter(name => coreNames.has(name));
    const catalogList = names.filter(name => !coreNames.has(name));
    const core = serializeGlyphs(buildGlyphs(coreList, 'O'));
    const filled = serializeGlyphs(buildGlyphs(FILLED_ICON_NAMES, 'F'));
    const catalog = serializeGlyphs(buildGlyphs(catalogList, 'O'));

    writeFileSync(
        CORE_GLYPHS_FILE,
        `import type { ReiconGlyphMapType } from '../type/reicon-glyph-map.type';\n\nexport const REICON_GLYPH_STYLES: readonly Readonly<Partial<Record<string, string>>>[] = [${styles.join(',')}];\n\nexport const REICON_CORE_GLYPHS: ReiconGlyphMapType = ${core};\n\nexport const REICON_FILLED_GLYPHS: ReiconGlyphMapType = ${filled};\n`
    );

    writeFileSync(
        CATALOG_GLYPHS_FILE,
        `import type { ReiconGlyphMapType } from '../type/reicon-glyph-map.type';\n\nexport const REICON_CATALOG_GLYPHS: ReiconGlyphMapType = ${catalog};\n`
    );
};

const buildWordIndex = (iconIndex: readonly [string, string][]): Record<string, string> => {
    const wordTranslations = readWordTranslations();
    const words = [...new Set(iconIndex.flatMap(([, keywords]) => keywords.split(/[^a-z]+/u)))].filter(
        word => word.length >= MIN_TRANSLATED_WORD_LENGTH
    );

    return Object.fromEntries(
        words
            .map(word => [word, joinKeywords(wordTranslations.flatMap(translations => translations[word] ?? []))])
            .filter(([, keywords]) => keywords.length > 0)
    );
};

const buildEmojiIndex = (): [string, string][] => {
    const itemsByEmoji = new Map<string, typeof EmojibaseDataSchema.Type>();

    for (const language of EMOJI_LANGUAGES) {
        for (const item of Schema.decodeUnknownSync(EmojibaseDataSchema)(
            JSON.parse(readFileSync(join(EMOJIBASE_DIR, language, 'data.json'), 'utf8'))
        )) {
            if (isDefined(item.group) && item.group !== EMOJI_COMPONENT_GROUP) {
                itemsByEmoji.set(item.emoji, [...(itemsByEmoji.get(item.emoji) ?? []), item]);
            }
        }
    }

    return [...itemsByEmoji].map(([emoji, items]) => [
        emoji,
        joinKeywordSections(
            items.map(item => item.label),
            items.flatMap(item => item.tags ?? [])
        )
    ]);
};

const main = (): void => {
    const names = [...readFileSync(REICON_INDEX_FILE, 'utf8').matchAll(/export \{ (\w+) \} from '\.\/icons\/\1\.js';/gu)]
        .map(match => match[1])
        .sort();
    const legacyMapping = Schema.decodeUnknownSync(StringRecordSchema)(JSON.parse(readFileSync(LEGACY_MAPPING_FILE, 'utf8')));
    const legacyNames = [...readFileSync(join(CONTRACTS_DIR, 'enum', 'user-icon-name.enum.ts'), 'utf8').matchAll(/\w+ = '(\w+)'/gu)]
        .map(match => match[1])
        .sort();

    if (
        !isNotEmptyString(names.join('')) ||
        new Set(names.map(enumKey)).size !== names.length ||
        Object.keys(legacyMapping).sort().join('|') !== legacyNames.join('|') ||
        Object.values(legacyMapping).some(name => !names.includes(name))
    ) {
        process.stderr.write('Invalid Reicon catalog: empty exports, duplicate enum keys, incomplete legacy mapping, or unknown target.\n');
        process.exitCode = 1;

        return;
    }

    const iconIndex = buildIconIndex(names, legacyMapping);

    generateCatalog(names, legacyMapping);

    const coreNames = collectCoreIconNames(names, legacyMapping);

    generateGlyphs(names, coreNames);

    writeFileSync(
        SEARCH_INDEX_FILE,
        `${JSON.stringify({ icons: [...iconIndex, ...buildEmojiIndex()], translations: buildWordIndex(iconIndex) }, null, 4)}\n`
    );
};

Effect.runSync(Effect.sync(main));
