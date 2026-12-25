import { vi } from 'bun:test';

import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

const queryState = vi.hoisted(() => ({
    accountCountCalls: 0,
    isOnboardingCompleted: true,
    accountCount: 2
}));

vi.mock('../src/@generic/runtime/app.runtime', async () => {
    const LayerModule = await import('effect/Layer');
    const AtomModule = await import('effect/reactivity/Atom');
    const EffectModule = await import('effect/Effect');
    const ReactivityModule = await import('effect/reactivity/Reactivity');
    const Contracts = await import('@budgie/contracts');
    const { inertDbLayer } = await import('./fixture/inert-db-layer');

    const testLayer = LayerModule.mergeAll(
        inertDbLayer,
        ReactivityModule.layer,
        LayerModule.mock(Contracts.SettingsRepository)({
            findWithDefaultInstrument: EffectModule.sync(() => ({
                ...Contracts.DEFAULT_SETTINGS,
                isOnboardingCompleted: queryState.isOnboardingCompleted,
                defaultInstrument: null
            }))
        }),
        LayerModule.mock(Contracts.AccountRepository)({
            count: EffectModule.sync(() => {
                queryState.accountCountCalls += 1;

                return [{ count: queryState.accountCount }];
            })
        })
    );

    const appAtomRuntime = AtomModule.context({ memoMap: LayerModule.makeMemoMapUnsafe() })(testLayer);

    return { appAtomRuntime, bootAtomRuntime: appAtomRuntime };
});

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import { onboardingAccountCountAtom } from '../src/onboarding/hook/use-is-onboarding-active.hook';
import { settingsResultAtom } from '../src/settings/constants/settings-atoms.constant';

describe('onboardingAccountCountAtom', () => {
    beforeEach(() => {
        queryState.accountCountCalls = 0;
        queryState.isOnboardingCompleted = true;
        queryState.accountCount = 2;
        appAtomRegistry.refresh(settingsResultAtom);
    });

    it.effect('skips querying AccountRepository.count when onboarding is already completed', () =>
        Effect.sync(() => {
            queryState.isOnboardingCompleted = true;
            appAtomRegistry.refresh(settingsResultAtom);

            const unmount = appAtomRegistry.mount(onboardingAccountCountAtom);
            const result = appAtomRegistry.get(onboardingAccountCountAtom);

            expect(AsyncResult.isSuccess(result)).toBe(true);
            expect(queryState.accountCountCalls).toBe(0);

            unmount();
        })
    );

    it.effect('queries AccountRepository.count when onboarding is not completed', () =>
        Effect.sync(() => {
            queryState.isOnboardingCompleted = false;
            queryState.accountCount = 0;
            appAtomRegistry.refresh(settingsResultAtom);

            const unmount = appAtomRegistry.mount(onboardingAccountCountAtom);
            const result = appAtomRegistry.get(onboardingAccountCountAtom);

            expect(AsyncResult.getOrThrow(result)).toEqual([{ count: 0 }]);
            expect(queryState.accountCountCalls).toBe(1);

            unmount();
        })
    );
});
