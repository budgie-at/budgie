import { vi } from 'bun:test';

import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

const vibrationState = vi.hoisted(() => ({
    isVibrationEnabled: true,
    impactMock: vi.fn(),
    notificationMock: vi.fn(),
    selectionMock: vi.fn()
}));

vi.mock('expo-haptics', () => ({
    ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
    NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
    impactAsync: vibrationState.impactMock,
    notificationAsync: vibrationState.notificationMock,
    selectionAsync: vibrationState.selectionMock
}));

vi.mock('../src/@generic/runtime/app.runtime', async () => {
    const { createTestAtomRuntime } = await import('./fixture/create-test-atom-runtime');

    return createTestAtomRuntime(({ Contracts, Effect: EffectModule, Layer: LayerModule }) =>
        LayerModule.mock(Contracts.SettingsRepository)({
            findWithDefaultInstrument: EffectModule.sync(() => ({
                ...Contracts.DEFAULT_SETTINGS,
                isVibrationEnabled: vibrationState.isVibrationEnabled,
                defaultInstrument: null
            }))
        })
    );
});

import { ImpactFeedbackStyle, NotificationFeedbackType } from 'expo-haptics';

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import { triggerHapticImpact, triggerHapticSelection, useVibration } from '../src/@generic/hook/use-vibration.hook';
import { settingsResultAtom } from '../src/settings/constants/settings-atoms.constant';

describe('useVibration and lazy haptic triggers', () => {
    beforeEach(() => {
        vibrationState.isVibrationEnabled = true;
        vibrationState.impactMock.mockClear();
        vibrationState.notificationMock.mockClear();
        vibrationState.selectionMock.mockClear();
        appAtomRegistry.refresh(settingsResultAtom);
    });

    it.effect('returns stable handlers and reads isVibrationEnabled lazily on invocation', () =>
        Effect.sync(() => {
            const firstHandlers = useVibration();
            const secondHandlers = useVibration();

            expect(firstHandlers).toBe(secondHandlers);

            const [notify] = firstHandlers;
            notify(NotificationFeedbackType.Success);
            triggerHapticImpact(ImpactFeedbackStyle.Light);
            triggerHapticSelection();

            expect(vibrationState.notificationMock).toHaveBeenCalledWith(NotificationFeedbackType.Success);
            expect(vibrationState.impactMock).toHaveBeenCalledWith(ImpactFeedbackStyle.Light);
            expect(vibrationState.selectionMock).toHaveBeenCalledTimes(1);

            vibrationState.isVibrationEnabled = false;
            appAtomRegistry.refresh(settingsResultAtom);
            vibrationState.impactMock.mockClear();
            vibrationState.notificationMock.mockClear();
            vibrationState.selectionMock.mockClear();

            notify(NotificationFeedbackType.Warning);
            triggerHapticImpact(ImpactFeedbackStyle.Heavy);
            triggerHapticSelection();

            expect(vibrationState.notificationMock).not.toHaveBeenCalled();
            expect(vibrationState.impactMock).not.toHaveBeenCalled();
            expect(vibrationState.selectionMock).not.toHaveBeenCalled();
        })
    );
});
