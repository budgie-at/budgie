import { Redirect, useLocalSearchParams } from 'expo-router';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { LoadingScreen } from '../../../@generic/component/loading-screen/loading-screen';
import { RevealGate } from '../../../@generic/component/reveal-gate/reveal-gate';
import { IdParamInterface } from '../../../@generic/interface/id-param.interface';
import { InstitutionDetailsPage } from '../../../account/component/institution-details-page/institution-details-page';
import { useHomePageDataQuery } from '../../../account/query/use-home-page-data.query';
import { isAccountTypeSection } from '../../../account/type-guard/is-account-type-section.type-guard';
import { isInstitutionGroup } from '../../../account/type-guard/is-institution-group.type-guard';
import { useGetBankIntegrationByIdQuery } from '../../../sync/query/use-get-bank-integration-by-id.query';

import { InstitutionSelector } from './institution.selector';

export default function Institution() {
    const id = Number(useLocalSearchParams<IdParamInterface>().id);
    const { sections, balanceSummary, isLoading: isHomeLoading } = useHomePageDataQuery();
    const { integration, isLoading: isIntegrationLoading } = useGetBankIntegrationByIdQuery(id);
    const institution =
        sections
            .flatMap(section => (isAccountTypeSection(section) ? [...section.data, ...section.holdingProviders] : section.data))
            .filter(isInstitutionGroup)
            .find(group => group.integrationId === id) ?? null;
    const isLoading = isHomeLoading || isIntegrationLoading;

    if (!isLoading && (!isDefined(institution) || !isNotEmptyArray(institution.accounts) || !isDefined(integration))) {
        return <Redirect href="/" />;
    }

    const isReady = !isLoading && isDefined(institution) && isDefined(integration);

    return (
        <GroupedSurface testID={InstitutionSelector.Page}>
            {isReady ? (
                <RevealGate isLoading={false}>
                    <InstitutionDetailsPage
                        integration={integration}
                        institution={institution}
                        balancesByAccountId={balanceSummary.balancesByAccountId}
                    />
                </RevealGate>
            ) : (
                <LoadingScreen />
            )}
        </GroupedSurface>
    );
}
