import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { formatter as poFormatter } from '@lingui/format-po';

const LANDING_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(LANDING_ROOT, '../..');
const SRC_ROOT = join(LANDING_ROOT, 'src');
const LANG_APP_ROOT = join(SRC_ROOT, 'app', '[lang]');
const FASTLANE_ROOT = join(REPO_ROOT, 'packages', 'app', 'fastlane', 'metadata');
const USE_CASES_ROOT = join(LANG_APP_ROOT, 'use-cases');
const USE_CASE_REGISTRY_PATH = join(SRC_ROOT, 'use-case', 'constant', 'use-case-registry.constant.ts');

const LINGUI_TAG_PATTERN = /<\/?\d+\/?>/g;
const PYTHON_DICT_PATTERN = /\{'de':|\{"de":/;
const MAX_BLOG_TITLE_CHARS = 51;
const MAX_ABSOLUTE_TITLE_CHARS = 60;
const MIN_META_DESC_CHARS = 110;
const MAX_META_DESC_CHARS = 160;
const MIN_PAGE_WORDS = 300;
const MAX_JACCARD_SIMILARITY = 0.1;

const BANNED_VISIBLE_TERMS = [
    /\bCoinGecko\b/i,
    /\bexchangerate-api\b/i,
    /\bSQLCipher\b/i,
    /\bSQLite\b/i,
    /\bllama\.cpp\b/i,
    /\bwhisper\.cpp\b/i,
    /\bWhisper\b/i,
    /\bONNX\b/i,
    /\bGGUF\b/i,
    /\bQwen\b/i,
    /\bnomic\b/i,
    /\bDrizzle\b/i,
    /\bExpo\b/i,
    /\bReact Native\b/i,
    /\bHermes\b/i,
    /\bPlaid\b/i,
    /\bHMAC\b/i,
    /\bNext\.js\b/i,
    /\bLingui\b/i,
    /\bcorr_iban\b/i,
    /\bsoft-delete\b/i,
    /\bdouble-entry\b/i,
    /\bkeychain\b/i,
    /\bbackground queue\b/i,
    /\bRevolut\b/i,
    /\bCoinbase\b/i,
    /\bAES(?:-256)?\b/i
];

const ANDROID_IOS_ONLY_TERMS = [/\biCloud\b/i, /\bSiri\b/i, /\bApple Pay\b/i, /\bFace ID\b/i, /\bTouch ID\b/i, /\biPhone\b/i, /\biPad\b/i];

const RETIRED_SLUGS = [
    '/features/ai-merchant-translation',
    '/features/statistics-tags-tab',
    '/features/crypto-price-history',
    '/features/on-device-ai-budget-app',
    '/features/open-source-budget-app-mobile',
    '/features/offline-first-expense-tracker',
    '/features/private-budget-app-alternative',
    '/features/no-bank-login-budget-app',
    '/features/convert-to-transfer',
    '/features/convert-to-refund',
    '/blog/whats-new-august-september-2026',
    '/blog/whats-new-september-2026',
    '/blog/mint-alternatives-developers',
    '/blog/offline-first-privacy-financial-app',
    '/blog/offline-first-bank-data-safety',
    '/blog/budgie-offline-financial-data',
    '/llms-full.txt'
];

const errors = [];
const fail = message => errors.push(message);

const walkFiles = (directory, predicate) => {
    if (!existsSync(directory)) {
        return [];
    }

    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const fullPath = join(directory, entry.name);

        if (entry.isDirectory()) {
            return walkFiles(fullPath, predicate);
        }

        return predicate(fullPath, entry.name) ? [fullPath] : [];
    });
};

const isWellNestedTags = tags => {
    const stack = [];

    for (const tag of tags) {
        if (tag.endsWith('/>')) {
            continue;
        }

        if (tag.startsWith('</')) {
            const index = tag.slice(2, -1);

            if (stack.pop() !== index) {
                return false;
            }
        } else {
            stack.push(tag.slice(1, -1));
        }
    }

    return stack.length === 0;
};

const checkPoCatalogs = () => {
    const poFiles = [
        ...walkFiles(join(SRC_ROOT, 'i18n', 'locales'), (_path, name) => name.endsWith('.po')),
        ...walkFiles(join(REPO_ROOT, 'packages', 'app', 'src', 'i18n', 'locales'), (_path, name) => name.endsWith('.po'))
    ];

    for (const filePath of poFiles) {
        const rel = relative(REPO_ROOT, filePath);
        const locale = basenameOfParent(filePath);
        const parsed = poFormatter({ lineNumbers: false }).parse(readFileSync(filePath, 'utf8'), {
            locale,
            sourceLocale: 'en',
            filename: filePath
        });

        for (const [id, entry] of Object.entries(parsed)) {
            if (entry.obsolete) {
                continue;
            }

            const translation = entry.translation ?? '';

            if (locale !== 'en' && translation.trim() === '') {
                fail(`PO empty translation in ${rel}: "${id.slice(0, 80)}"`);
            }

            if (PYTHON_DICT_PATTERN.test(translation)) {
                fail(`PO Python dict corruption in ${rel}: "${id.slice(0, 80)}"`);
            }

            const sourceText = entry.message ?? id;
            const sourceTags = [...sourceText.matchAll(LINGUI_TAG_PATTERN)].map(match => match[0]);
            const targetTags = [...translation.matchAll(LINGUI_TAG_PATTERN)].map(match => match[0]);

            if (translation !== '') {
                const sortedSource = [...sourceTags].sort((left, right) => left.localeCompare(right)).join(',');
                const sortedTarget = [...targetTags].sort((left, right) => left.localeCompare(right)).join(',');

                if (sortedSource !== sortedTarget || !isWellNestedTags(targetTags)) {
                    fail(`PO tag mismatch in ${rel}: "${id.slice(0, 60)}" (src=[${sortedSource}] vs dst=[${sortedTarget}])`);
                }
            }
        }
    }
};

const basenameOfParent = filePath => {
    const parts = filePath.split(/[/\\]/);

    return parts[parts.length - 2] ?? 'en';
};

const extractTransWords = source => {
    const transChunks = [...source.matchAll(/<Trans\b[^>]*>([\s\S]*?)<\/Trans>/g)].map(match => match[1] ?? '');
    const macroChunks = [...source.matchAll(/\bt(?:\([^)]+\))?`([\s\S]*?)`/g)].map(match => match[1] ?? '');
    const plain = [...transChunks, ...macroChunks]
        .join(' ')
        .replaceAll(/<[^<>]+>/g, ' ')
        .replaceAll(/\{[^{}]+\}/g, ' ')
        .toLowerCase();

    return plain.match(/[0-9a-z']+/g) ?? [];
};

const buildFourGrams = words => {
    const grams = new Set();

    for (let index = 0; index <= words.length - 4; index += 1) {
        grams.add(`${words[index]} ${words[index + 1]} ${words[index + 2]} ${words[index + 3]}`);
    }

    return grams;
};

const jaccard = (left, right) => {
    if (left.size === 0 || right.size === 0) {
        return 0;
    }

    let intersection = 0;

    for (const gram of left) {
        if (right.has(gram)) {
            intersection += 1;
        }
    }

    return intersection / (left.size + right.size - intersection);
};

const checkContentDepthAndUniqueness = () => {
    const collectFolderProfiles = baseDir =>
        readdirSync(baseDir, { withFileTypes: true })
            .filter(entry => entry.isDirectory())
            .map(entry => {
                const folder = join(baseDir, entry.name);
                const tsxFiles = walkFiles(folder, (_path, name) => name.endsWith('.tsx') && name !== 'opengraph-image.tsx');
                const words = tsxFiles.flatMap(file => extractTransWords(readFileSync(file, 'utf8')));

                return {
                    name: relative(LANG_APP_ROOT, folder),
                    wordCount: words.length,
                    fourGrams: buildFourGrams(words)
                };
            });

    const blogProfiles = collectFolderProfiles(join(LANG_APP_ROOT, 'blog'));
    const featureProfiles = collectFolderProfiles(join(LANG_APP_ROOT, 'features'));
    const useCaseProfiles = collectFolderProfiles(USE_CASES_ROOT);
    const allProfiles = [...blogProfiles, ...featureProfiles, ...useCaseProfiles];

    for (const profile of allProfiles) {
        if (profile.wordCount < MIN_PAGE_WORDS) {
            fail(`Thin page (< ${MIN_PAGE_WORDS}w): ${profile.name} has ${profile.wordCount}w`);
        }
    }

    for (let leftIndex = 0; leftIndex < allProfiles.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < allProfiles.length; rightIndex += 1) {
            const left = allProfiles[leftIndex];
            const right = allProfiles[rightIndex];
            const similarity = jaccard(left.fourGrams, right.fourGrams);

            if (similarity > MAX_JACCARD_SIMILARITY) {
                fail(`Duplicate content (Jaccard ${similarity.toFixed(3)} > ${MAX_JACCARD_SIMILARITY}): ${left.name} <-> ${right.name}`);
            }
        }
    }
};

const checkMetadataAndHygiene = () => {
    const layoutSource = readFileSync(join(LANG_APP_ROOT, 'layout.tsx'), 'utf8');
    const buildMetaSource = readFileSync(join(SRC_ROOT, 'generic', 'utils', 'build-page-metadata.util.ts'), 'utf8');

    if (/\bkeywords\s*:/.test(layoutSource) || /\bkeywords\s*[,:]/.test(buildMetaSource)) {
        fail('HTML <meta name="keywords"> stuffing detected in layout.tsx or build-page-metadata.util.ts');
    }

    if (layoutSource.includes('buildAlternates(')) {
        fail('Root [lang]/layout.tsx must not set buildAlternates() because it leaks homepage hreflang into noindex child routes');
    }

    const noindexPages = [
        join(LANG_APP_ROOT, 'beta', 'page.tsx'),
        join(LANG_APP_ROOT, 'legal', 'privacy-policy', 'page.tsx'),
        join(LANG_APP_ROOT, 'legal', 'terms-of-service', 'page.tsx'),
        join(LANG_APP_ROOT, 'legal', 'license', 'page.tsx')
    ];

    for (const pagePath of noindexPages) {
        const source = readFileSync(pagePath, 'utf8');

        if (source.includes('buildAlternates(')) {
            fail(`Noindex route emits hreflang via buildAlternates: ${relative(LANDING_ROOT, pagePath)}`);
        }
    }

    const metadataFiles = walkFiles(LANG_APP_ROOT, (_path, name) => name === 'metadata.ts' || name === 'hub-metadata.ts');

    for (const filePath of metadataFiles) {
        const rel = relative(LANG_APP_ROOT, filePath);
        const source = readFileSync(filePath, 'utf8');
        const isBlogArticle = rel.startsWith('blog/') && rel !== 'blog/metadata.ts';
        const isLegal = rel.startsWith('legal/');

        for (const field of ['metaTitle', 'seoTitle', 'title']) {
            const match = source.match(new RegExp(`${field}:\\s*msg\`([^\`]+)\``));

            if (!match) {
                continue;
            }

            const value = match[1];

            if (value.includes('| Budgie')) {
                fail(`Double brand suffix "| Budgie" in ${rel} (${field}): "${value}"`);
            }

            if (isBlogArticle && field === 'title' && value.length > MAX_BLOG_TITLE_CHARS) {
                fail(`Blog title > ${MAX_BLOG_TITLE_CHARS} chars (${value.length}) in ${rel}: "${value}"`);
            }

            if (!isBlogArticle && !isLegal && field === 'metaTitle' && value.length > MAX_ABSOLUTE_TITLE_CHARS) {
                fail(`Meta title > ${MAX_ABSOLUTE_TITLE_CHARS} chars (${value.length}) in ${rel}: "${value}"`);
            }
        }

        for (const field of ['metaDescription', 'seoDescription']) {
            const match = source.match(new RegExp(`${field}:\\s*msg\`([^\`]+)\``));

            if (!match) {
                continue;
            }

            const value = match[1];

            if (value.length > MAX_META_DESC_CHARS) {
                fail(`Meta description > ${MAX_META_DESC_CHARS} chars (${value.length}) in ${rel}`);
            }

            if (value.length < MIN_META_DESC_CHARS) {
                fail(`Meta description < ${MIN_META_DESC_CHARS} chars (${value.length}) in ${rel}`);
            }
        }
    }
};

const checkBannedTermsAndLinks = () => {
    const sourceFiles = walkFiles(
        SRC_ROOT,
        (filePath, name) =>
            (name.endsWith('.ts') || name.endsWith('.tsx')) && !filePath.includes('/i18n/locales/') && !filePath.includes('/legal/')
    );

    for (const filePath of sourceFiles) {
        const rel = relative(SRC_ROOT, filePath);
        const source = readFileSync(filePath, 'utf8');
        const visibleText = [
            ...[...source.matchAll(/<Trans\b[^>]*>([\s\S]*?)<\/Trans>/g)].map(match => match[1] ?? ''),
            ...[...source.matchAll(/\b(?:msg|t(?:\([^)]+\))?)`([\s\S]*?)`/g)].map(match => match[1] ?? '')
        ].join('\n');

        for (const pattern of BANNED_VISIBLE_TERMS) {
            if (pattern.test(visibleText)) {
                fail(`Banned term ${pattern} in visible copy: ${rel}`);
            }
        }

        for (const retired of RETIRED_SLUGS) {
            if (source.includes(retired)) {
                fail(`Link to retired/redirected slug "${retired}" in ${rel}`);
            }
        }
    }

    const blogDirs = readdirSync(join(LANG_APP_ROOT, 'blog'), { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name);
    const featureDirs = readdirSync(join(LANG_APP_ROOT, 'features'), { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name);

    const inbound = new Map([...blogDirs.map(slug => [`/blog/${slug}`, 0]), ...featureDirs.map(slug => [`/features/${slug}`, 0])]);

    for (const filePath of sourceFiles) {
        if (
            filePath.endsWith('article-registry.constant.ts') ||
            filePath.endsWith('feature-registry.constant.ts') ||
            filePath.endsWith('/features/metadata.ts') ||
            filePath.endsWith('sitemap.ts')
        ) {
            continue;
        }

        const source = readFileSync(filePath, 'utf8');

        for (const slug of blogDirs) {
            if (!filePath.includes(`/blog/${slug}/`) && (source.includes(`'${slug}'`) || source.includes(`/blog/${slug}`))) {
                inbound.set(`/blog/${slug}`, (inbound.get(`/blog/${slug}`) ?? 0) + 1);
            }
        }

        for (const slug of featureDirs) {
            if (!filePath.includes(`/features/${slug}/`) && (source.includes(`'${slug}'`) || source.includes(`/features/${slug}`))) {
                inbound.set(`/features/${slug}`, (inbound.get(`/features/${slug}`) ?? 0) + 1);
            }
        }
    }

    for (const [route, count] of inbound.entries()) {
        if (count === 0) {
            fail(`Orphan page (0 inbound internal links): ${route}`);
        }
    }
};

const checkUseCaseDiscovery = () => {
    const registrySource = readFileSync(USE_CASE_REGISTRY_PATH, 'utf8');
    const useCaseDirs = readdirSync(USE_CASES_ROOT, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name);

    for (const slug of useCaseDirs) {
        const pageSource = readFileSync(join(USE_CASES_ROOT, slug, 'page.tsx'), 'utf8');

        if (!registrySource.includes(`/use-cases/${slug}/metadata'`)) {
            fail(`Use case missing from the hub and sitemap registry: /use-cases/${slug}`);
        }

        if (!pageSource.includes('<UseCasePageShell')) {
            fail(`Use case does not link back to the hub and its siblings through UseCasePageShell: /use-cases/${slug}`);
        }

        if (!existsSync(join(USE_CASES_ROOT, slug, 'opengraph-image.tsx'))) {
            fail(`Use case has no opengraph-image.tsx: /use-cases/${slug}`);
        }
    }

    const footerSource = readFileSync(join(SRC_ROOT, 'generic', 'component', 'footer', 'footer.tsx'), 'utf8');
    const homeSource = readFileSync(join(LANG_APP_ROOT, 'page.tsx'), 'utf8');

    if (!footerSource.includes('/use-cases`') || !homeSource.includes('<UseCaseHomeSection')) {
        fail('The use-cases hub must be linked from the footer and the home page');
    }
};

const checkUkraineSupport = () => {
    const readComponent = name => readFileSync(join(SRC_ROOT, 'generic', 'component', name, `${name}.tsx`), 'utf8');
    const storySource = readFileSync(join(SRC_ROOT, 'stage', 'component', 'home-story', 'home-story.tsx'), 'utf8');
    const homeSource = readFileSync(join(LANG_APP_ROOT, 'page.tsx'), 'utf8');
    const donateSource = readComponent('donate-link');

    if (
        !homeSource.includes('<HomeStory') ||
        !storySource.includes('<StandWithUkraineLink') ||
        !readComponent('stand-with-ukraine-link').includes('<DonateLink')
    ) {
        fail('The first screen of the home page must link to the donation page');
    }

    if (!homeSource.includes('<UkraineSection') || !readComponent('ukraine-section').includes('<DonateLink')) {
        fail('The closing section of the home page must link to the donation page');
    }

    for (const url of ['https://savelife.in.ua/donate/', 'https://savelife.in.ua/en/donate-en/']) {
        if (!donateSource.includes(`'${url}'`) || !donateSource.includes('href={href}')) {
            fail(`DonateLink must open ${url}`);
        }
    }
};

const checkFastlaneAso = () => {
    const limits = {
        ios: {
            'name.txt': 30,
            'subtitle.txt': 30,
            'keywords.txt': 100,
            'promotional_text.txt': 170,
            'description.txt': 4000
        },
        android: {
            'title.txt': 30,
            'short_description.txt': 80,
            'full_description.txt': 4000
        }
    };

    for (const [platform, fileLimits] of Object.entries(limits)) {
        const platformDir = join(FASTLANE_ROOT, platform);

        if (!existsSync(platformDir)) {
            continue;
        }

        for (const localeEntry of readdirSync(platformDir, { withFileTypes: true })) {
            if (!localeEntry.isDirectory()) {
                continue;
            }

            for (const [fileName, limit] of Object.entries(fileLimits)) {
                const filePath = join(platformDir, localeEntry.name, fileName);

                if (!existsSync(filePath)) {
                    fail(`Missing ASO file: ${relative(REPO_ROOT, filePath)}`);
                    continue;
                }

                const content = readFileSync(filePath, 'utf8').trim();

                if (content.length > limit) {
                    fail(`ASO char limit exceeded (${content.length}/${limit}): ${relative(REPO_ROOT, filePath)}`);
                }

                for (const pattern of BANNED_VISIBLE_TERMS) {
                    if (pattern.test(content)) {
                        fail(`Banned term ${pattern} in ASO file: ${relative(REPO_ROOT, filePath)}`);
                    }
                }

                if (platform === 'android') {
                    for (const iosTerm of ANDROID_IOS_ONLY_TERMS) {
                        if (iosTerm.test(content)) {
                            fail(`iOS-only term ${iosTerm} in Android ASO file: ${relative(REPO_ROOT, filePath)}`);
                        }
                    }
                }
            }
        }
    }
};

checkPoCatalogs();
checkContentDepthAndUniqueness();
checkMetadataAndHygiene();
checkBannedTermsAndLinks();
checkUseCaseDiscovery();
checkUkraineSupport();
checkFastlaneAso();

if (errors.length > 0) {
    process.stderr.write(`seo:check FAILED (${errors.length} issue(s)):\n`);

    for (const error of errors) {
        process.stderr.write(`  - ${error}\n`);
    }

    process.exit(1);
}

process.stdout.write('seo:check  all PO catalogs, metadata budgets, content uniqueness, internal links, and ASO limits verified\n');
