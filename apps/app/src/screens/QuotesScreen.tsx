// Tilbud — the quote list. A row answers what a craftsman scans for: what is it and for
// whom, where is it (draft, sent, about to expire), and what is it worth. Adapts the 2.1
// QuotationList. "Nyt tilbud" creates a draft and opens it. AR-05: ui/i18n/db only.
import { useMemo, useState } from 'react';
import { ScrollView } from 'react-native';
import {
  Screen,
  VStack,
  HStack,
  Text,
  Card,
  Badge,
  Button,
  TextField,
  RadioGroup,
  Alert,
  IconBubble,
  EmptyState,
  Skeleton,
  useTheme,
  type BadgeTone,
  type BubbleTone,
  type IconName,
} from '@bygsmart/ui';
import { useTranslation } from '@bygsmart/i18n';
import { useData, useLiveList, useWrite, newMutationId } from '../db/react';
import {
  canEditQuotes,
  formatKr,
  linesByQuote,
  nextQuoteNumber,
  quoteStatus,
  quoteStatusLine,
  quoteTotals,
  sortQuotes,
  vatRateOf,
  type QuoteStatus,
} from './quotes';

const QUOTE_BADGE: Record<QuoteStatus, BadgeTone> = {
  DRAFT: 'neutral',
  SENT: 'primary',
  ACCEPTED: 'success',
  REJECTED: 'danger',
};
// The mark differs in shape as well as colour, so the phase is never colour alone.
const MARK: Record<QuoteStatus, { icon: IconName; tone: BubbleTone }> = {
  DRAFT: { icon: 'document', tone: 'brand' },
  SENT: { icon: 'document', tone: 'info' },
  ACCEPTED: { icon: 'check', tone: 'success' },
  REJECTED: { icon: 'close', tone: 'neutral' },
};

export function QuotesScreen({ onOpenQuote }: { onOpenQuote?: (id: string) => void } = {}): React.JSX.Element {
  const { t } = useTranslation();
  const theme = useTheme();
  const { hydration, userId } = useData();
  const quotes = useLiveList('quotations');
  const lines = useLiveList('quotation_line_items');
  const projects = useLiveList('projects');
  const resources = useLiveList('project_resources');
  const write = useWrite();

  const [creating, setCreating] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [client, setClient] = useState('');
  const [error, setError] = useState<string | null>(null);

  const projectName = useMemo(() => new Map(projects.map((p) => [String(p.id), String(p.name)])), [projects]);
  const grouped = useMemo(() => linesByQuote(lines), [lines]);
  const editable = projects.filter((p) => canEditQuotes(p, resources, userId));
  // With a single project there is nothing to choose.
  const chosenProject = projectId ?? (editable.length === 1 ? String(editable[0]!.id) : null);
  const now = new Date();

  const close = (): void => {
    setCreating(false);
    setProjectId(null);
    setTitle('');
    setClient('');
    setError(null);
  };

  const create = async (): Promise<void> => {
    if (!chosenProject) return setError(t('quotes.needProject'));
    if (!title.trim()) return setError(t('quotes.needTitle'));
    const id = newMutationId();
    await write.upsert('quotations', {
      id,
      updated_at: '', // empty → a create
      created_at: new Date().toISOString(),
      created_by: userId ?? '',
      project_id: chosenProject,
      number: nextQuoteNumber(quotes, new Date().getFullYear()),
      title: title.trim(),
      client_name: client.trim() || null,
      status: 'DRAFT',
      currency: 'DKK',
      vat_rate: 25,
      subtotal: 0,
      vat_total: 0,
      total: 0,
    });
    close();
    onOpenQuote?.(id);
  };

  return (
    <Screen edges={['top']} padding="none">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
      >
        <HStack justify="space-between" align="center" gap="sm">
          <Text variant="title">{t('quotes.title')}</Text>
          {editable.length > 0 && !creating ? (
            <Button title={t('quotes.new')} size="sm" onPress={() => setCreating(true)} />
          ) : null}
        </HStack>

        {creating ? (
          <Card>
            <VStack gap="md">
              <Text variant="heading">{t('quotes.new')}</Text>
              {editable.length > 1 ? (
                <RadioGroup
                  label={t('quotes.project')}
                  options={editable.map((p) => ({ value: String(p.id), label: String(p.name) }))}
                  value={chosenProject}
                  onChange={setProjectId}
                />
              ) : null}
              <TextField
                label={t('quotes.titleField')}
                value={title}
                onChangeText={setTitle}
                placeholder={t('quotes.titlePlaceholder')}
              />
              <TextField label={t('quotes.client')} value={client} onChangeText={setClient} />
              {error ? <Alert variant="danger" message={error} /> : null}
              <HStack gap="sm">
                <Button title={t('quotes.create')} onPress={() => void create()} style={{ flex: 1 }} />
                <Button title={t('common.cancel')} variant="ghost" onPress={close} />
              </HStack>
            </VStack>
          </Card>
        ) : null}

        {!hydration.ready ? (
          <VStack gap="md">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} width="100%" height={84} radius={theme.radii.lg} />
            ))}
          </VStack>
        ) : quotes.length === 0 && !creating ? (
          <EmptyState
            title={t('quotes.emptyTitle')}
            description={editable.length > 0 ? t('quotes.emptyBody') : t('quotes.emptyReadOnly')}
            icon="📄"
          />
        ) : (
          <VStack gap="sm">
            {sortQuotes(quotes).map((q) => {
              const id = String(q.id);
              const status = quoteStatus(q);
              const line = quoteStatusLine(q, now);
              const { total } = quoteTotals(grouped.get(id) ?? [], vatRateOf(q));
              const who = [q.client_name, projectName.get(String(q.project_id))].filter(Boolean).join(', ');
              return (
                <Card key={id} onPress={onOpenQuote ? () => onOpenQuote(id) : undefined}>
                  <HStack gap="md" align="center">
                    <IconBubble icon={MARK[status].icon} tone={MARK[status].tone} size={40} />
                    <VStack gap="none" flex={1} style={{ minWidth: 0 }}>
                      <Text variant="heading" numberOfLines={1}>
                        {String(q.title)}
                      </Text>
                      {who ? (
                        <Text variant="label" color="textSecondary" numberOfLines={1}>
                          {who}
                        </Text>
                      ) : null}
                      <Text variant="label" color={line.tone} numberOfLines={1}>
                        {line.text}
                      </Text>
                    </VStack>
                    <VStack gap="xs" align="flex-end">
                      <Text variant="label" style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                        {formatKr(total)}
                      </Text>
                      {/* Badge aligns itself to the start; the row keeps it under the amount. */}
                      <HStack>
                        <Badge label={t(`quotes.status.${status}`)} tone={QUOTE_BADGE[status]} />
                      </HStack>
                    </VStack>
                  </HStack>
                </Card>
              );
            })}
          </VStack>
        )}
      </ScrollView>
    </Screen>
  );
}
