import type { RulePrefillDataInterface } from '../../rule/interface/rule-prefill-data.interface';
import type { CategorizeInboxLabelInterface } from './categorize-inbox-label.interface';
import type { CategorizeInboxAssignmentInterface, CategorizeInboxLabelKindEnum } from '@budgie/categorization';
import type { TransactionFilterInterface } from '@budgie/contracts';
import type { UnknownInputParams } from 'expo-router';

export interface CategorizeInboxStrategyInterface {
    readonly labelKind: CategorizeInboxLabelKindEnum;
    readonly labelsById: ReadonlyMap<number, CategorizeInboxLabelInterface>;
    readonly pageTitle: string;
    readonly emptyDescription: string;
    readonly moreLabels: string;
    readonly chooseLabel: string;
    readonly writeFailed: string;
    readonly doneThisSession: (count: number) => string;
    readonly pickLabels: (
        description: string,
        suggestedLabelIds: number[],
        onPicked: (labelIds: number[] | null, wasOnTop: boolean) => void
    ) => void;
    readonly pickFollowUpTagIds:
        | ((
              assignment: Pick<CategorizeInboxAssignmentInterface, 'displayTitle' | 'rows'>,
              onPicked: (tagIds: number[] | null) => void
          ) => void)
        | null;
    readonly buildRuleActions: (labelIds: number[]) => Pick<RulePrefillDataInterface, 'categoryId' | 'tagIds'>;
    readonly buildListRouteParams: (filters: TransactionFilterInterface) => UnknownInputParams;
}
