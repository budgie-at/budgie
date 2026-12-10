import { isDefined } from '@rnw-community/shared';

import { BANK_LOGO_NAMES } from '../constant/bank-logo-names.constant';

const COMBINING_MARKS = /[̀-ͯ]/gu;
const NON_ALPHANUMERIC = /[^a-z0-9]+/gu;

let slugByNormalizedName: Map<string, string> | null = null;

const getSlugByNormalizedName = (): Map<string, string> => {
    if (isDefined(slugByNormalizedName)) {
        return slugByNormalizedName;
    }

    slugByNormalizedName = new Map(
        Object.entries(BANK_LOGO_NAMES).flatMap(([slug, names]) => names.split(',').map(name => [name, slug] as const))
    );

    return slugByNormalizedName;
};

const normalizeBankName = (name: string): string =>
    name.normalize('NFD').replaceAll(COMBINING_MARKS, '').toLowerCase().replaceAll(NON_ALPHANUMERIC, '');

export const getBankLogoSlug = (name: string): string | null => getSlugByNormalizedName().get(normalizeBankName(name)) ?? null;
