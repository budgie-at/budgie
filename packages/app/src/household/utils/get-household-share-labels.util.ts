import { msg } from '@lingui/core/macro';

import { isDefined } from '@rnw-community/shared';

import type { HouseholdShareLabelsInterface } from '../interface/get-household-share-labels.interface';
import type { MessageDescriptor } from '@lingui/core';

export const getHouseholdShareLabels = (
    t: (message: MessageDescriptor) => string,
    { isAvailable, isMember, organizerName, hasJoinedMember, includesLaterAccounts }: HouseholdShareLabelsInterface
) => {
    const laterFooter = isAvailable
        ? msg`Includes accounts you add later.`
        : msg`Includes accounts you add later. Starts when you sign in to iCloud.`;
    const onceFooter = isAvailable
        ? msg`Shares the accounts you have now, not ones you add later.`
        : msg`Shares the accounts you have now, not ones you add later. Starts when you sign in to iCloud.`;
    const soloFooter = includesLaterAccounts ? laterFooter : onceFooter;
    const familyFooter = includesLaterAccounts
        ? msg`Your family can see shared accounts and transactions. Parent accounts and all their sub-accounts are shared together. Sharing all includes accounts you add later.`
        : msg`Your family can see shared accounts and transactions. Parent accounts and all their sub-accounts are shared together. Sharing all shares the accounts you have now, not ones you add later.`;
    const memberTitle = isDefined(organizerName) ? t(msg`Share your accounts with ${organizerName}`) : t(msg`Share your accounts`);
    const ownerTitle = hasJoinedMember ? t(msg`Choose what to share`) : t(msg`Sharing`);
    const title = isMember ? memberTitle : ownerTitle;
    const footer = isMember || hasJoinedMember ? t(familyFooter) : t(soloFooter);

    return { title, footer };
};
