import { useLingui } from '@lingui/react/macro';
import { useDeferredValue, useState } from 'react';
import { View } from 'react-native';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { MORPHING_SHEET_SELECTOR_HEIGHT_RATIO } from '../../constant/morphing-sheet-height-ratio.constant';
import { Contact, useContacts } from '../../hook/use-contacts.hook';
import { useMorphingSheetCommit } from '../../hook/use-morphing-sheet-commit.hook';
import { useMorphingSheetListHeight } from '../../hook/use-morphing-sheet-list-height.hook';
import { ContactSelectorCard } from '../contact-selector-card/contact-selector-card';
import { ContactSelectorEmpty } from '../contact-selector-empty/contact-selector-empty';
import { ContactSelectorHeader } from '../contact-selector-header/contact-selector-header';
import { ContactSelectorSelector } from '../contact-selector/contact-selector.selector';
import { EntityFormSubmitButton } from '../entity-form-submit-button/entity-form-submit-button';
import { SearchableSelectorList } from '../searchable-selector-list/searchable-selector-list';
import { SheetTitleRow } from '../sheet-title-row/sheet-title-row';

const keyExtractor = (item: Contact) => item.id;

const filterContacts = (contacts: Contact[], search: string): Contact[] =>
    contacts.filter(({ name, emails, phoneNumbers }) => {
        const lowerSearch = search.toLowerCase();
        const someNumber = phoneNumbers?.some(({ number }) => number?.toLowerCase().includes(lowerSearch));
        const someEmail = emails?.some(({ email }) => email?.toLowerCase().includes(lowerSearch));

        return someNumber === true || someEmail === true || (isDefined(name) && name.toLowerCase().includes(lowerSearch));
    });

interface Props {
    readonly selectedContactId?: string | null;
    readonly onCommit: (contact: Contact) => void;
}

export const ContactSelectorModalContent = ({ selectedContactId, onCommit }: Props) => {
    const { t } = useLingui();
    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search);
    const listStyle = useMorphingSheetListHeight(MORPHING_SHEET_SELECTOR_HEIGHT_RATIO);
    const commit = useMorphingSheetCommit(onCommit);
    const { contacts, isLoading, isInitial, isFailure, isDenied, isLimited, retry } = useContacts();

    const sections = [{ title: null, data: filterContacts(contacts, deferredSearch) }];
    const hasContacts = isNotEmptyArray(contacts);
    const isSearching = hasContacts && isNotEmptyString(deferredSearch);
    const hasLimitedContacts = isLimited && hasContacts;
    const renderItem = (item: Contact) => {
        const handleSelect = () => void commit(item);

        return (
            <ContactSelectorCard
                image={item.image?.uri ?? null}
                isSelected={item.id === selectedContactId}
                emails={item.emails?.map(entry => entry.email).filter(isNotEmptyString) ?? []}
                phoneNumbers={item.phoneNumbers?.map(entry => entry.number).filter(isNotEmptyString) ?? []}
                onSelect={handleSelect}
                title={item.name}
            />
        );
    };

    const header = isFailure ? (
        <SheetTitleRow title={t`Contacts`} />
    ) : (
        <ContactSelectorHeader search={search} onSearchChange={setSearch} isLimited={hasLimitedContacts} canSearch={hasContacts} />
    );
    const retryButton = (
        <EntityFormSubmitButton label={t`Try again`} isReady isLoading={isLoading} onPress={retry} testID={ContactSelectorSelector.Retry} />
    );

    return (
        <View style={listStyle}>
            <SearchableSelectorList
                query={deferredSearch.trim()}
                extraData={selectedContactId}
                header={header}
                {...(isFailure && { footer: retryButton })}
                sections={sections}
                keyExtractor={keyExtractor}
                renderItem={renderItem}
                emptyState={
                    <ContactSelectorEmpty
                        isLoading={isLoading}
                        isInitial={isInitial}
                        isFailure={isFailure}
                        isDenied={isDenied}
                        isLimited={isLimited}
                        isSearching={isSearching}
                    />
                }
            />
        </View>
    );
};
