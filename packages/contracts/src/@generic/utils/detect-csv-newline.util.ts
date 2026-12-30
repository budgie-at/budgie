const SAMPLE_LENGTH = 1024 * 1024;

export const detectCsvNewline = (csvText: string): '\n' | '\r' | '\r\n' => {
    const sampleStart = csvText.startsWith('\uFEFF') ? 1 : 0;
    const unquotedText = csvText.slice(sampleStart, sampleStart + SAMPLE_LENGTH).replaceAll(/"[^"]*"/gu, '');

    if (/[\r\n]/u.exec(unquotedText)?.[0] !== '\r') {
        return '\n';
    }

    return unquotedText.split('\r\n').length - 1 >= unquotedText.split('\r').length / 2 ? '\r\n' : '\r';
};
