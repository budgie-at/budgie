import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { StatusLabel } from '../../../@generic/component/status-label/status-label';
import { RunwayCard } from '../runway-card/runway-card';
import { RunwayVerdictFigure } from '../runway-verdict-figure/runway-verdict-figure';
import { RunwayVerdictOutlook } from '../runway-verdict-outlook/runway-verdict-outlook';

import type { RunwayComputationInterface } from '../../interface/runway-computation.interface';

interface Props {
    readonly computation: RunwayComputationInterface;
}

export const RunwayVerdict = ({ computation }: Props) => {
    const { t } = useLingui();

    const { isPositive, monthsUsed, runwayMonths } = computation;
    const decliningStatus = isDefined(runwayMonths)
        ? ({ tone: 'destructive', label: t`Burning` } as const)
        : ({ tone: 'warning', label: t`Over 5 years left` } as const);
    const { tone, label } = isPositive ? ({ tone: 'positive', label: t`Growing` } as const) : decliningStatus;
    const basisLabel = t`Based on ${monthsUsed} months`;

    return (
        <RunwayCard className="gap-y-md p-3xl">
            <StatusLabel label={label} tone={tone} trailing={basisLabel} />

            <RunwayVerdictFigure computation={computation} />

            <RunwayVerdictOutlook computation={computation} />
        </RunwayCard>
    );
};
