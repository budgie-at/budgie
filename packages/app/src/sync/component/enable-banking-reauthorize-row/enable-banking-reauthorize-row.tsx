import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { useSingleFlight } from '../../../@generic/hook/use-single-flight.hook';
import { useBankIntegration } from '../../context/bank-integration.context';
import { useEnableBankingBankLoading } from '../../hook/use-enable-banking-bank-loading.hook';
import { EnableBankingConnectionCardSelector } from '../enable-banking-connection-card/enable-banking-connection-card.selector';

interface Props {
    readonly subtitle: string;
}

export const EnableBankingReauthorizeRow = ({ subtitle }: Props) => {
    const { t } = useLingui();
    const { integration } = useBankIntegration();
    const { reauthorize } = useEnableBankingBankLoading(null);
    const { run } = useSingleFlight();

    const handlePress = () => run(reauthorize(integration.id));

    return (
        <GroupedListRow
            left={<GroupedListIcon icon={UserIconNameEnum.RefreshCw} />}
            title={<Text className="text-primary text-[17px] font-semibold">{t`Authorize again`}</Text>}
            subtitle={<Text className="text-secondary-foreground text-[13px] leading-[18px]">{subtitle}</Text>}
            onPress={handlePress}
            testID={EnableBankingConnectionCardSelector.Reauthorize}
        />
    );
};
