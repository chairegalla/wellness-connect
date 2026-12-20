import type { VideoVisit } from '@wellness/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { useAppointments } from '@/features/appointments/appointmentsApi';
import { doctorName } from '@/features/appointments/describe';
import { errorText } from '@/features/auth/errorText';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { NotForEmergencies } from '@/features/video/NotForEmergencies';
import { ToInPerson } from '@/features/video/ToInPerson';
import { useGiveConsent, useVideoVisit } from '@/features/video/videoApi';
import { formatDateTime, formatTime } from '@/lib/dates';
import { useSecureScreen } from '@/lib/useSecureScreen';
import { useSessionStore } from '@/store/session';

/** Of the consent text in this version of the app. The hospital has to supply the final text. */
const CONSENT_VERSION = '1.0';
const POINTS = ['remote', 'privacy', 'identity', 'choice'] as const;

/** What comes before a video consultation: the warning, the consent, and when it can be joined. */
export default function VideoVisitScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const visit = useVideoVisit(id);
  const { data } = visit;
  const appointment = useAppointments().data?.upcoming.find((item) => item.appointmentId === id);
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>
        {appointment ? (
          <View>
            <Title>{doctorName(t, appointment)}</Title>
            <Body>{formatDateTime(appointment.startsAt)}</Body>
          </View>
        ) : null}
        {!data ? (
          <QueryStatus query={visit} />
        ) : data.state === 'over' ? (
          <Body>{t('video.over')}</Body>
        ) : data.state === 'missed-by-doctor' ? (
          <>
            <Notice tone="danger" text={t('video.missedHere')} />
            <OpenAppointment id={id} label={t('video.openAppointment')} />
          </>
        ) : (
          <>
            <NotForEmergencies />
            {data.hasConsented ? (
              <Ready visit={data} />
            ) : (
              <Consent visit={data} doctorId={appointment?.doctor?.doctorId} />
            )}
          </>
        )}
      </Screen>
    </>
  );
}

function OpenAppointment({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  return (
    <Button
      variant="secondary"
      label={label}
      onPress={() => router.dismissTo({ pathname: '/appointment', params: { id } })}
    />
  );
}

/** Without the consent nobody can join, and saying no leads to the other ways to see a doctor. */
function Consent({ visit, doctorId }: { visit: VideoVisit; doctorId: string | undefined }) {
  const { t } = useTranslation();
  const { appointmentId, consentVersion } = visit;
  const [hasDeclined, setHasDeclined] = useState(false);
  const consent = useGiveConsent(appointmentId);
  const member = useSessionStore((state) => state.activeMember);

  if (consentVersion !== CONSENT_VERSION) return <Notice tone="info" text={t('video.update')} />;
  if (hasDeclined) {
    return (
      <>
        <Heading>{t('video.declinedTitle')}</Heading>
        <Body>{t('video.declined')}</Body>
        {doctorId ? <ToInPerson doctorId={doctorId} id={appointmentId} /> : null}
        <OpenAppointment id={appointmentId} label={t('appointments.cancel')} />
        <Button variant="link" label={t('video.back')} onPress={() => setHasDeclined(false)} />
      </>
    );
  }
  return (
    <>
      <Heading>{t('video.consentTitle')}</Heading>
      {POINTS.map((point) => (
        <Body key={point}>{t(`video.points.${point}`)}</Body>
      ))}
      {member ? <Body>{t('video.consentFor', { name: member.fullName })}</Body> : null}
      {consent.error ? <Notice tone="danger" text={errorText(t, consent.error)} /> : null}
      <Button
        label={t('video.agree')}
        onPress={() => consent.mutate(consentVersion)}
        busy={consent.isPending}
      />
      <Button
        variant="secondary"
        label={t('video.decline')}
        onPress={() => setHasDeclined(true)}
        disabled={consent.isPending}
      />
    </>
  );
}

// Task 9.2 puts the device check, the waiting room and the call in place of the last notice.
function Ready({ visit: { state, opensAt, closesAt } }: { visit: VideoVisit }) {
  const { t } = useTranslation();
  return (
    <>
      <Body>{t('video.agreed')}</Body>
      {state === 'early' ? (
        <Body>{t('video.early', { time: formatDateTime(opensAt) })}</Body>
      ) : (
        <>
          <Body>{t('video.until', { time: formatTime(closesAt) })}</Body>
          <Notice tone="info" text={t('video.notYet')} />
        </>
      )}
    </>
  );
}
