import { EnableBankingSyncService, SyncUnauthorizedError } from '@budgie/sync';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';
import { EnableBankingSetupErrorReasonEnum } from '../enum/enable-banking-setup-error-reason.enum';
import { EnableBankingSetupError } from '../error/enable-banking-setup.error';
import { EnableBankingConnectionService } from '../service/enable-banking-connection.service';

import { useExplainEnableBankingError } from './use-explain-enable-banking-error.hook';

import type { EnableBankingBankInterface } from '@budgie/sync';

export const useEnableBankingBankLoading = (connectAccountId: number | null) => {
    const { t } = useLingui();
    const explainError = useExplainEnableBankingError();

    const loadBanks = (applicationId: string) =>
        Effect.flatMap(EnableBankingSyncService, service => service.listBanks(applicationId)).pipe(
            Effect.mapError(error =>
                Schema.is(SyncUnauthorizedError)(error)
                    ? EnableBankingSetupError.make({ reason: EnableBankingSetupErrorReasonEnum.INACTIVE_APPLICATION })
                    : error
            )
        );

    const reportStartFailure = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        effect.pipe(Effect.mapError(explainError), toastOnFailure(t`Could not start the authorization`));
    const openAuthorization = <E, R>(begin: Effect.Effect<Fiber.Fiber<void, EnableBankingSetupError> | null, E, R>) =>
        reportStartFailure(begin).pipe(
            Effect.flatMap(browserSession =>
                isDefined(browserSession)
                    ? Fiber.join(browserSession).pipe(reportStartFailure, Effect.ignore({ log: true }), Effect.forkDetach)
                    : Effect.void
            ),
            Effect.asVoid
        );

    return {
        loadBanks,
        beginAuthorization: (applicationId: string, bank: EnableBankingBankInterface) =>
            openAuthorization(
                Effect.flatMap(EnableBankingConnectionService, connection => connection.begin(applicationId, bank, null, connectAccountId))
            ),
        restartAuthorization: openAuthorization(Effect.flatMap(EnableBankingConnectionService, connection => connection.restartPending())),
        reauthorize: (integrationId: number) =>
            openAuthorization(Effect.flatMap(EnableBankingConnectionService, connection => connection.reauthorize(integrationId)))
    };
};
