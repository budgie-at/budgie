import { AccountRepository, AccountTypeEnum, Db, InstrumentRepository, SettingsRepository } from '@budgie/contracts';
import { AccountService } from '@budgie/ledger';
import { i18n } from '@lingui/core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import { getLocales } from 'expo-localization';

import { isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { NativeCallError } from '../../@generic/error/native-call.error';
import { makeLazyStorage } from '../../@generic/utils/make-lazy-storage.util';
import { i18nGetOSLocale } from '../../i18n/utils/i18n.util';
import { DEFAULT_INSTRUMENT } from '../../settings/constants/default-instrument.constant';
import { ONBOARDING_ACCOUNT_OPTIONS } from '../constant/onboarding-account-options.constant';
import { ONBOARDING_STEP_ORDER } from '../constant/onboarding-step-order.constant';
import { OnboardingStepEnum } from '../enum/onboarding-step.enum';

import type { OnboardingAccountOptionInterface } from '../interface/onboarding-account-option.interface';
import type { OnboardingBalanceInputInterface } from '../interface/onboarding-balance-input.interface';

export class OnboardingService extends Context.Service<OnboardingService>()('@budgie/app/OnboardingService', {
    make: Effect.gen(function* () {
        const accountRepository = yield* AccountRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const settingsRepository = yield* SettingsRepository;
        const accountService = yield* AccountService;
        const getStorage = yield* makeLazyStorage('onboarding.sqlite');
        const draftKey = 'account-types';
        const DraftSchema = Schema.fromJsonString(
            Schema.Struct({
                createdAt: Schema.Finite,
                types: Schema.Array(Schema.Enum(AccountTypeEnum))
            })
        );
        const clearDraft = Effect.tryPromise({
            try: () => getStorage().removeItem(draftKey),
            catch: cause => NativeCallError.make({ cause })
        }).pipe(Effect.ignore({ log: true }));

        const detectDeviceInstrumentCode = (): string | null => {
            for (const locale of getLocales()) {
                if (isNotEmptyString(locale.currencyCode)) {
                    return locale.currencyCode.toUpperCase();
                }
            }

            return null;
        };

        const resolveDeviceInstrumentId = Effect.fn('OnboardingService.resolveDeviceInstrumentId')(function* () {
            const code = detectDeviceInstrumentCode();

            if (!isDefined(code)) {
                return DEFAULT_INSTRUMENT.id;
            }

            const instrument = yield* instrumentRepository.findByCode(code);

            return instrument?.id ?? DEFAULT_INSTRUMENT.id;
        });

        const createOnboardingAccount = Effect.fn('OnboardingService.createOnboardingAccount')(function* (
            account: OnboardingAccountOptionInterface,
            instrumentId: number
        ) {
            const input = { ...account, currentBalance: 0, includeInNetWorth: true, instrumentId };

            yield* account.type === AccountTypeEnum.DEPOSIT
                ? accountService.createDeposit({ ...input, iban: null, deadline: null, interestRate: null })
                : accountService.create(input);
        });

        const readDraft = Effect.fnUntraced(function* (createdAt: Date) {
            const stored = yield* Effect.tryPromise({
                try: () => getStorage().getItem(draftKey),
                catch: cause => NativeCallError.make({ cause })
            });
            if (!isNotEmptyString(stored)) {
                return null;
            }

            const draft = yield* Schema.decodeEffect(DraftSchema)(stored).pipe(Effect.orElseSucceed(() => null));

            if (draft?.createdAt !== createdAt.getTime()) {
                yield* clearDraft;

                return null;
            }

            return draft.types;
        });

        const provisionAccounts = Effect.fn('OnboardingService.provisionAccounts')(
            function* (accounts: readonly OnboardingAccountOptionInterface[]) {
                const { defaultInstrumentId } = yield* settingsRepository.getSettings();
                const instrumentId = defaultInstrumentId ?? DEFAULT_INSTRUMENT.id;
                const existingAccounts = yield* accountRepository.findOwnActiveAccounts;
                const existingTypes = new Set(existingAccounts.map(existingAccount => existingAccount.type));
                const accountsToCreate = accounts.filter(account => !existingTypes.has(account.type));

                yield* Effect.forEach(accountsToCreate, account => createOnboardingAccount(account, instrumentId), { discard: true });
            },
            effect => Db.transaction(effect)
        );

        return {
            clearAccountDraft: clearDraft,
            readAccountDraft: Effect.fn('OnboardingService.readAccountDraft')(function* () {
                const settings = yield* settingsRepository.getSettings();
                const step = ONBOARDING_STEP_ORDER.at(settings.onboardingStep);

                if (step === OnboardingStepEnum.PROVISION && !settings.isOnboardingCompleted) {
                    return null;
                }

                if (settings.isOnboardingCompleted || settings.isPinEnabled || step === OnboardingStepEnum.BALANCES) {
                    yield* clearDraft;

                    return null;
                }

                if (
                    step !== OnboardingStepEnum.PROTECTION &&
                    step !== OnboardingStepEnum.PIN &&
                    step !== OnboardingStepEnum.SEAL &&
                    step !== OnboardingStepEnum.ACCOUNTS
                ) {
                    return null;
                }

                return yield* readDraft(settings.createdAt);
            }),
            saveAccountDraft: Effect.fn('OnboardingService.saveAccountDraft')(function* (types: readonly AccountTypeEnum[]) {
                const { createdAt } = yield* settingsRepository.getSettings();
                const encoded = yield* Schema.encodeEffect(DraftSchema)({ createdAt: createdAt.getTime(), types }).pipe(Effect.orDie);

                yield* Effect.tryPromise({
                    try: () => getStorage().setItem(draftKey, encoded),
                    catch: cause => NativeCallError.make({ cause })
                });
            }),
            initializeLocale: Effect.fn('OnboardingService.initializeLocale')(function* () {
                const { onboardingStep, isOnboardingCompleted } = yield* settingsRepository.getSettings();
                const [{ count }] = yield* accountRepository.count;

                if (isOnboardingCompleted || isPositiveNumber(onboardingStep) || isPositiveNumber(count)) {
                    return;
                }

                const language = i18nGetOSLocale();
                const instrumentId = yield* resolveDeviceInstrumentId();

                yield* settingsRepository.update({ defaultInstrumentId: instrumentId, language });
            }),
            provisionAccounts,
            resumeAfterSeal: Effect.fn('OnboardingService.resumeAfterSeal')(
                function* () {
                    const settings = yield* settingsRepository.getSettings();
                    const step = ONBOARDING_STEP_ORDER.at(settings.onboardingStep);

                    if (settings.isOnboardingCompleted || !settings.isPinEnabled || step !== OnboardingStepEnum.PROVISION) {
                        return step === OnboardingStepEnum.BALANCES ? OnboardingStepEnum.BALANCES : OnboardingStepEnum.ACCOUNTS;
                    }

                    const types = yield* readDraft(settings.createdAt);
                    const options = ONBOARDING_ACCOUNT_OPTIONS.filter(option => types?.includes(option.type));
                    if (!isPositiveNumber(options.length) || options.length !== types?.length) {
                        return OnboardingStepEnum.ACCOUNTS;
                    }

                    yield* provisionAccounts(options.map(option => ({ ...option, title: i18n._(option.title) })));
                    yield* settingsRepository.update({ onboardingStep: ONBOARDING_STEP_ORDER.indexOf(OnboardingStepEnum.BALANCES) });

                    return OnboardingStepEnum.BALANCES;
                },
                effect => Db.transaction(effect).pipe(Effect.tap(step => (step === OnboardingStepEnum.BALANCES ? clearDraft : Effect.void)))
            ),
            saveBalances: (balances: OnboardingBalanceInputInterface[]) =>
                Db.transaction(
                    Effect.forEach(
                        balances,
                        ({ accountId, balance }) => accountService.updateById(accountId, { currentBalance: balance }),
                        {
                            discard: true
                        }
                    )
                ),
            complete: Db.transaction(settingsRepository.update({ isOnboardingCompleted: true })).pipe(Effect.tap(() => clearDraft))
        };
    })
}) {
    static readonly layer = Layer.effect(OnboardingService, OnboardingService.make).pipe(
        Layer.provide([AccountRepository.layer, InstrumentRepository.layer, SettingsRepository.layer, AccountService.layer])
    );
}
