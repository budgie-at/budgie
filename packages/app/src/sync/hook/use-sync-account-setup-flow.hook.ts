import { logAndContinue } from '@budgie/contracts';
import { resolveSyncErrorCode } from '@budgie/sync';
import { useLingui } from '@lingui/react/macro';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import { NotificationFeedbackType } from 'expo-haptics';
import { router } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { useProcessingHaptic } from '../../@generic/hook/use-processing-haptic.hook';
import { useScreenFlight } from '../../@generic/hook/use-screen-flight.hook';
import { useVibration } from '../../@generic/hook/use-vibration.hook';
import { goBackOrReplace } from '../../@generic/utils/go-back-or-replace.util';
import { showErrorToast } from '../../@generic/utils/show-error-toast/show-error-toast';
import { useOnboardingRedirect } from '../../onboarding/hook/use-onboarding-redirect.hook';
import { SYNC_ERROR_LABEL } from '../constant/sync-error-label.constant';
import { BackgroundSyncSessionService } from '../service/background-sync-session.service';

import { useAccountSelection } from './use-account-selection.hook';

import type { AppServices } from '../../@generic/runtime/app.runtime';
import type { SyncAccountPreviewInterface } from '@budgie/sync';
import type * as Context from 'effect/Context';

const executeSyncAccountSetup = <Identifier extends AppServices, Shape>(
    service: Context.Key<Identifier, Shape>,
    setupSync: (syncService: Shape, selectedAccountIds: string[]) => Effect.Effect<unknown, Cause.YieldableError, AppServices>,
    selectedAccountIds: string[]
) =>
    Effect.gen(function* () {
        const syncService = yield* service;
        yield* setupSync(syncService, selectedAccountIds);
        yield* Effect.flatMap(BackgroundSyncSessionService, sessionService => sessionService.ensureActive(true)).pipe(logAndContinue);
    });

const loadSyncAccountPreviews = <Identifier extends AppServices, Shape>(
    service: Context.Key<Identifier, Shape>,
    loadPreviews: (syncService: Shape) => Effect.Effect<SyncAccountPreviewInterface[] | null, Cause.YieldableError, AppServices>,
    onLoaded: (previews: SyncAccountPreviewInterface[]) => void
) =>
    Effect.gen(function* () {
        const previews = yield* Effect.flatMap(service, loadPreviews);
        if (isDefined(previews)) {
            onLoaded(previews);
        }
    });

export const useSyncAccountSetupFlow = <Identifier extends AppServices, Shape>(
    service: Context.Key<Identifier, Shape>,
    setupSync: (syncService: Shape, selectedAccountIds: string[]) => Effect.Effect<unknown, Cause.YieldableError, AppServices>
) => {
    const { t } = useLingui();
    const [hapticNotification] = useVibration();
    const { finishWhenFocused, isLoading, run } = useScreenFlight();
    const accountSelection = useAccountSelection();
    const onboardingHref = useOnboardingRedirect();

    const exitHref = onboardingHref ?? '/';

    useProcessingHaptic(isLoading);

    const onFailure =
        (fallbackMessage: string, report: (message: string) => void) =>
        <A, E, R>(effect: Effect.Effect<A, E, R>) =>
            Effect.tapCause(effect, cause => {
                const errorCode = resolveSyncErrorCode(cause.pipe(Cause.squash));
                const message = isDefined(errorCode) ? t(SYNC_ERROR_LABEL[errorCode]) : fallbackMessage;

                return Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.sync(() => void report(message));
            });

    const handleGoBack = () => void goBackOrReplace(exitHref);

    const handleSetupSync = () =>
        run(
            executeSyncAccountSetup(service, setupSync, [...accountSelection.selectedAccounts]).pipe(
                Effect.tap(() => Effect.sync(() => void hapticNotification(NotificationFeedbackType.Success))),
                Effect.tap(() => finishWhenFocused(() => void router.dismissTo(exitHref))),
                onFailure(
                    t`Budgie couldn’t finish connecting. Try again in a moment.`,
                    message => void showErrorToast(t`Could not set up sync`, message)
                )
            )
        );

    const fetchAccountPreviews = (
        loadPreviews: (syncService: Shape) => Effect.Effect<SyncAccountPreviewInterface[] | null, Cause.YieldableError, AppServices>,
        onLoaded: (previews: SyncAccountPreviewInterface[]) => void,
        onFailed: (message: string) => void
    ) =>
        run(
            loadSyncAccountPreviews(service, loadPreviews, onLoaded).pipe(
                onFailure(t`Budgie couldn’t load your accounts. Try again in a moment.`, onFailed)
            )
        );

    const isStartSyncDisabled = isLoading || accountSelection.selectedAccounts.size === 0;

    return { accountSelection, isLoading, fetchAccountPreviews, handleGoBack, handleSetupSync, isStartSyncDisabled };
};
