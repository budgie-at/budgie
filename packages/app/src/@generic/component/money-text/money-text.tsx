import { useAtomValue } from '@effect/atom-react/Hooks';
import { cva } from 'class-variance-authority';
import { Text } from 'react-native';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { useFormatDigits } from '../../../i18n/hook/use-format-digits.hook';
import { resolveDisplayDecimalPlaces } from '../../../i18n/utils/resolve-display-decimal-places.util';
import { decimalPlacesAtom } from '../../../settings/constants/settings-atoms.constant';
import { FOREGROUND_COLOR_PALETTE } from '../../constant/foreground-color-palette.constant';
import { ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/row-max-font-size-multiplier.constant';
import { MoneyTextVariantEnum } from '../../enum/money-text-variant.enum';
import { useProtectedAmountLabel } from '../../hook/use-protected-amount-label.hook';
import { ColorPaletteVariant } from '../../type/color-palette-variant.type';
import { cn } from '../../utils/cn.util';
import { toTrueMinus } from '../../utils/to-true-minus.util';
import { ProtectedText } from '../protected-text/protected-text';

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
    const settingsDecimalPlaces = useAtomValue(decimalPlacesAtom);
    const decimalPlaces = decimalPlacesOverride ?? resolveDisplayDecimalPlaces(amount, settingsDecimalPlaces);
    const formatDigits = useFormatDigits(decimalPlaces);
    const protectAmount = useProtectedAmountLabel();

    const isZero = formatDigits(Math.abs(amount)) === formatDigits(0);
    const formatted = isZero ? formatDigits(0, instrumentSymbol) : toTrueMinus(formatDigits(amount, instrumentSymbol));
    const fractionStart =
        isPositiveNumber(decimalPlaces) && Math.abs(amount) >= 1 ? formatted.length - decimalPlaces - 1 : formatted.length;
    const accessibilityLabel = `${prefix}${protectAmount(amount, instrumentSymbol)}`;
    const isSignTone = variant !== MoneyTextVariantEnum.CAPTION && !isDefined(tone);
    const toneClassName = cn(
        isDefined(tone) && FOREGROUND_COLOR_PALETTE[tone],
        isSignTone && isZero && 'text-secondary-foreground',
        isSignTone && !isZero && amount < 0 && 'text-destructive-foreground',
        isSignTone && !isZero && amount > 0 && 'text-primary'
    );

    return (
        <ProtectedText
            testID={testID}
            accessibilityLabel={accessibilityLabel}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            minimumFontScale={0.6}
            className={cn(wholeVariants({ variant }), toneClassName)}
        >
            {`${prefix}${formatted.slice(0, fractionStart)}`}
            <Text className={fractionVariants({ variant })}>{formatted.slice(fractionStart)}</Text>
        </ProtectedText>
    );
};
