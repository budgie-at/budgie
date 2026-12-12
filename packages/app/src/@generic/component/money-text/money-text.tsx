import { useAtomValue } from '@effect/atom-react/Hooks';
import { cva } from 'class-variance-authority';
import { Text } from 'react-native';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { useI18nContext } from '../../../i18n/context/i18n.context';
import { resolveDisplayDecimalPlaces } from '../../../i18n/utils/resolve-display-decimal-places.util';
import { decimalPlacesAtom } from '../../../settings/constants/settings-atoms.constant';
import { FOREGROUND_COLOR_PALETTE } from '../../constant/foreground-color-palette.constant';
import { PROTECTED_AMOUNT_PLACEHOLDER } from '../../constant/protected-amount-placeholder.constant';
import { ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/row-max-font-size-multiplier.constant';
import { MoneyTextVariantEnum } from '../../enum/money-text-variant.enum';
import { useIsAmountProtected } from '../../hook/use-is-amount-protected.hook';
import { ColorPaletteVariant } from '../../type/color-palette-variant.type';
import { cn } from '../../utils/cn.util';
import { formatDigits } from '../../utils/format-digits.util';
import { toTrueMinus } from '../../utils/to-true-minus.util';

interface Props {
    readonly amount: number;
    readonly instrumentSymbol: string;
    readonly variant: MoneyTextVariantEnum;
    readonly prefix?: string;
    readonly tone?: ColorPaletteVariant;
    readonly testID?: string;
    readonly maxFontSizeMultiplier?: number;
    readonly decimalPlaces?: number;
}

const wholeVariants = cva('tabular-nums', {
    variants: {
        variant: {
            [MoneyTextVariantEnum.FIELD]: 'text-[40px] font-semibold tracking-[-1px]',
            [MoneyTextVariantEnum.ROW]: 'text-[17px] font-semibold tracking-tight',
            [MoneyTextVariantEnum.BALANCE]: 'text-[17px] font-semibold tracking-tight',
            [MoneyTextVariantEnum.CAPTION]: 'text-[13px] text-secondary-foreground'
        }
    }
});

const fractionVariants = cva('', {
    variants: {
        variant: {
            [MoneyTextVariantEnum.FIELD]: 'text-[24px] font-semibold text-secondary-foreground',
            [MoneyTextVariantEnum.ROW]: 'text-[13px] font-medium text-secondary-foreground',
            [MoneyTextVariantEnum.BALANCE]: 'text-[17px] font-semibold',
            [MoneyTextVariantEnum.CAPTION]: 'text-[11px] text-secondary-foreground'
        }
    }
});

export const MoneyText = ({
    amount,
    instrumentSymbol,
    variant,
    prefix = '',
    tone,
    testID,
    maxFontSizeMultiplier = ROW_MAX_FONT_SIZE_MULTIPLIER,
    decimalPlaces: decimalPlacesOverride
}: Props) => {
    const { intl } = useI18nContext();
    const displayDecimalPlaces = resolveDisplayDecimalPlaces(amount, useAtomValue(decimalPlacesAtom));
    const decimalPlaces = decimalPlacesOverride ?? displayDecimalPlaces;
    const isAmountProtected = useIsAmountProtected();

    const isZero = Math.abs(amount) < 0.5 / 10 ** decimalPlaces;
    const isSignTone = variant !== MoneyTextVariantEnum.CAPTION && !isDefined(tone);
    const toneClassName = cn(
        isDefined(tone) && FOREGROUND_COLOR_PALETTE[tone],
        isSignTone && isZero && 'text-secondary-foreground',
        isSignTone && !isZero && amount < 0 && 'text-destructive-foreground',
        isSignTone && !isZero && amount > 0 && 'text-primary'
    );

    const resolveDisplayParts = () => {
        if (isAmountProtected) {
            return {
                accessibilityLabel: `${prefix}${PROTECTED_AMOUNT_PLACEHOLDER}`,
                wholeText: PROTECTED_AMOUNT_PLACEHOLDER,
                fractionText: ''
            };
        }

        const rawFormatted = formatDigits(intl, isZero ? 0 : amount, instrumentSymbol, decimalPlaces);
        const formatted = isZero ? rawFormatted : toTrueMinus(rawFormatted);
        const fractionStart =
            isPositiveNumber(decimalPlaces) && Math.abs(amount) >= 1 ? formatted.length - decimalPlaces - 1 : formatted.length;
        const isDisplayZero = Math.abs(amount) < 0.5 / 10 ** displayDecimalPlaces;
        const accessibilityAmount =
            decimalPlaces === displayDecimalPlaces
                ? rawFormatted
                : formatDigits(intl, isDisplayZero ? 0 : amount, instrumentSymbol, displayDecimalPlaces);

        return {
            accessibilityLabel: `${prefix}${accessibilityAmount}`,
            wholeText: `${prefix}${formatted.slice(0, fractionStart)}`,
            fractionText: formatted.slice(fractionStart)
        };
    };

    const { accessibilityLabel, wholeText, fractionText } = resolveDisplayParts();

    return (
        <Text
            testID={testID}
            accessibilityLabel={accessibilityLabel}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            minimumFontScale={0.6}
            className={cn(wholeVariants({ variant }), toneClassName)}
        >
            {wholeText}
            {isAmountProtected ? null : <Text className={fractionVariants({ variant })}>{fractionText}</Text>}
        </Text>
    );
};
