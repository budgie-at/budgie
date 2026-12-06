import { ExternalSourceEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { BANK_CREDENTIALS_STEP_CONFIG } from '../../constant/bank-credentials-step-config.constant';
import { SyncGuideStep } from '../sync-guide-step/sync-guide-step';
import { SyncTokenPageStep } from '../sync-token-page-step/sync-token-page-step';

interface Props {
    readonly provider: ExternalSourceEnum;
}

export const SyncCredentialsStepHeader = ({ provider }: Props) => {
    const { t } = useLingui();
    const config = BANK_CREDENTIALS_STEP_CONFIG[provider];

    if (!isDefined(config)) {
        return null;
    }

    const { warningTitle } = config;
    const steps = config.steps.map((step, index) => ({ key: step.id, label: t(step), number: index + 2 }));

    return (
        <GroupedListSection title={t(config.stepsTitle)} {...(isDefined(warningTitle) && { footer: t(warningTitle) })}>
            <SyncTokenPageStep
                url={config.url}
                label={t(config.openStep)}
                detail={t(config.openStepDetail)}
                modalTitle={t(config.modalTitle)}
            />
            {steps.map(step => (
                <SyncGuideStep key={step.key} number={step.number}>
                    {step.label}
                </SyncGuideStep>
            ))}
        </GroupedListSection>
    );
};
