import { MessageDescriptor } from '@lingui/core';

export interface BankCredentialsStepConfigInterface {
    readonly url: string;
    readonly modalTitle: MessageDescriptor;
    readonly warningTitle?: MessageDescriptor;
    readonly stepsTitle: MessageDescriptor;
    readonly openStep: MessageDescriptor;
    readonly openStepDetail: MessageDescriptor;
    readonly steps: readonly MessageDescriptor[];
}
