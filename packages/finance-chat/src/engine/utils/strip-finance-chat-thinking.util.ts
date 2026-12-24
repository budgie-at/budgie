import { stripFinanceChatTagBlock } from './strip-finance-chat-tag-block.util';

const OPEN_THINK_TAG = '<think>';
const CLOSE_THINK_TAG = '</think>';

export const stripFinanceChatThinking = (text: string): string => stripFinanceChatTagBlock(text, OPEN_THINK_TAG, CLOSE_THINK_TAG);
