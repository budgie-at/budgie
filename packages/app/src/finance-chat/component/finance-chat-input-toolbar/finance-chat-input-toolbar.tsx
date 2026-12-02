import { InputToolbar } from 'react-native-gifted-chat';
import { useResolveClassNames } from 'uniwind';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { InputToolbarProps } from 'react-native-gifted-chat';

const CONTAINER_CLASSNAME = 'border-t-0 bg-surface';
const PRIMARY_CLASSNAME = 'items-end gap-x-[8px] px-5xl py-[8px]';

export const FinanceChatInputToolbar = (props: InputToolbarProps<FinanceGiftedMessageInterface>) => {
    const containerStyle = useResolveClassNames(CONTAINER_CLASSNAME);
    const primaryStyle = useResolveClassNames(PRIMARY_CLASSNAME);

    return <InputToolbar {...props} containerStyle={containerStyle} primaryStyle={primaryStyle} />;
};
