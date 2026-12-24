export interface CsvOverviewInterface {
    readonly headers: string[];
    readonly rowCount: number;
    readonly samples: Record<string, readonly string[]>;
}
