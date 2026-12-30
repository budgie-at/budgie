interface StoredInterface<T> {
    readonly record: T;
    readonly tag: string;
    readonly version: number;
}

export class OwnCloudZone<T> {
    readonly people = new Set<string>();
    readonly records = new Map<string, StoredInterface<T>>();
    readonly deleted = new Map<string, number>();
    readonly history: T[] = [];
    version = 0;
    isFull = false;

    constructor(
        readonly host: string,
        readonly nameOf: (record: T) => string
    ) {}

    save(record: T, tag: string | null): StoredInterface<T> | 'conflict' | 'full' {
        const name = this.nameOf(record);

        if (this.isFull) {
            return 'full';
        }

        if ((this.records.get(name)?.tag ?? null) !== tag) {
            return 'conflict';
        }

        this.version += 1;

        const stored = { record: structuredClone(record), tag: `tag-${this.version}`, version: this.version };

        this.records.set(name, stored);
        this.history.push(stored.record);
        this.deleted.delete(name);

        return stored;
    }

    remove(name: string): void {
        if (this.records.delete(name)) {
            this.version += 1;
            this.deleted.set(name, this.version);
        }
    }

    changesSince(version: number) {
        return {
            records: [...this.records.values()]
                .filter(stored => stored.version > version)
                .toSorted((left, right) => left.version - right.version)
                .map(({ record, tag }) => ({ ...record, tag })),
            deletedNames: [...this.deleted].filter(([, at]) => at > version).map(([name]) => name)
        };
    }
}
