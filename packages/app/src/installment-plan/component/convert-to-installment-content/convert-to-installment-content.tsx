import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { useLingui } from '@lingui/react/macro';
import * as Schema from 'effect/Schema';
import { FormProvider, useForm } from 'react-hook-form';
import { View } from 'react-native';
import Animated, { LayoutAnimationConfig, LinearTransition } from 'react-native-reanimated';

import { isNotEmptyString } from '@rnw-community/shared';

import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { ENTRANCE_DURATION } from '../../../@generic/constant/entrance-motion.constant';
import { EASE_OUT } from '../../../@generic/constant/motion.constant';
import { useMorphingSheetCommit } from '../../../@generic/hook/use-morphing-sheet-commit.hook';
import { ConvertToInstallmentFormSchema } from '../../constant/convert-to-installment-form-schema.constant';
import { useInstallmentAmountLabel } from '../../hook/use-installment-amount-label.hook';
import { useInstallmentSplit } from '../../hook/use-installment-split.hook';
import { ConvertToInstallmentCreateButton } from '../convert-to-installment-create-button/convert-to-installment-create-button';
import { ConvertToInstallmentFee } from '../convert-to-installment-fee/convert-to-installment-fee';
import { ConvertToInstallmentHeader } from '../convert-to-installment-header/convert-to-installment-header';
import { ConvertToInstallmentParts } from '../convert-to-installment-parts/convert-to-installment-parts';
import { InstallmentCountPicker } from '../installment-count-picker/installment-count-picker';
import { InstallmentTimeline } from '../installment-timeline/installment-timeline';

import type { ConvertToInstallmentFormValues } from '../../constant/convert-to-installment-form-schema.constant';
import type { ConvertToInstallmentModalParamsInterface } from '../../interface/convert-to-installment-modal-params.interface';

interface Props {
    readonly params: ConvertToInstallmentModalParamsInterface;
    readonly onCommit: (accountId: number) => void;
}

const DEFAULT_INSTALLMENT_COUNT = 3;
const FIRST_PART_TITLE_PREFIX = /^Платіж\s+/u;
const FEE_LAYOUT = LinearTransition.duration(ENTRANCE_DURATION).easing(EASE_OUT);

export const ConvertToInstallmentContent = ({ params, onCommit }: Props) => {
    const { t } = useLingui();
    const commit = useMorphingSheetCommit(onCommit);
    const strippedTitle = params.title.replace(FIRST_PART_TITLE_PREFIX, '').trim();
    const form = useForm<ConvertToInstallmentFormValues>({
        mode: 'onChange',
        resolver: standardSchemaResolver(Schema.toStandardSchemaV1(ConvertToInstallmentFormSchema)),
        defaultValues: {
            installmentCount: DEFAULT_INSTALLMENT_COUNT,
            totalAmount: null,
            feePercent: 0,
            title: isNotEmptyString(strippedTitle) ? strippedTitle : t`Installment plan`
        }
    });
    const split = useInstallmentSplit(form.control, params.amount);
    const formatAmount = useInstallmentAmountLabel();

    const handleSelectCount = (count: number) => void form.setValue('installmentCount', count, { shouldValidate: true });

    const formattedPaid = formatAmount(params.amount, params.instrumentSymbol);
    const recoveryNote =
        split.planTotal > params.amount ? t`Raise the total or choose fewer payments` : t`Raise the total above the paid ${formattedPaid}`;

    return (
        <FormProvider {...form}>
            <LayoutAnimationConfig skipEntering>
                <ScrollableSheetCard
                    header={<SheetTitleRow title={t`Pay in parts`} />}
                    ratio={1}
                    contentClassName="gap-y-md px-3xl"
                    footer={
                        <ConvertToInstallmentCreateButton params={params} split={split} recoveryNote={recoveryNote} onResolve={commit} />
                    }
                >
                    <View className="gap-y-3xl">
                        <ConvertToInstallmentHeader params={params} />
                        <ConvertToInstallmentParts params={params} split={split} recoveryNote={recoveryNote} />
                    </View>
                    <View className="gap-y-md">
                        <InstallmentCountPicker selectedCount={split.installmentCount} onSelect={handleSelectCount} />
                        {split.isSplittable ? (
                            <InstallmentTimeline operatedAt={params.operatedAt} installmentCount={split.installmentCount} />
                        ) : null}
                    </View>
                    <Animated.View className="overflow-hidden rounded-[28px]" layout={FEE_LAYOUT}>
                        <ConvertToInstallmentFee instrumentSymbol={params.instrumentSymbol} split={split} />
                    </Animated.View>
                </ScrollableSheetCard>
            </LayoutAnimationConfig>
        </FormProvider>
    );
};
