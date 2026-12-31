import { TransactionConsolidationTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { EmptyState } from '../../../@generic/component/empty-state/empty-state';
import { EntityFormSubmitButton } from '../../../@generic/component/entity-form-submit-button/entity-form-submit-button';
import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { MORPHING_SHEET_SELECTOR_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { useMorphingSheetDismiss } from '../../../@generic/context/morphing-sheet.context';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { useRevertConsolidation } from '../../hook/use-revert-consolidation.hook';
import { useGetConsolidationSourcesQuery } from '../../query/use-get-consolidation-sources.query';
import { getTransactionListRowPosition } from '../../utils/get-transaction-list-row-position.util';
import { ConsolidationSourceRow } from '../consolidation-source-row/consolidation-source-row';
import { TransactionPickerContext } from '../transaction-picker-context/transaction-picker-context';
import { TransactionPickerFailure } from '../transaction-picker-failure/transaction-picker-failure';

import { ConsolidationSourceModalSelector } from './consolidation-source-modal-content.selector';

interface Props {
    readonly transactionId: number;
}

export const ConsolidationSourceModalContent = ({ transactionId }: Props) => {
    const { t } = useLingui();
    const largeText = useIsAccessibilityTextSize();
    const dismiss = useMorphingSheetDismiss();
    const { sources, consolidationType, hasError, isLoading, retry } = useGetConsolidationSourcesQuery(transactionId);
    const isRefund = consolidationType === TransactionConsolidationTypeEnum.REFUND;
    const revertConsolidation = useRevertConsolidation(transactionId, dismiss, isRefund);
    const sourceTitle = isRefund ? t`Refunds` : t`Sources`;
    const contextLabel = isRefund ? t`Original expense` : t`Original transaction`;
    const separationLabel = isRefund ? t`Undo Refund` : t`Separate all`;
    const showEmptyState = isEmptyArray(sources) && !hasError;
    const isRevertDisabled = isLoading || hasError || isEmptyArray(sources) || !isDefined(consolidationType);
    const isRevertReady = isLoading || !isRevertDisabled;

    const separationAction = (
        <EntityFormSubmitButton
            label={separationLabel}
            isReady={isRevertReady}
            isDisabled={isRevertDisabled}
            onPress={revertConsolidation}
            testID={ConsolidationSourceModalSelector.RevertButton}
        />
    );

    return (
        <ScrollableSheetCard
            testID={ConsolidationSourceModalSelector.Picker}
            header={<SheetTitleRow title={sourceTitle} closeTestID={ConsolidationSourceModalSelector.CloseButton} />}
            ratio={MORPHING_SHEET_SELECTOR_HEIGHT_RATIO}
            contentClassName="px-3xl"
            {...(!largeText && { footer: separationAction })}
        >
            <TransactionPickerContext transactionId={transactionId} label={contextLabel} />
            <LoadingContent isLoading={isLoading}>
                {hasError ? <TransactionPickerFailure onRetry={retry} /> : null}
                {showEmptyState ? (
                    <EmptyState
                        circleIcon={UserIconNameEnum.GitMerge}
                        title={t`No source transactions`}
                        description={t`There are no linked transactions to show.`}
                    />
                ) : null}
                {sources.map((source, index) => (
                    <ConsolidationSourceRow
                        key={source.entryId}
                        source={source}
                        position={getTransactionListRowPosition(index, sources.length)}
                        consolidationType={consolidationType}
                        testID={ConsolidationSourceModalSelector.Row(index)}
                    />
                ))}
            </LoadingContent>
            {isRevertDisabled ? null : (
                <Text
                    dynamicTypeRamp="footnote"
                    className="pt-md text-center text-[13px] text-secondary-foreground"
                    maxFontSizeMultiplier={1.3}
                >
                    {isRefund ? (
                        <Trans>The refund and the purchase become separate entries again.</Trans>
                    ) : (
                        <Trans>Each source becomes a separate transaction.</Trans>
                    )}
                </Text>
            )}
            {largeText ? <View className="pt-xl">{separationAction}</View> : null}
        </ScrollableSheetCard>
    );
};
