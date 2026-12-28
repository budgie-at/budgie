import { AccountTypeEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import type { AccountEntityInterface } from '@budgie/contracts';

export const isTransferableAccount = <TAccount extends Pick<AccountEntityInterface, 'type'>>(
    account: TAccount | undefined
): account is TAccount => isDefined(account) && account.type !== AccountTypeEnum.DEBT;
