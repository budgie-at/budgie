import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { exec, mustExec, writeFile } from '@mobile-ci/e2e-simlock/exec';

import { byId, expectSettledId, isIos, openLink, settledBounds, type Budgie, type Ctx } from './core.ts';
import { BUNDLE_ID } from './fixtures.ts';

import type { Screen } from 'e2e';

/** A device engine keeps native types it does not map verbatim; the chip row is a `scroll-view`. */
const SCROLL_VIEW = 'scroll-view' as Parameters<Screen['getByRole']>[0];

/**
 * Swipes the transaction filter chips, verified by the chip the test asserts
 * next: pages the chip
 * row (the scroll view holding `anchorId`) until `targetId` shows.
 * `direction` is the content's: `right` reveals the chips on the right,
 * `left` the ones on the left.
 */
export async function revealChip(ctx: Ctx, anchorId: string, targetId: string, direction: 'left' | 'right'): Promise<void> {
    if (isIos(ctx)) {
        const row = ctx.screen
            .getByRole(SCROLL_VIEW)
            .filter({ has: byId(ctx.screen, anchorId) })
            .last();
        await row.scrollUntilVisible(byId(ctx.screen, targetId), { direction, timeout: 15_000 });
        return;
    }
    if (await byId(ctx.screen, targetId).isVisible()) {
        return;
    }
    const anchor = byId(ctx.screen, anchorId);
    const chip = (await anchor.isVisible())
        ? anchor
        : ctx.screen.getByTestId(/^TransactionFilters\..+Chip(Active)?$/, { visible: true }).first();
    const bounds = await chip.boundingBox();
    if (bounds === null) {
        throw new Error(`No visible filter chip to reveal ${targetId}`);
    }
    const { x, width } = await settledBounds(ctx, 'TransactionsPage.Container');
    const y = bounds.y + bounds.height / 2;
    const left = { x: x + width * 0.1, y };
    const right = { x: x + width * 0.9, y };
    await ctx.screen.swipe({ from: direction === 'right' ? right : left, to: direction === 'right' ? left : right, duration: 300 });
    await expectSettledId(ctx, targetId);
}

const APP_GROUP = `group.${BUNDLE_ID}`;
const SHARE_KEY = 'budgieShareKey';
const FIXTURES = fileURLToPath(new URL('../../../tests/app-tests/fixtures/', import.meta.url));

/**
 * The share sheet's hand-off to budgie's share extension (expo-share-intent),
 * done host-side: the extension copies the shared file into the app group
 * container, stores its description under `budgieShareKey` in the group's
 * defaults and opens `budgie://dataUrl=budgieShareKey#file`. This does the
 * same with a fixture from tests/app-tests/fixtures (`receipt/receipt-e2e.pdf`).
 * Files and the share sheet themselves are not driven: on simlock's
 * simulators Files cannot open the folder (see the porting report).
 */
export async function shareFixtureWithApp(budgie: Budgie, fixture: string, mimeType: string): Promise<void> {
    const { api } = budgie;
    const lease = await budgie.lease();
    const bytes = readFileSync(join(FIXTURES, fixture));
    const fileName = basename(fixture);
    const group = (await mustExec(api, lease, ['get_app_container', BUNDLE_ID, APP_GROUP])).trim();
    if (!group.startsWith('/')) {
        throw new Error(`unexpected app group container for ${APP_GROUP}: ${group}`);
    }
    const target = `${group}/${randomUUID().toUpperCase()}.${fileName.split('.').pop()}`;
    const payload = Buffer.from(
        JSON.stringify([{ path: `file://${target}`, fileName, fileSize: bytes.length, mimeType, type: 2 }])
    ).toString('base64');
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>${SHARE_KEY}</key><data>${payload}</data></dict></plist>
`;
    // The group's defaults are cached by the running app and the simulator's cfprefsd: stop the app,
    // write the plist the extension's synchronize() would leave (the app rewrites its widget keys on
    // launch), restart cfprefsd so it reads the file again. The extension's link then launches the app.
    await exec(api, lease, ['terminate', BUNDLE_ID]);
    await writeFile(api, lease, target, bytes);
    await writeFile(api, lease, `${group}/Library/Preferences/${APP_GROUP}.plist`, Buffer.from(plist));
    await mustExec(api, lease, ['spawn', 'launchctl', 'kill', 'SIGKILL', 'system/com.apple.cfprefsd.xpc.daemon']);
    await openLink(budgie.ctx, `budgie://dataUrl=${SHARE_KEY}?nonce=${randomUUID()}#file`);
}
