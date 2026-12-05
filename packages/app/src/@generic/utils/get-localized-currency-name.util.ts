import { InstrumentTypeEnum } from '@budgie/contracts';

import type { InstrumentEntityInterface } from '@budgie/contracts';

const ISO_CURRENCY_CODE = /^[A-Z]{3}$/u;

export const getLocalizedCurrencyName = (locale: string, instrument: Pick<InstrumentEntityInterface, 'code' | 'name' | 'type'>): string => {
    if (instrument.type !== InstrumentTypeEnum.FIAT || !ISO_CURRENCY_CODE.test(instrument.code)) {
        return instrument.name;
    }

    const localizedName = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: instrument.code,
        currencyDisplay: 'name',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0
    })
        .format(1)
        .replaceAll(/\d/gu, '')
        .trim();

    if (localizedName.length <= instrument.code.length) {
        return instrument.name;
    }

    return `${localizedName.charAt(0).toLocaleUpperCase(locale)}${localizedName.slice(1)}`;
};
