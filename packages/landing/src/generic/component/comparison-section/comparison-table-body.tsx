import { Trans } from '@lingui/react/macro';

import { ComparisonRow } from './comparison-row';

export const ComparisonTableBody = () => (
    <tbody>
        <ComparisonRow budgie feature={<Trans>Works completely offline</Trans>} others={false} />
        <ComparisonRow budgie feature={<Trans>Stored on your device (optional iCloud sync on iOS)</Trans>} others={false} />
        <ComparisonRow budgie feature={<Trans>Biometric lock + on-device encryption with your PIN</Trans>} others={false} />
        <ComparisonRow budgie feature={<Trans>Source-available code</Trans>} others={false} />
        <ComparisonRow budgie feature={<Trans>No account required</Trans>} others={false} />
        <ComparisonRow budgie feature={<Trans>Free with no subscription</Trans>} others={false} />
        <ComparisonRow budgie feature={<Trans>No data mining</Trans>} others={false} />
        <ComparisonRow budgie feature={<Trans>Bank sync available</Trans>} others />
        <ComparisonRow budgie feature={<Trans>Crypto tracking</Trans>} others={false} />
        <ComparisonRow budgie feature={<Trans>Multi-currency support</Trans>} others />
    </tbody>
);
