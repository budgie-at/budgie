import { vi } from 'bun:test';

import { AiLanguageModelEnum, AiModelUnavailableReasonEnum } from '@budgie/contracts';
import { afterEach, beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Atom from 'effect/reactivity/Atom';

const appState = vi.hoisted(() => ({ currentState: 'active', addEventListener: () => ({ remove: () => undefined }) }));

const settings = vi.hoisted(() => ({ isAiChatEnabled: true, aiLanguageModel: 'QWEN_1_7B' }));

const mounts = vi.hoisted(() => new Set<() => void>());

vi.mock('react-native', () => ({ AppState: appState }));
vi.mock('expo-constants', () => import('./fixture/expo-constants-module'));
vi.mock('../src/settings/hook/use-setting.hook', () => ({
    useSetting: (key: keyof typeof settings) => settings[key]
}));
vi.mock('../src/ai/constant/ai-model-download-summary-atom.constant', () => ({
    aiModelDownloadSummaryAtom: Atom.make({ status: 'READY' })
}));
vi.mock('../src/ai/constant/apple-intelligence-availability-atom.constant', () => ({
    appleIntelligenceAvailabilityAtom: Atom.make({
        isAvailable: false,
        isLanguageSupported: false,
        reason: AiModelUnavailableReasonEnum.PLATFORM
    })
}));
vi.mock('@effect/atom-react/Hooks', async () => {
    const [{ appAtomRegistry: registry }, { readTestAtom }] = await Promise.all([
        import('../src/@generic/constant/app-atom-registry.constant'),
        import('./fixture/create-test-atom-runtime')
    ]);
    const useAtomValue: typeof readTestAtom = (atom, selector) => {
        mounts.add(registry.mount(atom));

        return readTestAtom(atom, selector);
    };

    return { useAtomValue };
});

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import { appStateAtom } from '../src/@generic/constant/app-state-atom.constant';
import { aiModelDownloadSnapshotAtom, chatModelSnapshotAtom } from '../src/ai/constant/ai-snapshot-atoms.constant';
import { AiSubsystemNameEnum } from '../src/ai/enum/ai-subsystem-name.enum';
import { AiSubsystemStatusEnum } from '../src/ai/enum/ai-subsystem-status.enum';
import { FinanceChatReadinessEnum } from '../src/finance-chat/enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../src/finance-chat/hook/use-finance-chat-readiness.hook';

const setChatStatus = (status: AiSubsystemStatusEnum): void => {
    appAtomRegistry.set(chatModelSnapshotAtom, { status, errorMessage: null });
};

describe('useFinanceChatReadiness', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        Object.assign(settings, { isAiChatEnabled: true, aiLanguageModel: AiLanguageModelEnum.QWEN_1_7B });
        const snapshot = appAtomRegistry.get(aiModelDownloadSnapshotAtom);
        appAtomRegistry.set(aiModelDownloadSnapshotAtom, {
            ...snapshot,
            models: {
                ...snapshot.models,
                [AiSubsystemNameEnum.CHAT]: { ...snapshot.models[AiSubsystemNameEnum.CHAT], isComplete: true }
            }
        });
    });

    afterEach(() => {
        mounts.forEach(unmount => void unmount());
        mounts.clear();
        vi.useRealTimers();

        return Bun.sleep(1);
    });

    it.effect.each([AiSubsystemStatusEnum.SUSPENDED, AiSubsystemStatusEnum.IDLE, AiSubsystemStatusEnum.DISABLED])(
        'stops loading when the model stays %s, and recovers when it starts',
        status =>
            Effect.sync(() => {
                setChatStatus(status);
                expect(useFinanceChatReadiness()).toBe(FinanceChatReadinessEnum.MODEL_LOADING);

                vi.advanceTimersByTime(19_999);
                expect(useFinanceChatReadiness()).toBe(FinanceChatReadinessEnum.MODEL_LOADING);

                vi.advanceTimersByTime(1);
                expect(useFinanceChatReadiness()).toBe(FinanceChatReadinessEnum.MODEL_ERROR);

                setChatStatus(AiSubsystemStatusEnum.INITIALIZING);
                expect(useFinanceChatReadiness()).toBe(FinanceChatReadinessEnum.MODEL_LOADING);

                vi.advanceTimersByTime(60_000);
                expect(useFinanceChatReadiness()).toBe(FinanceChatReadinessEnum.MODEL_LOADING);

                setChatStatus(AiSubsystemStatusEnum.READY);
                expect(useFinanceChatReadiness()).toBe(FinanceChatReadinessEnum.READY);
            })
    );

    it.effect.each([
        { reason: 'the chat is off', other: { isAiChatEnabled: false } },
        { reason: 'another model is chosen', other: { aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION } }
    ])('does not count the time while $reason', ({ other }) =>
        Effect.sync(() => {
            Object.assign(settings, other);
            setChatStatus(AiSubsystemStatusEnum.IDLE);
            useFinanceChatReadiness();
            vi.advanceTimersByTime(60_000);
            Object.assign(settings, { isAiChatEnabled: true, aiLanguageModel: AiLanguageModelEnum.QWEN_1_7B });

            expect(useFinanceChatReadiness()).toBe(FinanceChatReadinessEnum.MODEL_LOADING);
        })
    );

    it('does not count the time in the background', () => {
        appState.currentState = 'background';
        appAtomRegistry.refresh(appStateAtom);
        setChatStatus(AiSubsystemStatusEnum.SUSPENDED);
        useFinanceChatReadiness();
        vi.advanceTimersByTime(60_000);

        expect(useFinanceChatReadiness()).toBe(FinanceChatReadinessEnum.MODEL_LOADING);
    });
});
