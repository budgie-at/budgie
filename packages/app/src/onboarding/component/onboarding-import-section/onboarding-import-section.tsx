import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { Icon } from '../../../@generic/component/icon/icon';
import { OnboardingBalancesSelector } from '../onboarding-balances/onboarding-balances.selector';

import type { PropsWithChildren } from 'react';

export const OnboardingImportSection = ({ children }: PropsWithChildren) => {
    const { t } = useLingui();
    const [isExpanded, setIsExpanded] = useState(false);
    const handleToggle = () => void setIsExpanded(current => !current);
    const toggleProps = { accessibilityState: { expanded: isExpanded } };
    const chevron = isExpanded ? UserIconNameEnum.ChevronUp : UserIconNameEnum.ChevronDown;

    return (
        <GroupedListSection>
            <GroupedListRow
                testID={OnboardingBalancesSelector.ImportToggle}
                title={t`Connect a bank or import a statement`}
                subtitle={t`Optional`}
                right={<Icon icon={chevron} size={16} className="text-secondary-foreground" />}
                pressableProps={toggleProps}
                onPress={handleToggle}
            />
            {isExpanded ? children : null}
        </GroupedListSection>
    );
};
