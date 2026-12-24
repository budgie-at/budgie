import { AccountTypeEnum, InstrumentTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { YIELD_GROUP_BY_KIND } from '@budgie/market';

import { isDefined } from '@rnw-community/shared';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { YieldCryptoIcon } from '../yield-crypto-icon/yield-crypto-icon';
import { YieldGroupIcon } from '../yield-group-icon/yield-group-icon';

import type { YieldPositionSummaryInterface } from '@budgie/market';

interface Props {
    readonly position: Pick<YieldPositionSummaryInterface, 'accountType' | 'instrumentCode' | 'instrumentType' | 'kind'>;
}

export const YieldPositionIcon = ({ position }: Props) => {
    const isRated = position.accountType === AccountTypeEnum.DEPOSIT || position.accountType === AccountTypeEnum.SAVINGS;
    const group = isDefined(position.kind) ? YIELD_GROUP_BY_KIND[position.kind] : null;
    const fallbackIcon = isRated ? UserIconNameEnum.PiggyBank : UserIconNameEnum.Landmark;

    if (position.instrumentType === InstrumentTypeEnum.CRYPTO) {
        return <YieldCryptoIcon code={position.instrumentCode} />;
    }

    return isDefined(group) ? <YieldGroupIcon group={group} /> : <GroupedListIcon icon={fallbackIcon} />;
};
