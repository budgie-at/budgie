import { use } from 'react';

import { isDefined } from '@rnw-community/shared';

import { YieldScreenContext } from '../../context/yield-screen.context';
import { YieldPayoutRowContent } from '../yield-payout-row-content/yield-payout-row-content';
import { YieldRowSurface } from '../yield-row-surface/yield-row-surface';

import type { TransactionListRowPositionEnum } from '../../../transaction/enum/transaction-list-row-position.enum';
import type { YieldPayoutRowPropsInterface } from '../../interface/yield-payout-row-props.interface';

interface Props extends YieldPayoutRowPropsInterface {
    readonly rowPosition: TransactionListRowPositionEnum;
}

const SCOPED_SEPARATOR_INSET = 16;

export const YieldPayoutRow = ({ rowPosition, ...content }: Props) => {
    const { screenKey } = use(YieldScreenContext);
    const isScoped = isDefined(screenKey.key.positionAccountId);

    return (
        <YieldRowSurface position={rowPosition} {...(isScoped && { separatorInset: SCOPED_SEPARATOR_INSET })}>
            <YieldPayoutRowContent {...content} />
        </YieldRowSurface>
    );
};
