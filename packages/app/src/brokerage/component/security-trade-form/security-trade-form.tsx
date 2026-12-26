import { UserIconNameEnum } from '@budgie/contracts';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import { useEffect, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';

import { isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { FixedChromePage } from '../../../@generic/component/fixed-chrome-page/fixed-chrome-page';
import { FormLayoutGroup } from '../../../@generic/component/form-layout-group/form-layout-group';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { HeaderBackButton } from '../../../@generic/component/header-back-button/header-back-button';
import { OperatedAtField } from '../../../@generic/component/operated-at-field/operated-at-field';
import { useScreenFlight } from '../../../@generic/hook/use-screen-flight.hook';
import { goBackOrReplace } from '../../../@generic/utils/go-back-or-replace.util';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { DEFAULT_DECIMAL_PLACES } from '../../../i18n/constant/default-decimal-places.constant';
import { roundHalfExpand } from '../../../market-data/utils/round-half-expand.util';
import { SECURITY_PRICE_MAX_DECIMALS } from '../../constant/security-price-max-decimals.constant';
import { SecurityTradeFormSchema } from '../../constant/security-trade-form-schema.constant';
import { SecurityTradeSideEnum } from '../../enum/security-trade-side.enum';
import { InsufficientSecurityHoldingError } from '../../error/insufficient-security-holding.error';
import { BrokerageSelector } from '../../selector/brokerage.selector';
import { SecurityTradeNumberField } from '../security-trade-number-field/security-trade-number-field';
import { SecurityTradePriceHint } from '../security-trade-price-hint/security-trade-price-hint';
import { SecurityTradeQuantityHint } from '../security-trade-quantity-hint/security-trade-quantity-hint';
import { SecurityTradeSaveFooter } from '../security-trade-save-footer/security-trade-save-footer';
import { SecurityTradeTotalField } from '../security-trade-total-field/security-trade-total-field';

import type { AppServices } from '../../../@generic/runtime/app.runtime';
import type { SecurityTradeFormValues } from '../../constant/security-trade-form-schema.constant';
import type { useSecurityPriceQuery } from '../../query/use-security-price.query';
import type { ReactNode } from 'react';

interface Props<E> {
    readonly side: SecurityTradeSideEnum;
    readonly symbol: string;
    readonly currencySymbol: string;
    readonly maxQuantity: number | null;
    readonly suggestedPrice: Pick<ReturnType<typeof useSecurityPriceQuery>, 'isUnavailable' | 'missingRateCurrency' | 'price'>;
    readonly onSubmit: (values: SecurityTradeFormValues) => Effect.Effect<unknown, E, AppServices>;
    readonly defaultValues?: SecurityTradeFormValues;
    readonly children?: ReactNode;
}

// eslint-disable-next-line max-lines-per-function, max-statements -- Form orchestration component with multiple hooks and handlers
export const SecurityTradeForm = <E,>(props: Props<E>) => {
    const { side, symbol, currencySymbol, maxQuantity, suggestedPrice, onSubmit, defaultValues, children } = props;
    const { t } = useLingui();
    const [operatedAt] = useState(() => new Date());
    const form = useForm<SecurityTradeFormValues>({
        mode: 'onChange',
        resolver: standardSchemaResolver(Schema.toStandardSchemaV1(SecurityTradeFormSchema)),
        defaultValues: defaultValues ?? { quantity: 0, price: 0, fee: 0, total: 0, operatedAt }
    });
    const { finishWhenFocused, isLoading, run } = useScreenFlight();
    const identityRef = useRef({ symbol, currencySymbol });

    useEffect(() => {
        if (identityRef.current.currencySymbol !== currencySymbol) {
            form.resetField('fee');
        }

        if (identityRef.current.symbol !== symbol || identityRef.current.currencySymbol !== currencySymbol) {
            identityRef.current = { symbol, currencySymbol };
            form.resetField('price');
        }

        if (form.getFieldState('price').isDirty) {
            return;
        }

        if (isPositiveNumber(suggestedPrice.price)) {
            form.setValue('price', suggestedPrice.price, { shouldValidate: true });
        } else {
            form.resetField('price');
        }
    }, [form, currencySymbol, symbol, suggestedPrice.price]);

    const handlePriceDriverChange = () => {
        const { quantity, fee, total } = form.getValues();

        if (isPositiveNumber(total) && isPositiveNumber(quantity)) {
            const tradeAmount = total + (side === SecurityTradeSideEnum.BUY ? -fee : fee);

            form.setValue('price', roundHalfExpand(tradeAmount / quantity, SECURITY_PRICE_MAX_DECIMALS), {
                shouldDirty: true,
                shouldValidate: true
            });
        }
    };
    const handlePriceChange = () => {
        form.setValue('total', 0);
    };

    const handleSave = form.handleSubmit(values =>
        run(
            onSubmit(values).pipe(
                Effect.tap(() => finishWhenFocused(() => void goBackOrReplace('/'))),
                Effect.catchIf(Schema.is(InsufficientSecurityHoldingError), () =>
                    Effect.sync(
                        () => void form.setError('quantity', { type: 'server', message: t`Not enough shares held on the trade date` })
                    )
                ),
                toastOnFailure(t`Could not save the trade`)
            )
        )
    );

    const isReady = isNotEmptyString(symbol);
    const buyTitle = isReady ? t`Buy ${symbol}` : t`Add position`;
    const sellTitle = isReady ? t`Sell ${symbol}` : t`Sell`;
    const title = side === SecurityTradeSideEnum.BUY ? buyTitle : sellTitle;
    const priceFooter = (
        <SecurityTradePriceHint
            missingRateCurrency={suggestedPrice.missingRateCurrency}
            isUnavailable={suggestedPrice.isUnavailable}
            currencySymbol={currencySymbol}
        />
    );

    return (
        <GroupedSurface>
            <FormProvider {...form}>
                <FixedChromePage
                    title={title}
                    leading={<HeaderBackButton />}
                    testID={BrokerageSelector.TradePage}
                    footer={
                        <SecurityTradeSaveFooter
                            side={side}
                            currencySymbol={currencySymbol}
                            maxQuantity={maxQuantity}
                            isReady={isReady}
                            isLoading={isLoading}
                            onPress={handleSave}
                        />
                    }
                >
                    <FormLayoutGroup className="gap-y-[32px]">
                        {children}
                        <GroupedListSection footer={<SecurityTradeQuantityHint maxQuantity={maxQuantity} />}>
                            <SecurityTradeNumberField
                                name="quantity"
                                label={t`Shares`}
                                icon={UserIconNameEnum.Hash}
                                placeholder={t`Number of shares`}
                                testID={BrokerageSelector.QuantityInput}
                                onChange={handlePriceDriverChange}
                            />
                        </GroupedListSection>
                        <GroupedListSection footer={priceFooter}>
                            <SecurityTradeNumberField
                                name="price"
                                label={`${t`Price per share`} (${currencySymbol})`}
                                icon={UserIconNameEnum.Tag}
                                maxDecimals={SECURITY_PRICE_MAX_DECIMALS}
                                placeholder={t`Price per share`}
                                testID={BrokerageSelector.PriceInput}
                                onChange={handlePriceChange}
                            />
                        </GroupedListSection>
                        <GroupedListSection>
                            <SecurityTradeNumberField
                                name="fee"
                                label={`${t`Fee`} (${currencySymbol})`}
                                icon={UserIconNameEnum.Receipt}
                                maxDecimals={DEFAULT_DECIMAL_PLACES}
                                placeholder={t`Optional`}
                                testID={BrokerageSelector.FeeInput}
                                onChange={handlePriceDriverChange}
                            />
                        </GroupedListSection>
                        <SecurityTradeTotalField side={side} currencySymbol={currencySymbol} onChange={handlePriceDriverChange} />
                        <OperatedAtField testID={BrokerageSelector.DateButton} />
                    </FormLayoutGroup>
                </FixedChromePage>
            </FormProvider>
        </GroupedSurface>
    );
};
