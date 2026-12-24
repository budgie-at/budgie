import { UserIconNameEnum } from '@budgie/contracts';
import { EnableBankingSyncService } from '@budgie/sync';
import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { Text } from 'react-native';
import Toast from 'react-native-toast-message';

import { isDefined } from '@rnw-community/shared';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { useSingleFlight } from '../../../@generic/hook/use-single-flight.hook';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { useExplainEnableBankingError } from '../../hook/use-explain-enable-banking-error.hook';
import { EnableBankingConnectionService } from '../../service/enable-banking-connection.service';
import { EnableBankingConnectionCardSelector } from '../enable-banking-connection-card/enable-banking-connection-card.selector';

interface Props {
    readonly applicationId: string;
}

const chooseAndSaveEnableBankingKey = (applicationId: string) =>
    Effect.gen(function* () {
        const connection = yield* EnableBankingConnectionService;
        const picked = yield* connection.pickKeyFile();

        if (!isDefined(picked)) {
            return;
        }

        yield* connection.saveKey(applicationId, picked.pem);
        yield* Effect.flatMap(EnableBankingSyncService, service => service.requestSync());
        Toast.show({ type: 'success', text1: i18n._(msg`Key updated`), text2: i18n._(msg`Syncing resumes automatically.`) });
    });

export const EnableBankingChooseKeyRow = ({ applicationId }: Props) => {
    const { t } = useLingui();
    const explainError = useExplainEnableBankingError();
    const { run } = useSingleFlight();

    const handlePress = () =>
        run(chooseAndSaveEnableBankingKey(applicationId).pipe(Effect.mapError(explainError), toastOnFailure(t`Could not update the key`)));

    return (
        <GroupedListRow
            left={<GroupedListIcon icon={UserIconNameEnum.KeyRound} />}
            title={<Text className="text-primary text-[17px] font-semibold">{t`Choose key file again`}</Text>}
            subtitle={t`The key is missing or was rejected.`}
            onPress={handlePress}
            testID={EnableBankingConnectionCardSelector.ChooseKey}
        />
    );
};
