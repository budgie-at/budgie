import { useEffect } from 'react';
import { AccessibilityInfo, ScrollView, Text } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../constant/max-chrome-font-size-multiplier.constant';
import { cn } from '../../utils/cn.util';
import { Button } from '../button/button';

import type { DestinationCommitCopyInterface } from '../../interface/destination-commit-copy.interface';

interface Props {
    readonly commitCopy: DestinationCommitCopyInterface | null;
    readonly commitLabel: string;
    readonly pickLabel: string;
    readonly onCommit: () => void;
    readonly testID: string;
}

export const DestinationSheetFooter = ({ commitCopy, commitLabel, pickLabel, onCommit, testID }: Props) => {
    const summary = commitCopy?.summary ?? null;
    const label = isDefined(commitCopy) ? commitLabel : pickLabel;
    const accessibilityLabel = commitCopy?.accessibilityLabel ?? pickLabel;
    const backgroundClassName = isDefined(commitCopy) ? 'bg-destructive-action' : 'bg-cta-disabled-background';
    const labelClassName = isDefined(commitCopy) ? 'text-white' : 'text-secondary-foreground';

    useEffect(() => {
        if (isNotEmptyString(summary)) {
            AccessibilityInfo.announceForAccessibility(summary);
        }
    }, [summary]);

    return (
        <>
            {isNotEmptyString(summary) ? (
                <ScrollView className="max-h-[120px] grow-0">
                    <Text
                        className="text-secondary-foreground px-3xl pb-xs text-[15px] leading-[20px]"
                        maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}
                    >
                        {summary}
                    </Text>
                </ScrollView>
            ) : null}
            <Button
                size="lg"
                variant="destructive"
                content={
                    <Text
                        className={cn('text-center text-[17px] font-semibold', labelClassName)}
                        maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}
                    >
                        {label}
                    </Text>
                }
                accessibilityLabel={accessibilityLabel}
                className={cn('rounded-full border-transparent opacity-100', backgroundClassName)}
                disabled={!isDefined(commitCopy)}
                onPress={onCommit}
                testID={testID}
            />
        </>
    );
};
