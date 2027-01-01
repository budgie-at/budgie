import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { drop, exec, mustDrop, mustExec, untar, writeFile, type SimlockApi } from '@mobile-ci/e2e-simlock/exec';

// E2E_APP_ID: the bundle id mobile-ci's e2e job installs; support/config.ts installs the app under it.
export const BUNDLE_ID =
    process.env.E2E_APP_ID ?? (process.env.E2E_PLATFORM === 'android' ? 'com.vitaliiyehorov.budgie.e2e' : 'com.vitalyiegorov.budgie.e2e');

const ANDROID_CONTAINER = `/data/data/${BUNDLE_ID}`;
const ANDROID_FILES = `${ANDROID_CONTAINER}/files`;
const ANDROID_SQLITE = `${ANDROID_FILES}/SQLite`;
const ANDROID_RESET = `am force-stop ${BUNDLE_ID} && rm -f ${ANDROID_CONTAINER}/shared_prefs/SecureStore*.xml ${ANDROID_SQLITE}/budgie.db ${ANDROID_SQLITE}/budgie.db-wal ${ANDROID_SQLITE}/budgie.db-shm`;
const ANDROID_PERMISSIONS = ['READ_CONTACTS', 'POST_NOTIFICATIONS'];

export const documentsOf = (container: string): string => (container === ANDROID_CONTAINER ? ANDROID_FILES : `${container}/Documents`);

const APP_TESTS = fileURLToPath(new URL('../../../tests/app-tests/', import.meta.url));

interface StagedFixtures {
    readonly files: Buffer;
    readonly databases: ReadonlyMap<string, Buffer>;
}

/**
 * The app's fixtures, staged on this machine by `setup-ios-e2e-fixtures.sh`: its `APP_DATA_CONTAINER`
 * override points it at a local directory, and every `xcrun` call in it is
 * `|| true`, so on Linux it only builds and normalizes the files. The importable
 * files go to every device as one archive; each database is sent only by the test that seeds it.
 */
let staged: StagedFixtures | undefined;
function stagedFixtures(): StagedFixtures {
    if (staged !== undefined) {
        return staged;
    }
    const started = Date.now();
    const container = mkdtempSync(join(tmpdir(), 'budgie-container-'));
    try {
        mkdirSync(join(container, 'Documents'), { recursive: true });
        execFileSync('bash', [join(APP_TESTS, 'scripts/setup-ios-e2e-fixtures.sh'), 'linux-staging', BUNDLE_ID], {
            env: { ...process.env, APP_DATA_CONTAINER: container },
            stdio: ['ignore', 'ignore', 'inherit']
        });
        const directory = join(container, 'Documents/E2EFixtures');
        staged = {
            files: execFileSync('tar', ['--format=ustar', '--exclude=*.db', '-cf', '-', '-C', container, 'Documents'], {
                maxBuffer: 512 * 1024 * 1024
            }),
            databases: new Map(
                readdirSync(directory)
                    .filter(name => name.endsWith('.db'))
                    .map(name => [name, readFileSync(join(directory, name))])
            )
        };
    } finally {
        rmSync(container, { recursive: true, force: true });
    }
    console.log(`[fixtures] staged ${staged.databases.size} databases in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    return staged;
}

const containers = new Map<string, string>();

const androidShell = (api: SimlockApi, leaseId: string, script: string, stdin?: string): Promise<string> =>
    mustExec(api, leaseId, ['shell', script], stdin, 'adb');

const androidOwn = (path: string): string =>
    `chown -R $(stat -c %u:%g ${ANDROID_CONTAINER}) ${path} && chcon -R $(stat -c %C ${ANDROID_CONTAINER}) ${path}`;

async function prepareAndroid(api: SimlockApi, leaseId: string): Promise<string> {
    await mustExec(api, leaseId, ['root'], undefined, 'adb');
    await mustExec(api, leaseId, ['wait-for-device'], undefined, 'adb');
    await androidShell(api, leaseId, `date @${Math.floor(Date.now() / 1000)}`);
    await androidShell(
        api,
        leaseId,
        `mkdir -p ${ANDROID_FILES} && base64 -d | tar -x -C ${ANDROID_FILES} --strip-components=1 && ${androidOwn(ANDROID_FILES)}`,
        stagedFixtures().files.toString('base64')
    );
    for (const permission of ANDROID_PERMISSIONS) {
        await exec(api, leaseId, ['shell', `pm grant ${BUNDLE_ID} android.permission.${permission}`], undefined, 'adb');
    }
    return ANDROID_CONTAINER;
}

/** Puts the files into On My iPhone itself as well: the iOS 27.3 simulator's file picker cannot open an app's own folder there. */
async function shareFixtures(api: SimlockApi, leaseId: string): Promise<void> {
    const groups = await mustExec(api, leaseId, ['get_app_container', 'com.apple.DocumentsApp', 'groups']);
    const storage = /^group\.com\.apple\.FileProvider\.LocalStorage\s+(.+)$/m.exec(groups)?.[1];
    if (storage === undefined) {
        throw new Error(`no On My iPhone storage in: ${groups}`);
    }
    await untar(api, leaseId, `${storage}/File Provider Storage`, stagedFixtures().files);
}

async function prepareIos(api: SimlockApi, leaseId: string): Promise<string> {
    const container = (await mustExec(api, leaseId, ['get_app_container', BUNDLE_ID, 'data'])).trim();
    if (!container.startsWith('/')) {
        throw new Error(`unexpected app data container for ${BUNDLE_ID}: ${container}`);
    }
    await untar(api, leaseId, container, stagedFixtures().files);
    await shareFixtures(api, leaseId);
    await prepareSimulator(api, leaseId, container);
    return container;
}

/** The app's data container on the leased simulator or emulator, with the staged files in it; the device is prepared once per worker. */
export async function ensureFixtures(api: SimlockApi, leaseId: string, platform: string): Promise<string> {
    let container = containers.get(leaseId);
    if (container === undefined) {
        const started = Date.now();
        container = await (platform === 'android' ? prepareAndroid(api, leaseId) : prepareIos(api, leaseId));
        containers.set(leaseId, container);
        console.log(`[fixtures] device prepared in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    }
    return container;
}

/** The once-per-device part of the shard setup: keyboard, language, reduced motion, contacts, grants. */
async function prepareSimulator(api: SimlockApi, leaseId: string, container: string): Promise<void> {
    await mustExec(api, leaseId, [
        'spawn',
        'defaults',
        'write',
        '.GlobalPreferences',
        'AppleKeyboards',
        '-array',
        'en_US@sw=QWERTY;hw=Automatic',
        'emoji@sw=Emoji'
    ]);
    await mustExec(api, leaseId, ['spawn', 'defaults', 'write', '.GlobalPreferences', 'AppleLanguages', '-array', 'en-US']);
    await mustExec(api, leaseId, ['spawn', 'defaults', 'write', 'com.apple.Accessibility', 'ReduceMotionEnabled', '-bool', 'true']);
    // addmedia adds the contact again each time it runs: once per device (a worker respawn
    // prepares again), or the debt flows see two and their pickers turn ambiguous.
    const contactAdded = `${container}/Documents/.simlock-contact-added`;
    if ((await drop(api, leaseId, ['test', contactAdded])).exitCode !== 0) {
        const contact = `/tmp/simlock-${leaseId}-contact.vcf`;
        await writeFile(api, leaseId, contact, readFileSync(join(APP_TESTS, 'fixtures/e2e-contact.vcf')));
        // Best effort, as in setup-ios-e2e-fixtures.sh: no flow reads the contact any more, and a
        // slim simulator has no contacts daemon (simlock's slim mode turns PIM off).
        const added = await exec(api, leaseId, ['addmedia', contact]);
        if (added.exitCode === 0) {
            await writeFile(api, leaseId, contactAdded, Buffer.alloc(0));
        } else {
            console.log(`[fixtures] contact not imported (exit ${added.exitCode}): ${added.stderr.trim().split('\n')[0] ?? ''}`);
        }
    }
    for (const service of ['contacts', 'microphone']) {
        await mustExec(api, leaseId, ['privacy', 'grant', service, BUNDLE_ID]);
    }
}

/** `install_database_fixture`: makes the staged fixture `name` (`25.db`, `31-debt.db`) the live database. */
export async function seedDatabase(api: SimlockApi, leaseId: string, container: string, name: string): Promise<void> {
    const database = stagedFixtures().databases.get(name);
    if (database === undefined) {
        throw new Error(`no staged fixture ${name}`);
    }
    await installDatabase(api, leaseId, container, database);
}

/** Puts `contents` beside the staged CSV fixtures and returns its file URI. */
export async function stageImportFile(
    api: SimlockApi,
    leaseId: string,
    container: string,
    name: string,
    contents: string
): Promise<string> {
    const path = `${documentsOf(container)}/E2ECsvFixtures/${name}`;
    if (container === ANDROID_CONTAINER) {
        const encoded = gzipSync(contents).toString('base64');
        await androidShell(api, leaseId, `base64 -d | gunzip > ${path} && ${androidOwn(path)}`, encoded);
    } else {
        await writeFile(api, leaseId, path, Buffer.from(contents));
    }

    return `file://${path}`;
}

/** No database at all: the app starts as on first launch, fixtures still staged. */
export async function clearDatabase(api: SimlockApi, leaseId: string, container: string): Promise<void> {
    if (container === ANDROID_CONTAINER) {
        await androidShell(api, leaseId, ANDROID_RESET);
        return;
    }
    // terminate fails harmlessly when the app is not running; a keychain that survives does not:
    // a PIN set by one test would lock the next one out.
    await exec(api, leaseId, ['terminate', BUNDLE_ID]);
    await mustExec(api, leaseId, ['keychain', 'reset']);
    await mustDrop(api, leaseId, ['rm', `${container}/Documents/SQLite`, 'budgie.db']);
}

/** The app stopped, its keychain reset, and `database` its live database. */
export async function installDatabase(api: SimlockApi, leaseId: string, container: string, database: Buffer): Promise<void> {
    if (container === ANDROID_CONTAINER) {
        await androidShell(
            api,
            leaseId,
            `${ANDROID_RESET} && mkdir -p ${ANDROID_SQLITE} && base64 -d | gunzip > ${ANDROID_SQLITE}/budgie.db && ${androidOwn(ANDROID_SQLITE)}`,
            gzipSync(database).toString('base64')
        );
        return;
    }
    await clearDatabase(api, leaseId, container);
    await writeFile(api, leaseId, `${container}/Documents/SQLite/budgie.db`, database);
}
