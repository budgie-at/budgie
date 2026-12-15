import { UserIconNameEnum } from '@budgie/contracts';

export interface CreateActionInterface {
    icon: UserIconNameEnum;
    label: string;
    onPress: () => void;
    testID?: string;
}
