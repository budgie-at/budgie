const { execFileSync } = require('node:child_process');
const { realpathSync } = require('node:fs');
const path = require('node:path');

const autolinkingCli = require.resolve('expo-modules-autolinking/bin/expo-modules-autolinking', {
    paths: [require.resolve('expo/package.json')]
});

const realProjectRoot = realpathSync(__dirname);
const compareLexicographically = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const toPosixRelative = targetPath => {
    try {
        return path.relative(realProjectRoot, realpathSync(targetPath)).split(path.sep).join('/');
    } catch {
        return path.relative(realProjectRoot, targetPath).split(path.sep).join('/');
    }
};
const relativizeConfigPaths = value => {
    if (typeof value === 'string') {
        return path.isAbsolute(value) ? toPosixRelative(value) : value;
    }

    if (Array.isArray(value)) {
        return value.map(relativizeConfigPaths);
    }

    if (value !== null && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, relativizeConfigPaths(entry)]));
    }

    return value;
};

// HINT: @expo/fingerprint 0.21.x throws on gradle plugins without a sourceDir and silently drops every expo android autolinking source.
const rawAndroidAutolinkingConfig = JSON.parse(
    execFileSync('node', [autolinkingCli, 'resolve', '-p', 'android', '--json'], { cwd: __dirname, encoding: 'utf8' })
);
const normalizedAndroidAutolinkingConfig = relativizeConfigPaths({
    ...rawAndroidAutolinkingConfig,
    modules: [...(rawAndroidAutolinkingConfig.modules ?? [])]
        .sort((left, right) => compareLexicographically(left.packageName, right.packageName))
        .map(autolinkedModule => ({
            ...autolinkedModule,
            projects: [...(autolinkedModule.projects ?? [])].sort((left, right) => compareLexicographically(left.name, right.name)),
            ...(Array.isArray(autolinkedModule.plugins) && {
                plugins: [...autolinkedModule.plugins].sort((left, right) => compareLexicographically(left.id ?? '', right.id ?? ''))
            })
        }))
});
const androidModuleSources = [
    ...(rawAndroidAutolinkingConfig.modules ?? []).flatMap(autolinkedModule =>
        [...(autolinkedModule.projects ?? []), ...(autolinkedModule.plugins ?? [])]
            .filter(nativeSource => nativeSource.sourceDir)
            .map(nativeSource => ({
                type: 'dir',
                filePath: toPosixRelative(nativeSource.sourceDir),
                reasons: ['expoAutolinkingAndroidNativeSource']
            }))
    ),
    {
        type: 'contents',
        id: 'expoAutolinkingAndroidConfig',
        contents: JSON.stringify(normalizedAndroidAutolinkingConfig),
        reasons: ['expoAutolinkingAndroidNativeSource']
    }
];

/** @type {import('@expo/fingerprint').Config} */
const config = {
    nativeModuleSourceType: 'files',
    // The correctness boundary of every repack: each entry is a promise that
    // the path cannot change the native binary in a way that matters. It lives
    // here rather than in a sibling `.fingerprintignore` because mobile-ci's
    // native key hashes this file - so relaxing a rule invalidates every base
    // binary published while the old rule was in force - and never sees the
    // ignore file. Keep it small enough that every entry can be defended.
    ignorePaths: [
        // HINT: We bump version on each master commit.
        'package.json',
        // Ignore the app's own generated android directory only (not dependency native sources)
        'android/**/*',
        // Ignore the app's own generated ios directory only, Podfile included: CNG checkouts have no ios/ to hash
        'ios/**/*',
        // HINT: We have build errors with react-native-audio-api
        '**/node_modules/react-native-audio-api/**/*'
    ],
    extraSources: [
        ...androidModuleSources,
        { type: 'dir', filePath: '../finance-engine/cpp', reasons: ['finance-engine'] },
        {
            type: 'dir',
            filePath: 'app-intents',
            reasons: ['expo-app-intents']
        },
        {
            type: 'contents',
            id: 'op-sqlite-config',
            contents: JSON.stringify(require('../../package.json')['op-sqlite']),
            reasons: ['op-sqlite']
        }
    ],
    // Values that differ per build and are rewritten into the repacked binary
    // rather than compiled into it. `ExpoConfigExtraSection` is deliberately NOT
    // skipped: `extra.appVariant` and `extra.aiEnabled` decide which config
    // plugins app.config.js installs, so they are native surface, and they are
    // asserted by every caller's `expect-config`.
    sourceSkips: [
        'ExpoConfigRuntimeVersionIfString',
        'ExpoConfigVersions',
        'PackageJsonScriptsAll',
        'ExpoConfigIosBundleIdentifier',
        'ExpoConfigAndroidPackage',
        'ExpoConfigNames'
    ]
};

module.exports = config;
