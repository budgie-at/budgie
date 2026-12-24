import { t } from '@lingui/core/macro';

import { isNotEmptyString } from '@rnw-community/shared';

import type { ConsolidationSourceRowInterface } from '@budgie/contracts';

export const getConsolidationSourceTitle = (source: Pick<ConsolidationSourceRowInterface, 'sourceTitle' | 'sourceComment'>): string => {
    if (isNotEmptyString(source.sourceTitle)) {
        return source.sourceTitle;
    }

    if (isNotEmptyString(source.sourceComment)) {
        return source.sourceComment;
    }

    return t`Original transaction`;
};
