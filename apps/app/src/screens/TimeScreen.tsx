// Tidsregistrering — log hours against a project (and optionally a task) and see them
// grouped by day with running totals. Reads are reactive (useLiveList); saving a row
// goes through useWrite (optimistic insert + outbox → server). AR-05: ui/i18n/api-client/db.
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
  StatCard,
  Divider,
  EmptyState,
  useTheme,
} from '@bygsmart/ui';
import { useTranslation } from '@bygsmart/i18n';
import { useOptionalSession } from '@bygsmart/api-client';
import { useData, useLiveList, useWrite, newMutationId } from '../db/react';
import type { Row } from '../db';
import { groupTimeByDate, sumHours, formatHours, tasksForProject, isCalendarDate, parseDanishNumber } from './selectors';

/** Today as YYYY-MM-DD (local), the form's default date. */
function todayStr(): string {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function TimeScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const theme = useTheme();
  const { hydration, userId } = useData();
  const auth = useOptionalSession();
  // Project members can read each other's entries, so the store may hold colleagues' hours.
  // This page is about your own.
  const me = userId ?? 'demo-user';
  const entries = useLiveList('time_entries').filter((e) => e.user_id === me);
  const projects = useLiveList('projects');
  const tasks = useLiveList('tasks');
  const write = useWrite();

  const [open, setOpen] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [taskId, setTaskId] = useState<string>('');
  const [hours, setHours] = useState('');
  const [date, setDate] = useState(todayStr());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const projectName = useMemo(
    () => new Map(projects.map((p) => [String(p.id), String(p.name)])),
    [projects],
  );
  const taskTitle = useMemo(
    () => new Map(tasks.map((tk) => [String(tk.id), String(tk.title)])),
    [tasks],
  );
  const projectTasks = projectId ? tasksForProject(tasks, projectId) : [];

  const groups = groupTimeByDate(entries);
  const total = sumHours(entries);

  const reset = (): void => {
    setProjectId(null);
    setTaskId('');
    setHours('');
    setDate(todayStr());
    setNote('');
    setError(null);
  };

  const save = (): void => {
    if (!projectId) {
      setError(t('time.needProject'));
      return;
    }
    const h = parseDanishNumber(hours);
    if (h === null || h <= 0 || h > 24) {
      setError(t('time.needHours'));
      return;
    }
    if (!isCalendarDate(date.trim())) {
      setError(t('time.needDate'));
      return;
    }
    const row: Row = {
      id: newMutationId(), // uuid — time_entries.id is a uuid column (server-side PK)
      updated_at: '', // empty → upsertRow treats this as a create (baseVersion undefined)
      date: date.trim(),
      hours: Math.round(h * 100) / 100,
      project_id: projectId,
      task_id: taskId || null,
      user_id: me,
      user_name: auth?.user?.user_metadata?.name ?? 'Demo Bruger',
      description: note.trim() || null,
    };
    void write.upsert('time_entries', row);
    reset();
    setOpen(false);
  };

  return (
    <Screen edges={['top']} padding="none">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
      >
        <HStack justify="space-between" align="center" gap="sm">
          <Text variant="title">{t('time.title')}</Text>
          <Button
            title={open ? t('time.cancel') : t('time.register')}
            variant={open ? 'ghost' : 'primary'}
            size="sm"
            onPress={() => {
              if (open) reset();
              setOpen((v) => !v);
            }}
          />
        </HStack>

        <StatCard value={formatHours(total)} label={t('time.myTotal')} icon="clock" tone="brand" />

        {open ? (
          <Card>
            <VStack gap="md">
              <RadioGroup
                label={t('time.project')}
                options={projects.map((p) => ({ value: String(p.id), label: String(p.name) }))}
                value={projectId}
                onChange={(v) => {
                  setProjectId(v);
                  setTaskId('');
                }}
              />
              {projectTasks.length > 0 ? (
                <RadioGroup
                  label={t('time.task')}
                  options={[
                    { value: '', label: t('time.noTask') },
                    ...projectTasks.map((tk) => ({ value: String(tk.id), label: String(tk.title) })),
                  ]}
                  value={taskId}
                  onChange={setTaskId}
                />
              ) : null}
              <TextField
                label={t('time.hours')}
                value={hours}
                onChangeText={setHours}
                keyboardType="decimal-pad"
                placeholder="7,5"
              />
              <TextField label={t('time.date')} value={date} onChangeText={setDate} placeholder="2026-12-24" />
              <TextField
                label={t('time.note')}
                value={note}
                onChangeText={setNote}
                placeholder={t('time.notePlaceholder')}
              />
              {error ? <Alert variant="danger" message={error} /> : null}
              <Button title={t('time.save')} fullWidth onPress={save} />
            </VStack>
          </Card>
        ) : null}

        {groups.length === 0 ? (
          hydration.ready ? (
            <EmptyState title={t('time.emptyTitle')} description={t('time.emptyBody')} icon="⏱️" />
          ) : null
        ) : (
          groups.map((g) => (
            <Card key={g.date}>
              <VStack gap="sm">
                <HStack justify="space-between" align="center" gap="sm">
                  <HStack gap="sm" align="center" style={{ flex: 1 }}>
                    <IconBubble icon="clock" tone="brand" size={34} />
                    <Text variant="heading" numberOfLines={1} style={{ flex: 1 }}>
                      {g.label}
                    </Text>
                  </HStack>
                  <Badge label={formatHours(g.hours)} tone="primary" />
                </HStack>
                {g.entries.map((e, i) => {
                  const pName = projectName.get(String(e.project_id)) ?? '—';
                  const tName = e.task_id ? taskTitle.get(String(e.task_id)) : undefined;
                  return (
                    <VStack key={String(e.id)} gap="none">
                      {i > 0 ? <Divider /> : null}
                      <HStack justify="space-between" align="center" gap="sm">
                        <VStack gap="none" style={{ flex: 1 }}>
                          <Text variant="body" numberOfLines={1}>
                            {tName ? `${pName} · ${tName}` : pName}
                          </Text>
                          {e.description ? (
                            <Text variant="caption" color="textSecondary" numberOfLines={1}>
                              {String(e.description)}
                            </Text>
                          ) : null}
                        </VStack>
                        <Badge label={formatHours(typeof e.hours === 'number' ? e.hours : Number(e.hours) || 0)} tone="neutral" />
                      </HStack>
                    </VStack>
                  );
                })}
              </VStack>
            </Card>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}
