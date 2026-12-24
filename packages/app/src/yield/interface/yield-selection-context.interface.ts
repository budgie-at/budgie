export interface YieldSelectionContextInterface {
    readonly selectedIndex: number | null;
    readonly isPeriodCaption: boolean;
    readonly selectIndex: (index: number | null) => void;
    readonly cancelScrub: () => void;
}
