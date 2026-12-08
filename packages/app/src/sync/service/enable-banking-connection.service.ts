import { BankIntegrationRepository } from '@budgie/contracts';
import {
    EnableBankingCallbackError,
    EnableBankingCallbackFailureEnum,
    EnableBankingSyncService,
    EnableBankingTokenSchema
} from '@budgie/sync';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as FiberHandle from 'effect/FiberHandle';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform } from 'react-native';

import { emptyFn, isDefined } from '@rnw-community/shared';

import { ENABLE_BANKING_CALLBACK_URL } from '../constant/enable-banking-callback-url.constant';
import { ENABLE_BANKING_RELAY_URL } from '../constant/enable-banking-relay-url.constant';
import { EnableBankingSetupErrorReasonEnum } from '../enum/enable-banking-setup-error-reason.enum';
import { EnableBankingSetupError } from '../error/enable-banking-setup.error';
import { parseEnableBankingApplicationId } from '../utils/parse-enable-banking-application-id.util';
import { parseEnableBankingPem } from '../utils/parse-enable-banking-pem.util';

import { EnableBankingSecureStore } from './enable-banking-secure-store.service';

import type { EnableBankingBankInterface, EnableBankingPendingAuthorizationInterface } from '@budgie/sync';

export class EnableBankingConnectionService extends Context.Service<EnableBankingConnectionService>()(
    '@budgie/app/EnableBankingConnectionService',
    {
        make: Effect.gen(function* () {
            const secureStore = yield* EnableBankingSecureStore;
            const enableBankingSyncService = yield* EnableBankingSyncService;
            const bankIntegrationRepository = yield* BankIntegrationRepository;
            const browserSession = yield* FiberHandle.make();
            const decodeToken = Schema.decodeUnknownEffect(Schema.fromJsonString(EnableBankingTokenSchema));

            const fail = (reason: EnableBankingSetupErrorReasonEnum) => EnableBankingSetupError.make({ reason });
            const openExternalUrl = (target: string) =>
                Effect.tryPromise({
                    try: () => Linking.openURL(target),
                    catch: () => fail(EnableBankingSetupErrorReasonEnum.BROWSER_UNAVAILABLE)
                }).pipe(Effect.asVoid);
            const closeBrowser = Effect.gen(function* () {
                yield* FiberHandle.clear(browserSession);
                if (Platform.OS === 'ios') {
                    yield* Effect.ignore(Effect.tryPromise({ try: () => WebBrowser.dismissBrowser(), catch: emptyFn }));
                }
            });
            const openAuthorizationUrl = Effect.fnUntraced(function* (target: string) {
                yield* closeBrowser;
                if (Platform.OS !== 'ios' || !target.startsWith('https://')) {
                    yield* openExternalUrl(target);

                    return null;
                }

                return yield* FiberHandle.run(
                    browserSession,
                    Effect.tryPromise({
                        try: () => WebBrowser.openBrowserAsync(target, { dismissButtonStyle: 'cancel' }),
                        catch: () => fail(EnableBankingSetupErrorReasonEnum.BROWSER_UNAVAILABLE)
                    }).pipe(
                        Effect.filterOrFail(
                            result => result.type !== WebBrowser.WebBrowserResultType.LOCKED,
                            () => fail(EnableBankingSetupErrorReasonEnum.BROWSER_UNAVAILABLE)
                        ),
                        Effect.asVoid,
                        Effect.catch(() => openExternalUrl(target))
                    )
                );
            });

            const begin = Effect.fn('EnableBankingConnectionService.begin')(function* (
                applicationId: string,
                bank: Pick<EnableBankingBankInterface, 'name' | 'country' | 'maximumConsentValiditySeconds'>,
                integrationId: number | null,
                connectAccountId: number | null = null
            ) {
                const { url, pending } = yield* enableBankingSyncService.startAuthorization({
                    applicationId,
                    aspspName: bank.name,
                    aspspCountry: bank.country,
                    integrationId,
                    connectAccountId,
                    callbackUrl: ENABLE_BANKING_CALLBACK_URL,
                    redirectUrl: ENABLE_BANKING_RELAY_URL,
                    maximumConsentValiditySeconds: bank.maximumConsentValiditySeconds
                });
                yield* secureStore.savePending(pending);

                return yield* openAuthorizationUrl(url);
            });
            const beginForBankName = Effect.fnUntraced(function* (
                target: Pick<
                    EnableBankingPendingAuthorizationInterface,
                    'applicationId' | 'aspspName' | 'aspspCountry' | 'integrationId' | 'connectAccountId'
                >
            ) {
                const banks = yield* enableBankingSyncService.listBanks(target.applicationId, target.aspspCountry);
                const bank = banks.find(candidate => candidate.name === target.aspspName);
                if (!isDefined(bank)) {
                    return yield* fail(EnableBankingSetupErrorReasonEnum.BANK_UNAVAILABLE);
                }

                return yield* begin(target.applicationId, bank, target.integrationId, target.connectAccountId);
            });

            return {
                begin,
                closeBrowser,
                discardPending: closeBrowser.pipe(Effect.andThen(secureStore.removePending)),
                findSavedApplicationId: Effect.fn('EnableBankingConnectionService.findSavedApplicationId')(function* () {
                    const lastApplicationId = yield* secureStore.readLastApplicationId;
                    for (const applicationId of [lastApplicationId, ...(yield* enableBankingSyncService.listApplicationIds)].filter(
                        isDefined
                    )) {
                        const storedKey = yield* secureStore.readKey(applicationId);
                        if (isDefined(storedKey)) {
                            return applicationId;
                        }
                    }

                    return null;
                }),
                pickKeyFile: Effect.fn('EnableBankingConnectionService.pickKeyFile')(function* () {
                    return yield* Effect.acquireUseRelease(
                        Effect.tryPromise({
                            try: () => DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: Platform.OS !== 'ios' }),
                            catch: () => fail(EnableBankingSetupErrorReasonEnum.UNREADABLE_FILE)
                        }),
                        result => {
                            const asset = result.assets?.at(0);
                            if (result.canceled || !isDefined(asset)) {
                                return Effect.succeed(null);
                            }

                            return Effect.tryPromise({
                                try: () => new File(asset.uri).text(),
                                catch: () => fail(EnableBankingSetupErrorReasonEnum.UNREADABLE_FILE)
                            }).pipe(
                                Effect.flatMap(parseEnableBankingPem),
                                Effect.map(pem => ({ pem, applicationId: parseEnableBankingApplicationId(asset.name) }))
                            );
                        },
                        result =>
                            Effect.ignore(
                                Effect.try({
                                    try: () => {
                                        for (const asset of result.assets ?? []) {
                                            new File(asset.uri).delete();
                                        }
                                    },
                                    catch: emptyFn
                                })
                            )
                    );
                }),
                saveKey: Effect.fn('EnableBankingConnectionService.saveKey')(function* (applicationId: string, pem: string) {
                    const previousPem = yield* secureStore.readKey(applicationId);
                    const restorePrevious = Effect.ignore(
                        (isDefined(previousPem)
                            ? secureStore.saveKey(applicationId, previousPem)
                            : secureStore.removeKey(applicationId)
                        ).pipe(Effect.andThen(enableBankingSyncService.forgetCredentials(applicationId)))
                    );

                    yield* Effect.gen(function* () {
                        yield* secureStore.saveKey(applicationId, pem);
                        const application = yield* enableBankingSyncService.validateCredentials(applicationId);
                        if (!application.isActive) {
                            return yield* fail(EnableBankingSetupErrorReasonEnum.INACTIVE_APPLICATION);
                        }
                        if (!application.redirectUrls.includes(ENABLE_BANKING_RELAY_URL)) {
                            return yield* fail(EnableBankingSetupErrorReasonEnum.REDIRECT_URL_MISSING);
                        }
                    }).pipe(Effect.onError(() => restorePrevious));
                    const previousApplicationId = yield* secureStore.readLastApplicationId;
                    if (
                        isDefined(previousApplicationId) &&
                        previousApplicationId !== applicationId &&
                        !(yield* enableBankingSyncService.listApplicationIds).includes(previousApplicationId)
                    ) {
                        yield* secureStore.removeKey(previousApplicationId);
                        yield* enableBankingSyncService.forgetCredentials(previousApplicationId);
                    }
                    yield* secureStore.saveLastApplicationId(applicationId);
                }),
                restartPending: Effect.fn('EnableBankingConnectionService.restartPending')(function* () {
                    const pending = yield* secureStore.readPending();
                    if (!isDefined(pending)) {
                        return yield* EnableBankingCallbackError.make({ failure: EnableBankingCallbackFailureEnum.EXPIRED });
                    }

                    return yield* beginForBankName(pending);
                }),
                reauthorize: Effect.fn('EnableBankingConnectionService.reauthorize')(function* (integrationId: number) {
                    const integration = yield* bankIntegrationRepository.findById(integrationId);
                    if (!isDefined(integration)) {
                        return yield* Effect.die(new Error('Bank integration not found'));
                    }

                    const { applicationId, aspspName, aspspCountry } = yield* decodeToken(integration.token).pipe(Effect.orDie);

                    return yield* beginForBankName({ applicationId, aspspName, aspspCountry, integrationId, connectAccountId: null });
                }),
                finish: Effect.fn('EnableBankingConnectionService.finish')(function* (callbackUrl: string) {
                    const pending = yield* secureStore.readPending();
                    if (!isDefined(pending)) {
                        return yield* EnableBankingCallbackError.make({ failure: EnableBankingCallbackFailureEnum.STATE_MISMATCH });
                    }

                    yield* enableBankingSyncService
                        .resolveCallbackCode(pending, callbackUrl)
                        .pipe(
                            Effect.tapError(error =>
                                error.failure === EnableBankingCallbackFailureEnum.EXPIRED ||
                                error.failure === EnableBankingCallbackFailureEnum.CANCELLED
                                    ? secureStore.removePending
                                    : Effect.void
                            )
                        );
                    yield* secureStore.removePending;

                    const authorization = yield* enableBankingSyncService.completeAuthorization(pending, callbackUrl);

                    return { ...authorization, bankName: pending.aspspName };
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(EnableBankingConnectionService, EnableBankingConnectionService.make).pipe(
        Layer.provide([EnableBankingSecureStore.layer, BankIntegrationRepository.layer]),
        Layer.provideMerge(EnableBankingSyncService.layer)
    );
}
