const findBalancedJsonEnd = (source: string, start: number): number => {
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let index = start; index < source.length; index += 1) {
        const character = source[index];

        if (escaped) {
            escaped = false;
        } else if (inString) {
            escaped = character === '\\';
            inString = character !== '"';
        } else if (character === '"') {
            inString = true;
        } else if (character === '{') {
            depth += 1;
        } else if (character === '}') {
            depth -= 1;

            if (depth === 0) {
                return index;
            }
        }
    }

    return -1;
};

export const scanBalancedJsonObjects = (source: string): readonly string[] => {
    const candidates: string[] = [];
    let cursor = 0;

    while (cursor < source.length) {
        const start = source.indexOf('{', cursor);

        if (start === -1) {
            break;
        }

        const end = findBalancedJsonEnd(source, start);

        if (end === -1) {
            cursor = start + 1;
        } else {
            candidates.push(source.slice(start, end + 1));
            cursor = end + 1;
        }
    }

    return candidates;
};
