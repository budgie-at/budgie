import { CategorizeInboxBuildContextInterface } from './categorize-inbox-build-context.interface';
import { CategorizeInboxClusterInterface } from './categorize-inbox-cluster.interface';

export interface CategorizeInboxPreviousBuildInterface {
    readonly clusters: CategorizeInboxClusterInterface[];
    readonly context: CategorizeInboxBuildContextInterface;
    readonly now: Date;
}
