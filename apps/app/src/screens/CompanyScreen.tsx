// Firmaoplysninger — who the customer sees as the sender of a quote. Each company is shown
// the way it is printed at the top of the PDF, so a missing CVR number or address is
// something you can see, and owners and admins edit it in place. AR-05: ui/i18n/db only.
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Screen, VStack, HStack, Text, Card, Button, TextField, EmptyState, Spinner, useTheme } from '@bygsmart/ui';
import { useTranslation } from '@bygsmart/i18n';
import { useData, useLiveList, useWrite } from '../db/react';
import type { Row } from '../db';
import { companyGap, companyInput, myCompanies, parseCompany, type CompanyFields, type CompanyInput } from './company';

/** With `companyId` only that company is shown: the sender of the quote the user came from. */
export function CompanyScreen({ companyId, onBack }: { companyId?: string; onBack?: () => void }): React.JSX.Element {
  const { t } = useTranslation();
  const theme = useTheme();
  const { hydration, userId } = useData();
  const mine = myCompanies(useLiveList('organizations'), useLiveList('organization_members'), userId);
  const companies = companyId ? mine.filter((c) => c.company.id === companyId) : mine;

  return (
    <Screen edges={['top']} padding="none">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
      >
        {onBack ? (
          <Button title={`← ${t('common.back')}`} variant="ghost" size="sm" onPress={onBack} style={{ alignSelf: 'flex-start' }} />
        ) : null}
        <VStack gap="xs">
          <Text variant="title">{t('company.title')}</Text>
          <Text variant="body" color="textSecondary">
            {t('company.intro')}
          </Text>
        </VStack>
        {companies.map(({ company, canEdit }) => (
          <CompanyCard key={company.id} company={company} canEdit={canEdit} />
        ))}
        {companies.length > 0 ? null : hydration.ready ? (
          <EmptyState title={t('company.emptyTitle')} description={t('company.emptyBody')} icon="🏢" />
        ) : (
          <Spinner />
        )}
      </ScrollView>
    </Screen>
  );
}

function CompanyCard({ company, canEdit }: { company: Row; canEdit: boolean }): React.JSX.Element {
  const { t } = useTranslation();
  const write = useWrite();
  const [editing, setEditing] = useState(false);
  const complete = companyGap(company) === 'none';

  if (editing && canEdit) {
    return (
      <Card>
        <CompanyForm
          company={company}
          onCancel={() => setEditing(false)}
          onSave={(fields) => {
            setEditing(false);
            void write.upsert('organizations', { ...company, ...fields });
          }}
        />
      </Card>
    );
  }

  return (
    <Card>
      <VStack gap="md">
        <Letterhead company={company} />
        {canEdit ? (
          <Button
            title={complete ? t('company.edit') : t('company.complete')}
            variant={complete ? 'outline' : 'primary'}
            onPress={() => setEditing(true)}
          />
        ) : (
          <Text variant="label" color="textSecondary">
            {t('company.readOnly')}
          </Text>
        )}
      </VStack>
    </Card>
  );
}

/** The top of the quote PDF: name, address, CVR and who to contact, above the blue rule. */
function Letterhead({ company }: { company: Row }): React.JSX.Element {
  const { t } = useTranslation();
  const theme = useTheme();
  const { contact_name, contact_phone, contact_email } = companyInput(company);
  return (
    <VStack gap="md">
      <HStack justify="space-between" align="flex-start" gap="md">
        <VStack gap="xs" flex={1}>
          <Text variant="heading">{String(company.name)}</Text>
          <Text variant="label" color={company.address ? 'textSecondary' : 'warningStrong'}>
            {company.address ? String(company.address) : t('company.noAddress')}
          </Text>
          <Text variant="label" color={company.cvr ? 'textSecondary' : 'warningStrong'}>
            {company.cvr ? `CVR ${String(company.cvr)}` : t('company.noCvr')}
          </Text>
          {[contact_name, contact_phone, contact_email].filter(Boolean).map((line) => (
            <Text key={line} variant="label" color="textSecondary">
              {line}
            </Text>
          ))}
        </VStack>
        <Text variant="heading" accessibilityRole="text" color="textTertiary">
          {t('company.sampleTitle')}
        </Text>
      </HStack>
      <View style={{ height: 2, backgroundColor: theme.colors.primary }} />
    </VStack>
  );
}

function CompanyForm({
  company,
  onSave,
  onCancel,
}: {
  company: Row;
  onSave: (fields: CompanyFields) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const [input, setInput] = useState(() => companyInput(company));
  const field = (key: keyof CompanyInput): { value: string; onChangeText: (v: string) => void } => ({
    value: input[key],
    onChangeText: (v) => setInput((prev) => ({ ...prev, [key]: v })),
  });
  const [tried, setTried] = useState(false);
  const parsed = parseCompany(input);
  const bad = tried && !('fields' in parsed) ? parsed : null;

  const save = (): void => {
    setTried(true);
    if ('fields' in parsed) onSave(parsed.fields);
  };

  return (
    <VStack gap="md">
      <TextField
        label={t('company.name')}
        {...field('name')}
        maxLength={120}
        error={bad?.badName ? t('company.needName') : undefined}
      />
      <TextField
        label={t('company.cvr')}
        {...field('cvr')}
        keyboardType="number-pad"
        maxLength={20}
        placeholder="12345678"
        error={bad?.badCvr ? t('company.needCvr') : undefined}
      />
      <TextField
        label={t('company.address')}
        {...field('address')}
        maxLength={200}
        placeholder={t('company.addressPlaceholder')}
      />
      <VStack gap="xs">
        <Text variant="heading">{t('company.contact.title')}</Text>
        <Text variant="label" color="textSecondary">
          {t('company.contact.intro')}
        </Text>
      </VStack>
      <TextField label={t('company.contact.name')} {...field('contact_name')} maxLength={120} autoComplete="name" />
      <TextField
        label={t('company.contact.phone')}
        {...field('contact_phone')}
        maxLength={40}
        keyboardType="phone-pad"
        autoComplete="tel"
      />
      <TextField
        label={t('company.contact.email')}
        {...field('contact_email')}
        maxLength={200}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        error={bad?.badEmail ? t('company.contact.needEmail') : undefined}
      />
      <HStack gap="sm">
        <Button title={t('company.save')} onPress={save} style={{ flex: 1 }} />
        <Button title={t('common.cancel')} variant="ghost" onPress={onCancel} />
      </HStack>
    </VStack>
  );
}
