import { expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const valid = [
    '<List renderItem={({ item }) => <Row item={item} />} />',
    '<List renderSectionFooter={function ({ section }) { return <Footer section={section} />; }} />',
    '<List renderItem={renderItem} renderSectionFooter={callbacks.renderFooter} />',
    '<List renderItem={Foo.callbacks.renderItem} />',
    '<List ListHeaderComponent={Header} ListFooterComponent={Foo.Footer} ItemSeparatorComponent={Separator} />',
    '<List renderItem />',
    '<List renderItem="Row" />',
    '<List renderItem={null} />',
    '<List renderItem={<Row />} />',
    '<List renderItem={createRenderer()} />',
    '<List renderer:footer={Footer} />',
    '<List onPress={Button} />',
    '<List renderItem={callbacks[callbackName]} />'
];

const invalid = [
    '<List renderItem={Row} />',
    '<List renderSectionHeader={Header} />',
    '<List renderSectionFooter={HomeSectionFooter} />',
    '<List renderScrollComponent={ScrollView} />',
    '<List renderCustomContent={Content} />',
    '<List renderItem={Foo.Bar} />',
    '<List renderSectionFooter={Foo.Bar.Footer} />',
    '<List renderItem={components.Row} />'
];

const lintCases = cases => {
    const directory = mkdtempSync(join(tmpdir(), 'lint-rule-'));
    const config = {
        plugins: [],
        categories: { correctness: 'off' },
        jsPlugins: [fileURLToPath(new URL('../index.mjs', import.meta.url))],
        rules: { 'budgie/no-component-render-callback': 'error' }
    };

    try {
        writeFileSync(join(directory, 'config.json'), JSON.stringify(config));
        cases.forEach((code, index) => writeFileSync(join(directory, `${index}.jsx`), code));

        const { stdout } = Bun.spawnSync(
            [process.execPath, 'lint', '--no-script', '--no-ignore', '--config', 'config.json', '--format', 'json', '.'],
            {
                cwd: directory
            }
        );
        const report = JSON.parse(stdout.toString());

        expect(report.number_of_files).toBe(cases.length);

        return cases.map((_, index) =>
            report.diagnostics.filter(({ filename }) => basename(filename) === `${index}.jsx`).map(({ code }) => code)
        );
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
};

it('accepts callbacks and other props', () => {
    expect(lintCases(valid)).toEqual(valid.map(() => []));
});

it('rejects a component passed as a render callback', () => {
    expect(lintCases(invalid)).toEqual(invalid.map(() => ['budgie(no-component-render-callback)']));
});
