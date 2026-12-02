import { View } from 'react-native';
import { SystemMessage } from 'react-native-gifted-chat';
import { useResolveClassNames } from 'uniwind';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { SystemMessageProps } from 'react-native-gifted-chat';

interface Props {
    readonly systemMessageProps: SystemMessageProps<FinanceGiftedMessageInterface>;
}

const CONTAINER_CLASSNAME = 'max-w-full rounded-none border-0 bg-transparent px-0 py-0';
const TEXT_CLASSNAME = 'text-secondary-foreground text-[13px] font-normal';
const MESSAGE_TEXT_PROPS = { email: false, phone: false, url: false } as const;

export const FinanceChatSystemMessage = ({ systemMessageProps }: Props) => {
    const containerStyle = useResolveClassNames(CONTAINER_CLASSNAME);
    const textStyle = useResolveClassNames(TEXT_CLASSNAME);

    return (
        <View testID={systemMessageProps.currentMessage.testID}>
            <SystemMessage
                {...systemMessageProps}
                containerStyle={containerStyle}
                textStyle={textStyle}
                messageTextProps={MESSAGE_TEXT_PROPS}
            />
        </View>
    );
};
