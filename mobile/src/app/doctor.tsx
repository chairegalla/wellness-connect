import type { DoctorProfile } from '@wellness/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Chips } from '@/components/ui/Chips';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { DoctorPhoto } from '@/features/doctors/DoctorPhoto';
import { useDoctor } from '@/features/doctors/doctorsApi';
import { shortBranchName } from '@/features/doctors/filters';
import { daysWithSlots, sessionsOn } from '@/features/doctors/slots';
import { formatSlotDay, formatTime } from '@/lib/dates';
import { formatRupees } from '@/lib/money';
import { colors } from '@/lib/theme';

export default function DoctorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const doctor = useDoctor(id);
  return doctor.data ? (
    <Profile doctor={doctor.data} />
  ) : (
    <Screen>
      <QueryStatus query={doctor} />
    </Screen>
  );
}

function Profile({ doctor }: { doctor: DoctorProfile }) {
  const { t } = useTranslation();
  const [isBooking, setIsBooking] = useState(false);
  const { experienceYears } = doctor;
  return (
    <Screen
      footer={
        <>
          {/* The booking screens of section 6 replace this notice. */}
          {isBooking ? <Notice tone="info" text={t('doctor.bookingSoon')} /> : null}
          <Button label={t('doctor.book')} onPress={() => setIsBooking(true)} />
        </>
      }
    >
      <View style={styles.top}>
        <DoctorPhoto name={doctor.name} photoUrl={doctor.photoUrl} size={72} />
        <View style={styles.names}>
          <Title>{doctor.name}</Title>
          <Body>{doctor.specialty}</Body>
          <Body muted>{doctor.qualifications.join(', ')}</Body>
        </View>
      </View>
      <View>
        {experienceYears === null ? null : (
          <Row
            label={t('doctor.experience')}
            value={t('doctor.years', { count: experienceYears })}
          />
        )}
        <Row label={t('doctor.languages')} value={doctor.languages.join(', ')} />
        <Row label={t('doctors.gender')} value={t(`details.${doctor.gender}`)} />
      </View>
      <Heading>{t('doctor.fees')}</Heading>
      <View>
        {doctor.branches.map((branch) => (
          <Row
            key={branch.branchId}
            label={shortBranchName(branch.name)}
            value={doctor.fees
              .filter((fee) => fee.branchId === branch.branchId)
              .map((fee) => `${t(`doctors.modes.${fee.mode}`)} ${formatRupees(fee.amountPaise)}`)
              .join(' · ')}
          />
        ))}
      </View>
      <Heading>{t('doctor.slots')}</Heading>
      <FreeSlots doctor={doctor} />
    </Screen>
  );
}

function FreeSlots({ doctor: { slots, branches } }: { doctor: DoctorProfile }) {
  const { t } = useTranslation();
  const [chosenDay, setChosenDay] = useState<string>();
  const days = daysWithSlots(slots);
  // A refresh can take away the chosen day, when its last slot is booked.
  const day = days.find((item) => item.day === chosenDay)?.day ?? days[0]?.day;
  if (!day) return <Body>{t('doctors.noSlot')}</Body>;
  return (
    <>
      <Chips
        label={t('doctor.day')}
        options={days.map((item) => ({
          value: item.day,
          label: formatSlotDay(t, item.first.startsAt),
        }))}
        value={day}
        onChange={setChosenDay}
      />
      {sessionsOn(day, slots).map(({ branchId, mode, slots: free }) => {
        const branch = branches.find((item) => item.branchId === branchId);
        return (
          <View key={`${branchId} ${mode}`} style={styles.session} accessible>
            <Text style={styles.sessionTitle}>
              {[t(`doctors.modes.${mode}`), branch && shortBranchName(branch.name)]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <Body>{free.map((slot) => formatTime(slot.startsAt)).join(', ')}</Body>
          </View>
        );
      })}
    </>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <Text style={styles.heading} accessibilityRole="header">
      {children}
    </Text>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row} accessible>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  names: { flex: 1 },
  heading: { fontSize: 18, fontWeight: '700', color: colors.text },
  row: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  label: { fontSize: 14, color: colors.muted },
  value: { fontSize: 16, lineHeight: 22, color: colors.text },
  session: { gap: 4 },
  sessionTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
});
