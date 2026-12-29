import { vi } from 'bun:test';

import { AccountRepository, AccountTypeEnum, DEFAULT_SETTINGS, InstrumentRepository, SettingsRepository } from '@budgie/contracts';
import { AccountService } from '@budgie/ledger';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ONBOARDING_STEP_ORDER } from '../src/onboarding/constant/onboarding-step-order.constant';
import { OnboardingStepEnum } from '../src/onboarding/enum/onboarding-step.enum';
import { OnboardingService } from '../src/onboarding/service/onboarding.service';

import { buildAccount } from './fixture/build-account';
import { inertDbLayer } from './fixture/inert-db-layer';

const storage = vi.hoisted(() => new Map<string, string>());

vi.mock('@lingui/core', () => ({ i18n: { _: (title: { readonly message: string }) => `localized ${title.message}` } }));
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

const create = vi.fn(() => Effect.succeed(buildAccount()));
const atStep = (step: OnboardingStepEnum, createdAt = DEFAULT_SETTINGS.createdAt, isPinEnabled = false) => {
    let onboardingStep = ONBOARDING_STEP_ORDER.indexOf(step);
    const getSettings = () => ({ ...DEFAULT_SETTINGS, createdAt, onboardingStep, isPinEnabled });

    return Layer.effect(OnboardingService, OnboardingService.make).pipe(
        Layer.provide([
            Layer.mock(AccountService)({ create }),
            Layer.mock(AccountRepository)({ findOwnActiveAccounts: Effect.succeed([]) }),
            Layer.mock(InstrumentRepository)({}),
            Layer.mock(SettingsRepository)({
                getSettings: () => Effect.sync(getSettings),
                update: input =>
                    Effect.sync(() => {
                        onboardingStep = input.onboardingStep ?? onboardingStep;

                        return getSettings();
                    })
            })
        ]),
        Layer.merge(inertDbLayer)
    );
};

const resume = Effect.flatMap(OnboardingService, service => service.resumeAfterSeal());
const readDraft = Effect.flatMap(OnboardingService, service => service.readAccountDraft());

describe('onboarding draft', () => {
    beforeEach(() => {
        storage.clear();
        create.mockClear();
    });

    it.effect('keeps an unsealed selection editable and allows skipping after a failed seal', () =>
        Effect.gen(function* () {
            const service = yield* OnboardingService;
            yield* service.saveAccountDraft([AccountTypeEnum.CASH]);
            expect(yield* resume).toBe(OnboardingStepEnum.ACCOUNTS);
            expect(yield* readDraft).toEqual([AccountTypeEnum.CASH]);
            yield* service.saveAccountDraft([]);
            expect(yield* readDraft).toEqual([]);
            expect(create).not.toHaveBeenCalled();
        }).pipe(Effect.provide(atStep(OnboardingStepEnum.SEAL)))
    );

    it.effect('uses the updated selection once after seal, preserving it on failure and ignoring stale drafts at balances', () =>
        Effect.gen(function* () {
            const service = yield* OnboardingService;
            yield* service.saveAccountDraft([AccountTypeEnum.CASH]);
            yield* service.saveAccountDraft([AccountTypeEnum.BANK]);
            expect(yield* readDraft).toBeNull();
            create.mockReturnValueOnce(Effect.die('failed write'));
            expect(yield* Effect.exit(resume)).toMatchObject({ _tag: 'Failure' });
            expect(storage.size).toBe(1);
            expect(yield* resume).toBe(OnboardingStepEnum.BALANCES);
            expect(storage.size).toBe(0);
            expect(create).toHaveBeenLastCalledWith(
                expect.objectContaining({ type: AccountTypeEnum.BANK, title: 'localized Bank account' })
            );
            yield* service.saveAccountDraft([AccountTypeEnum.CASH]);
            expect(yield* resume).toBe(OnboardingStepEnum.BALANCES);
            expect(create).toHaveBeenCalledTimes(2);
        }).pipe(Effect.provide(atStep(OnboardingStepEnum.PROVISION, DEFAULT_SETTINGS.createdAt, true)))
    );

    it.effect('returns to account selection for an absent draft or an unprotected database', () =>
        Effect.gen(function* () {
            expect(yield* resume.pipe(Effect.provide(atStep(OnboardingStepEnum.PROVISION, DEFAULT_SETTINGS.createdAt, true)))).toBe(
                OnboardingStepEnum.ACCOUNTS
            );
            yield* Effect.flatMap(OnboardingService, service => service.saveAccountDraft([AccountTypeEnum.CASH])).pipe(
                Effect.provide(atStep(OnboardingStepEnum.SEAL))
            );
            expect(yield* resume.pipe(Effect.provide(atStep(OnboardingStepEnum.PROVISION)))).toBe(OnboardingStepEnum.ACCOUNTS);
            expect(create).not.toHaveBeenCalled();
        })
    );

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
