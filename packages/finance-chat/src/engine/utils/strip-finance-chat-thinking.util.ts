const CLOSED_THINK_PATTERN = /<think>[\s\S]*?<\/think>/giu;
const UNCLOSED_THINK_PATTERN = /<think>[\s\S]*$/iu;

export const stripFinanceChatThinking = (text: string): string =>
    text.replaceAll(CLOSED_THINK_PATTERN, '').replace(UNCLOSED_THINK_PATTERN, '');
