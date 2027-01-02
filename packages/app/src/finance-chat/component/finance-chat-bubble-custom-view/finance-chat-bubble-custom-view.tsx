import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { hasFinanceChatVisual } from '../../utils/has-finance-chat-visual.util';
import { FinanceChatSourcesLine } from '../finance-chat-sources-line/finance-chat-sources-line';
import { FinanceChatVisual } from '../finance-chat-visual/finance-chat-visual';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';

interface Props {
    readonly message: FinanceGiftedMessageInterface;
}

export const FinanceChatBubbleCustomView = ({ message }: Props) => {
    const isProtected = useIsAmountProtected();

    if (isProtected || !isNotEmptyArray(message.sources)) {
        return null;
    }

    const source = message.sources.findLast(hasFinanceChatVisual);

    return (
        <>
            {isDefined(source) ? <FinanceChatVisual source={source} /> : null}
            <FinanceChatSourcesLine heading={message.text} sources={message.sources} />
        </>
    );
};
