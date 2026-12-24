// Tilbud, one quote — the total the customer pays on a hero in the colour of its status,
// the lines, how the total is made up, and the facts about it. A draft is edited in place;
// once sent it is locked (2.1's rule). Every line change also rewrites the stored totals,
// because the 3.0 database has no trigger for them. AR-05: ui/i18n/db only.
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import {
  Screen,
  VStack,
  HStack,
  Text,
  Card,
  Button,
  Divider,
  TextField,
  SegmentedControl,
  Alert,
  EmptyState,
  HeroCard,
  Spinner,
  useTheme,
  type HeroVariant,
} from '@bygsmart/ui';
import { useTranslation } from '@bygsmart/i18n';
import { useData, useLiveList, useLiveRow, useWrite, newMutationId } from '../db/react';
import type { Row } from '../db';
import { companyGap, myCompanies } from './company';
import { isCalendarDate, parseDanishNumber } from './selectors';
import {
  LINE_KINDS,
  canEditQuotes,
  formatKr,
  formatLongDate,
  formatQuantity,
  isQuoteEditable,
  lineTotal,
  linesByQuote,
  quoteStatus,
  quoteTotals,
  toInput,
  vatRateOf,
  type LineKind,
  type QuoteStatus,
  type QuoteTotals,
} from './quotes';
import { quotePdfInput, type QuotePdfInput } from './quotePdf/quotePdf';
import { shareQuotePdf, showQuotePdf } from './quotePdf/deliver';

const HERO: Record<QuoteStatus, HeroVariant> = { DRAFT: 'brand', SENT: 'brand', ACCEPTED: 'success', REJECTED: 'slate' };
const tabular = { fontVariant: ['tabular-nums' as const] };

type LineFields = { kind: LineKind; description: string; quantity: number; unit: string | null; unit_price: number; line_total: number };

export function QuoteDetailScreen({
  quoteId,
  onBack,
  onOpenCompany,
}: {
  quoteId: string;
  onBack?: () => void;
  onOpenCompany?: (companyId: string) => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const theme = useTheme();
  const { hydration, userId } = useData();
  const quote = useLiveRow('quotations', quoteId);
  const project = useLiveRow('projects', quote ? String(quote.project_id) : null);
  const company = useLiveRow('organizations', project?.org_id ? String(project.org_id) : null);
  const members = useLiveList('organization_members');
  const resources = useLiveList('project_resources');
  const allLines = useLiveList('quotation_line_items');
  const write = useWrite();

  /** Which line form is open: a line id, 'new', or none. */
  const [editing, setEditing] = useState<string | null>(null);
  const [editingInfo, setEditingInfo] = useState(false);
  const [confirm, setConfirm] = useState<'send' | 'delete' | null>(null);

  const back = onBack ? (
    <Button title={`← ${t('quotes.title')}`} variant="ghost" size="sm" onPress={onBack} style={{ alignSelf: 'flex-start' }} />
  ) : null;

  if (!quote) {
    return (
      <Screen edges={['top']}>
        {back}
        {hydration.ready ? <EmptyState title={t('quotes.notFound')} icon="📄" /> : <Spinner />}
      </Screen>
    );
  }

  const lines = linesByQuote(allLines).get(quoteId) ?? [];
  const vatRate = vatRateOf(quote);
  const totals = quoteTotals(lines, vatRate);
  const status = quoteStatus(quote);
  const mayWrite = canEditQuotes(project ?? undefined, resources, userId);
  const editable = mayWrite && isQuoteEditable(quote);
  // Sending locks the quote, so it waits until an open form is saved or cancelled.
  const canFinish = editable && editing === null && !editingInfo;
  // Only worth saying before the quote is sent, and to someone who can do something about it.
  const senderGap =
    editable && company && myCompanies([company], members, userId)[0]?.canEdit ? companyGap(company) : 'none';

  const saveQuote = (patch: Record<string, unknown>, nextLines: Row[] = lines): Promise<unknown> => {
    const next: Row = { ...quote, ...patch };
    return write.upsert('quotations', { ...next, ...quoteTotals(nextLines, vatRateOf(next)) });
  };

  const saveLine = async (fields: LineFields, existing?: Row): Promise<void> => {
    const row: Row = existing
      ? { ...existing, ...fields }
      : { id: newMutationId(), updated_at: '', created_at: new Date().toISOString(), quotation_id: quoteId, ...fields };
    setEditing(null);
    await write.upsert('quotation_line_items', row);
    await saveQuote({}, existing ? lines.map((l) => (l.id === row.id ? row : l)) : [...lines, row]);
  };

  const deleteLine = async (line: Row): Promise<void> => {
    setEditing(null);
    await write.remove('quotation_line_items', line.id);
    await saveQuote({}, lines.filter((l) => l.id !== line.id));
  };

  const deleteQuote = async (): Promise<void> => {
    await write.remove('quotations', quoteId); // the server removes its lines with it
    onBack?.();
  };

  return (
    <Screen edges={['top']} padding="none">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
      >
        {back}

        <VStack gap="xs">
          <Text variant="title">{String(quote.title)}</Text>
          <Text variant="label" color="textSecondary">
            {[quote.number, quote.client_name, project?.name].filter(Boolean).join(', ')}
          </Text>
        </VStack>

        <TotalHero status={status} totals={totals} />

        {/* The PDF prints what is saved, so it waits while a form is open. */}
        {project && lines.length > 0 && editing === null && !editingInfo ? (
          company ? (
            <VStack gap="sm">
              <PdfActions input={quotePdfInput(quote, lines, project, company)} />
              {senderGap !== 'none' && onOpenCompany ? (
                <HStack justify="space-between" align="center" gap="sm">
                  <Text variant="label" color="warningStrong" style={{ flex: 1 }}>
                    {t(`company.gap.${senderGap}`)}
                  </Text>
                  <Button title={t('company.complete')} variant="ghost" size="sm" onPress={() => onOpenCompany(company.id)} />
                </HStack>
              ) : null}
            </VStack>
          ) : (
            <Text variant="label" color="textSecondary">
              {t(project.org_id ? 'quotes.pdf.companyMissing' : 'quotes.pdf.noCompany')}
            </Text>
          )
        ) : null}

        {status !== 'DRAFT' ? <Alert variant="info" message={t(`quotes.locked.${status}`)} /> : null}

        <Card>
          <VStack gap="sm">
            <Text variant="heading">{t('quotes.lines')}</Text>
            {lines.length === 0 && editing !== 'new' ? (
              <Text variant="body" color="textSecondary">
                {editable ? t('quotes.noLines') : t('quotes.noLinesReadOnly')}
              </Text>
            ) : null}
            {lines.map((line, i) => (
              <VStack key={line.id} gap="none">
                {i > 0 ? <Divider /> : null}
                {editing === line.id ? (
                  <LineForm
                    line={line}
                    onSave={(f) => void saveLine(f, line)}
                    onCancel={() => setEditing(null)}
                    onDelete={() => void deleteLine(line)}
                  />
                ) : (
                  <LineRow line={line} onPress={editable ? () => setEditing(line.id) : undefined} />
                )}
              </VStack>
            ))}
            {editing === 'new' ? (
              <VStack gap="none">
                {lines.length > 0 ? <Divider /> : null}
                <LineForm onSave={(f) => void saveLine(f)} onCancel={() => setEditing(null)} />
              </VStack>
            ) : editable ? (
              <Button title={t('quotes.addLine')} variant="outline" onPress={() => setEditing('new')} />
            ) : null}

            {lines.length > 0 ? (
              <VStack gap="xs" style={{ marginTop: theme.spacing.sm }}>
                <Divider />
                <TotalRow label={t('quotes.subtotal')} value={totals.subtotal} />
                <TotalRow label={t('quotes.vat', { rate: formatQuantity(vatRate) })} value={totals.vat_total} />
                <TotalRow label={t('quotes.total')} value={totals.total} strong />
              </VStack>
            ) : null}
          </VStack>
        </Card>

        <Card>
          {editingInfo && editable ? (
            <InfoForm
              quote={quote}
              onCancel={() => setEditingInfo(false)}
              onSave={(patch) => {
                setEditingInfo(false);
                void saveQuote(patch);
              }}
            />
          ) : (
            <VStack gap="sm">
              <HStack justify="space-between" align="center" gap="sm">
                <Text variant="heading">{t('quotes.info')}</Text>
                {editable ? (
                  <Button title={t('quotes.edit')} variant="ghost" size="sm" onPress={() => setEditingInfo(true)} />
                ) : null}
              </HStack>
              <Fact label={t('quotes.client')} value={quote.client_name} />
              <Fact label={t('quotes.validUntil')} value={quote.valid_until ? formatLongDate(String(quote.valid_until)) : null} />
              <Fact label={t('quotes.notes')} value={quote.notes} />
            </VStack>
          )}
        </Card>

        {canFinish && confirm === null ? (
          <VStack gap="sm">
            {lines.length > 0 ? (
              <Button title={t('quotes.markSent')} fullWidth onPress={() => setConfirm('send')} />
            ) : null}
            <Button title={t('quotes.delete')} variant="ghost" onPress={() => setConfirm('delete')} />
          </VStack>
        ) : null}
        {canFinish && confirm !== null ? (
          <Card>
            <VStack gap="md">
              <Text variant="body">{confirm === 'send' ? t('quotes.confirmSent') : t('quotes.confirmDelete')}</Text>
              <HStack gap="sm">
                <Button
                  title={confirm === 'send' ? t('quotes.markSent') : t('quotes.delete')}
                  variant={confirm === 'send' ? 'primary' : 'danger'}
                  style={{ flex: 1 }}
                  onPress={() => {
                    setConfirm(null);
                    void (confirm === 'send' ? saveQuote({ status: 'SENT' }) : deleteQuote());
                  }}
                />
                <Button title={t('common.cancel')} variant="ghost" onPress={() => setConfirm(null)} />
              </HStack>
            </VStack>
          </Card>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

/** The customer's document: look at it, then send it on with whatever app the user likes. */
function PdfActions({ input }: { input: QuotePdfInput }): React.JSX.Element {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async (action: (input: QuotePdfInput) => Promise<void>): Promise<void> => {
    setBusy(true);
    setFailed(false);
    try {
      await action(input);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <VStack gap="sm">
      <HStack gap="sm">
        <Button title={t('quotes.pdf.show')} variant="outline" disabled={busy} style={{ flex: 1 }} onPress={() => void run(showQuotePdf)} />
        <Button title={t('quotes.pdf.share')} variant="outline" disabled={busy} style={{ flex: 1 }} onPress={() => void run(shareQuotePdf)} />
      </HStack>
      {failed ? <Alert variant="danger" message={t('quotes.pdf.failed')} /> : null}
    </VStack>
  );
}

/** What the customer pays. The pill says the status in words, so it is never colour alone. */
function TotalHero({ status, totals }: { status: QuoteStatus; totals: QuoteTotals }): React.JSX.Element {
  const { t } = useTranslation();
  const theme = useTheme();
  const white = { color: '#FFFFFF' };
  return (
    <HeroCard variant={HERO[status]}>
      <VStack gap="sm">
        <HStack justify="space-between" align="center" gap="sm">
          <Text variant="label" style={{ ...white, flex: 1 }}>
            {status === 'ACCEPTED' ? t('quotes.orderTotal') : t('quotes.heroTotal')}
          </Text>
          <View
            style={{
              backgroundColor: 'rgba(255,255,255,0.2)',
              borderRadius: theme.radii.pill,
              paddingHorizontal: theme.spacing.sm,
              paddingVertical: 3,
            }}
          >
            <Text variant="caption" style={{ ...white, fontWeight: '700' }}>
              {t(`quotes.status.${status}`)}
            </Text>
          </View>
        </HStack>
        <Text variant="display" numberOfLines={1} adjustsFontSizeToFit style={{ ...white, ...tabular }}>
          {formatKr(totals.total)}
        </Text>
        <Text variant="label" style={{ color: 'rgba(255,255,255,0.88)', ...tabular }}>
          {t('quotes.exVat', { amount: formatKr(totals.subtotal) })}
        </Text>
      </VStack>
    </HeroCard>
  );
}

function TotalRow({ label, value, strong }: { label: string; value: number; strong?: boolean }): React.JSX.Element {
  return (
    <HStack justify="space-between" align="center" gap="sm">
      <Text variant={strong ? 'heading' : 'body'} accessibilityRole="text" color={strong ? 'textPrimary' : 'textSecondary'}>
        {label}
      </Text>
      <Text variant={strong ? 'heading' : 'body'} accessibilityRole="text" style={tabular}>
        {formatKr(value)}
      </Text>
    </HStack>
  );
}

function Fact({ label, value }: { label: string; value: unknown }): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <VStack gap="none">
      <Text variant="label" color="textSecondary">
        {label}
      </Text>
      <Text variant="body" color={value ? 'textPrimary' : 'textTertiary'}>
        {value ? String(value) : t('quotes.notSet')}
      </Text>
    </VStack>
  );
}

function LineRow({ line, onPress }: { line: Row; onPress?: () => void }): React.JSX.Element {
  const { t } = useTranslation();
  const theme = useTheme();
  const amount = [formatQuantity(line.quantity), line.unit].filter(Boolean).join(' ');
  const body = (
    <HStack justify="space-between" align="center" gap="md" style={{ minHeight: theme.touchTarget.min, paddingVertical: theme.spacing.sm }}>
      <VStack gap="none" flex={1}>
        <Text variant="body">{String(line.description)}</Text>
        <Text variant="label" color="textSecondary">
          {t('quotes.lineMeta', { kind: t(`quotes.kind.${line.kind as LineKind}`), amount, price: formatKr(line.unit_price) })}
        </Text>
      </VStack>
      <Text variant="body" style={{ ...tabular, fontWeight: '600' }}>
        {formatKr(line.line_total)}
      </Text>
    </HStack>
  );
  if (!onPress) return body;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('quotes.editLine')}: ${String(line.description)}`}
      onPress={onPress}
      style={(s) => ({ opacity: s.pressed ? 0.7 : 1 })}
    >
      {body}
    </Pressable>
  );
}

function LineForm({
  line,
  onSave,
  onCancel,
  onDelete,
}: {
  line?: Row;
  onSave: (fields: LineFields) => void;
  onCancel: () => void;
  onDelete?: () => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const theme = useTheme();
  const [kind, setKind] = useState<LineKind>((line?.kind as LineKind | undefined) ?? 'MATERIAL');
  const [description, setDescription] = useState(line ? String(line.description) : '');
  const [quantity, setQuantity] = useState(line ? toInput(line.quantity) : '1');
  const [unit, setUnit] = useState(line?.unit ? String(line.unit) : '');
  const [price, setPrice] = useState(line ? toInput(line.unit_price) : '');
  const [tried, setTried] = useState(false);

  const q = parseDanishNumber(quantity);
  const p = parseDanishNumber(price);
  const badDescription = !description.trim();
  const badQuantity = q === null || q === 0;

  const save = (): void => {
    setTried(true);
    if (badDescription || badQuantity || q === null || p === null) return;
    onSave({ kind, description: description.trim(), quantity: q, unit: unit.trim() || null, unit_price: p, line_total: lineTotal(q, p) });
  };

  return (
    <VStack gap="md" style={{ paddingVertical: theme.spacing.md }}>
      <SegmentedControl<LineKind>
        segments={LINE_KINDS.map((k) => ({ value: k, label: t(`quotes.kind.${k}`) }))}
        value={kind}
        onChange={setKind}
      />
      <TextField
        label={t('quotes.description')}
        value={description}
        onChangeText={setDescription}
        placeholder={t('quotes.descriptionPlaceholder')}
        error={tried && badDescription ? t('quotes.needDescription') : undefined}
      />
      <HStack gap="sm" align="flex-start">
        <View style={{ flex: 1 }}>
          <TextField
            label={t('quotes.quantity')}
            value={quantity}
            onChangeText={setQuantity}
            keyboardType="decimal-pad"
            error={tried && badQuantity ? t('quotes.needQuantity') : undefined}
          />
        </View>
        <View style={{ flex: 1 }}>
          <TextField label={t('quotes.unit')} value={unit} onChangeText={setUnit} placeholder={t('quotes.unitPlaceholder')} />
        </View>
      </HStack>
      <TextField
        label={t('quotes.unitPrice')}
        value={price}
        onChangeText={setPrice}
        keyboardType="decimal-pad"
        placeholder="0,00"
        error={tried && p === null ? t('quotes.needPrice') : undefined}
        helper={q !== null && p !== null ? t('quotes.lineSum', { amount: formatKr(lineTotal(q, p)) }) : undefined}
      />
      <HStack gap="sm">
        <Button title={t('quotes.saveLine')} onPress={save} style={{ flex: 1 }} />
        <Button title={t('common.cancel')} variant="ghost" onPress={onCancel} />
      </HStack>
      {onDelete ? <Button title={t('quotes.deleteLine')} variant="ghost" onPress={onDelete} /> : null}
    </VStack>
  );
}

function InfoForm({
  quote,
  onSave,
  onCancel,
}: {
  quote: Row;
  onSave: (patch: Record<string, unknown>) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const [title, setTitle] = useState(String(quote.title));
  const [client, setClient] = useState(quote.client_name ? String(quote.client_name) : '');
  const [validUntil, setValidUntil] = useState(quote.valid_until ? String(quote.valid_until) : '');
  const [vat, setVat] = useState(toInput(vatRateOf(quote)));
  const [notes, setNotes] = useState(quote.notes ? String(quote.notes) : '');
  const [tried, setTried] = useState(false);

  const date = validUntil.trim();
  const rate = parseDanishNumber(vat);
  const badDate = date !== '' && !isCalendarDate(date);
  const badRate = rate === null || rate > 100;

  const save = (): void => {
    setTried(true);
    if (!title.trim() || badDate || badRate) return;
    onSave({
      title: title.trim(),
      client_name: client.trim() || null,
      valid_until: date || null,
      vat_rate: rate,
      notes: notes.trim() || null,
    });
  };

  return (
    <VStack gap="md">
      <Text variant="heading">{t('quotes.info')}</Text>
      <TextField
        label={t('quotes.titleField')}
        value={title}
        onChangeText={setTitle}
        error={tried && !title.trim() ? t('quotes.needTitle') : undefined}
      />
      <TextField label={t('quotes.client')} value={client} onChangeText={setClient} />
      <TextField
        label={t('quotes.validUntil')}
        value={validUntil}
        onChangeText={setValidUntil}
        placeholder={t('quotes.datePlaceholder')}
        error={tried && badDate ? t('quotes.needDate') : undefined}
      />
      <TextField
        label={t('quotes.vatRate')}
        value={vat}
        onChangeText={setVat}
        keyboardType="decimal-pad"
        helper={t('quotes.vatHelp')}
        error={tried && badRate ? t('quotes.needVat') : undefined}
      />
      <TextField label={t('quotes.notes')} value={notes} onChangeText={setNotes} multiline numberOfLines={3} />
      <HStack gap="sm">
        <Button title={t('common.save')} onPress={save} style={{ flex: 1 }} />
        <Button title={t('common.cancel')} variant="ghost" onPress={onCancel} />
      </HStack>
    </VStack>
  );
}
