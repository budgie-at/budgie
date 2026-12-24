import type { ICloudErrorCode } from '../../transport/enum/icloud-error-code.enum';
import type { CloudSyncStageEnum } from '../enum/cloud-sync-stage.enum';

export interface CloudSyncDiagnosticInterface {
    readonly stage: CloudSyncStageEnum;
    readonly code: ICloudErrorCode;
}
