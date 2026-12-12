import { AccountRepository, AccountTypeEnum, DEFAULT_SETTINGS, InstrumentRepository, SettingsRepository } from '@budgie/contracts';
import { AccountService } from '@budgie/ledger';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import { vi } from 'vitest';

import { ONBOARDING_STEP_ORDER } from '../src/onboarding/constant/onboarding-step-order.constant';
import { OnboardingStepEnum } from '../src/onboarding/enum/onboarding-step.enum';
import { OnboardingService } from '../src/onboarding/service/onboarding.service';

import { inertDbLayer } from './fixture/inert-db-layer';

const storage = vi.hoisted(() => new Map<string, string>());

vi.mock('@lingui/core/macro', () => ({ msg: (parts: TemplateStringsArray) => ({ message: parts.join('') }) }));
vi.mock('expo-localization', () => ({ getLocales: () => [] }));
vi.mock('../src/i18n/utils/i18n.util', () => ({ i18nGetOSLocale: vi.fn() }));
vi.mock('@op-engineering/op-sqlite', () => ({
    Storage: class {
        closeSync = vi.fn();

        getItem(key: string) {
            return Promise.resolve(storage.get(key));
        }

        setItem(key: string, value: string) {
            storage.set(key, value);

            return Promise.resolve();
        }

        removeItem(key: string) {
            storage.delete(key);

            return Promise.resolve();
        }
    }
}));

const atStep = (step: OnboardingStepEnum, createdAt = DEFAULT_SETTINGS.createdAt) =>
    Layer.effect(OnboardingService, OnboardingService.make).pipe(
        Layer.provide([
            Layer.mock(AccountService)({}),
            Layer.mock(AccountRepository)({}),
            Layer.mock(InstrumentRepository)({}),
            Layer.mock(SettingsRepository)({
                getSettings: () => Effect.succeed({ ...DEFAULT_SETTINGS, createdAt, onboardingStep: ONBOARDING_STEP_ORDER.indexOf(step) })
            })
        ]),
        Layer.merge(inertDbLayer)
    );

const readDraft = Effect.flatMap(OnboardingService, service => service.readAccountDraft());

describe('onboarding draft', () => {
    beforeEach(() => void storage.clear());

    it.effect('restores selected types across protection, PIN and confirmation, then clears them at balances', () =>
        Effect.gen(function* () {
            const types = [AccountTypeEnum.CASH, AccountTypeEnum.BANK];
            yield* Effect.flatMap(OnboardingService, service => service.saveAccountDraft(types)).pipe(
                Effect.provide(atStep(OnboardingStepEnum.ACCOUNTS))
            );

            for (const step of [OnboardingStepEnum.PROTECTION, OnboardingStepEnum.PIN, OnboardingStepEnum.SEAL]) {
                expect(yield* readDraft.pipe(Effect.provide(atStep(step)))).toEqual(types);
            }

            expect(yield* readDraft.pipe(Effect.provide(atStep(OnboardingStepEnum.BALANCES)))).toBeNull();
            expect(storage.size).toBe(0);
        })
    );

    it.effect('distinguishes an explicit skip from a missing draft or a different database', () =>
        Effect.gen(function* () {
            expect(yield* readDraft.pipe(Effect.provide(atStep(OnboardingStepEnum.PIN)))).toBeNull();
            yield* Effect.flatMap(OnboardingService, service => service.saveAccountDraft([])).pipe(
                Effect.provide(atStep(OnboardingStepEnum.ACCOUNTS))
            );
            expect(yield* readDraft.pipe(Effect.provide(atStep(OnboardingStepEnum.SEAL)))).toEqual([]);
            expect(yield* readDraft.pipe(Effect.provide(atStep(OnboardingStepEnum.SEAL, new Date(0))))).toBeNull();
            expect(storage.size).toBe(0);
        })
    );
});
