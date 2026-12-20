import type { DeletionSummary } from '@wellness/contracts';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { useBranches } from '@/features/auth/authApi';
import { errorText } from '@/features/auth/errorText';
import { deleteAccount, useDeletionSummary } from '@/features/profile/profileApi';
import { formatDateTime, formatDayOf } from '@/lib/dates';
import { colors } from '@/lib/theme';

/** From then on, an order can no longer be cancelled. */
const PACKED = ['packed', 'ready-for-pickup', 'out-for-delivery'];

// Task 15.4 adds the fingerprint or PIN check that has to come before the deletion.
export default function DeleteAccountScreen() {
  const { t } = useTranslation();
  const summary = useDeletionSummary();
  return (
    <Screen>
      <Notice tone="danger" text={t('deleteAccount.warning')} />
      {summary.data ? (
        <Confirmation summary={summary.data} />
      ) : (
        // Nobody can confirm without having seen what the deletion affects.
        <QueryStatus query={summary} loadingText={t('deleteAccount.loading')} />
      )}
    </Screen>
  );
}

function Confirmation({ summary }: { summary: DeletionSummary }) {
  const { t } = useTranslation();
  const branches = useBranches();
  const [hasUnderstood, setHasUnderstood] = useState(false);
  const remove = useMutation({ mutationFn: deleteAccount });
  const { upcomingAppointments: appointments, openOrders: orders, familyProfiles } = summary;
  const onTheWay = orders.filter(({ status }) => PACKED.includes(status));
  const cancelled = orders.filter((order) => !onTheWay.includes(order));

  const describeOrder = ({ orderId, placedAt }: (typeof orders)[number]) => ({
    id: orderId,
    text: t('deleteAccount.order', { id: orderId, date: formatDayOf(placedAt) }),
  });
  const place = ({ mode, branchId }: (typeof appointments)[number]) =>
    mode === 'video'
      ? t('deleteAccount.video')
      : branches.data?.find((branch) => branch.branchId === branchId)?.name;

  return (
    <>
      <Text style={styles.heading} accessibilityRole="header">
        {t('deleteAccount.whatHappens')}
      </Text>
      {appointments.length + orders.length + familyProfiles.length === 0 ? (
        <Body>{t('deleteAccount.nothingAffected')}</Body>
      ) : null}
      <Affected
        title={t('deleteAccount.appointments', { count: appointments.length })}
        items={appointments.map((appointment) => ({
          id: appointment.appointmentId,
          text: [formatDateTime(appointment.startsAt), place(appointment)]
            .filter(Boolean)
            .join(' · '),
        }))}
      />
      <Affected
        title={t('deleteAccount.orders', { count: cancelled.length })}
        items={cancelled.map(describeOrder)}
      />
      <Affected
        title={t('deleteAccount.ordersOnTheWay', { count: onTheWay.length })}
        items={onTheWay.map(describeOrder)}
      />
      <Affected
        title={t('deleteAccount.family', { count: familyProfiles.length })}
        items={familyProfiles.map(({ id, fullName }) => ({ id, text: fullName }))}
      />
      {appointments.length + cancelled.length > 0 ? (
        <Body>{t('deleteAccount.refunds')}</Body>
      ) : null}
      <Body muted>{t('deleteAccount.kept')}</Body>
      <Choice
        kind="checkbox"
        label={t('deleteAccount.understand')}
        checked={hasUnderstood}
        onPress={() => setHasUnderstood(!hasUnderstood)}
      />
      {remove.error ? <Notice tone="danger" text={errorText(t, remove.error)} /> : null}
      <Button
        variant="danger"
        label={t('deleteAccount.submit')}
        onPress={() => remove.mutate()}
        disabled={!hasUnderstood}
        busy={remove.isPending}
      />
    </>
  );
}

function Affected({ title, items }: { title: string; items: { id: string; text: string }[] }) {
  if (items.length === 0) return null;
  return (
    <View>
      <Text style={styles.title}>{title}</Text>
      {items.map(({ id, text }) => (
        <Body key={id} muted>
          {text}
        </Body>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 18, fontWeight: '700', color: colors.text },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text },
});
