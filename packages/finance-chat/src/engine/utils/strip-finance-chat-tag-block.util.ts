export const stripFinanceChatTagBlock = (text: string, openTag: string, closeTag: string): string => {
    const lower = text.toLowerCase();
    const parts: string[] = [];
    let cursor = 0;

    while (cursor < text.length) {
        const openIndex = lower.indexOf(openTag, cursor);

        if (openIndex === -1) {
            parts.push(text.slice(cursor));
            break;
        }

        if (openIndex > cursor) {
            parts.push(text.slice(cursor, openIndex));
        }

        const closeIndex = lower.indexOf(closeTag, openIndex + openTag.length);

        if (closeIndex === -1) {
            break;
        }

        cursor = closeIndex + closeTag.length;
    }

    return parts.join('');
};
