import { UserIconNameEnum } from '@budgie/contracts';
import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAudioBars } from '../finance-chat-audio-bars/finance-chat-audio-bars';

interface Props {
    readonly isTranscribing: boolean;
    readonly audioLevel: number;
    readonly liveText: string;
}

export const FinanceChatListeningField = ({ isTranscribing, audioLevel, liveText }: Props) => {
    const hasLiveText = !isTranscribing && isNotEmptyString(liveText);
    const ellipsizeMode = hasLiveText ? 'head' : 'tail';
    const idleContent = hasLiveText ? liveText : <Trans>Listening…</Trans>;

    return (
        <View
            className="h-[40px] flex-1 flex-row items-center gap-x-[8px] overflow-hidden rounded-[20px] bg-surface-disc px-[14px]"
            accessibilityLiveRegion="polite"
            testID={FinanceChatSelector.Composer.Listening}
        >
            {isTranscribing ? (
                <Icon icon={UserIconNameEnum.AudioLines} className="text-secondary-foreground" size={16} />
            ) : (
                <FinanceChatAudioBars audioLevel={audioLevel} />
            )}
            <Text
                className="text-primary flex-1 text-[15px]"
                numberOfLines={1}
                ellipsizeMode={ellipsizeMode}
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            >
                {isTranscribing ? <Trans>Transcribing…</Trans> : idleContent}
            </Text>
        </View>
    );
};
