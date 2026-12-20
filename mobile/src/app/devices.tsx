import type { SignedInDevice } from '@wellness/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import { useDevices, useSignOutDevice } from '@/features/devices/devicesApi';
import { formatDateTime } from '@/lib/dates';
import { colors } from '@/lib/theme';

/** Every device that is signed in, so that a lost one can be signed out from here. */
export default function DevicesScreen() {
  const { t } = useTranslation();
  const devices = useDevices();
  if (!devices.data) {
    return (
      <Screen>
        <QueryStatus query={devices} />
      </Screen>
    );
  }
  return (
    <Screen>
      <Body>{t('devices.intro')}</Body>
      {devices.data.devices.map((device) => (
        <Device key={device.id} device={device} />
      ))}
      <Body muted>{t('devices.note')}</Body>
    </Screen>
  );
}

function Device({ device }: { device: SignedInDevice }) {
  const { t } = useTranslation();
  const [isAsking, setIsAsking] = useState(false);
  const signOut = useSignOutDevice();
  const { id, model, location, signedInAt, lastActiveAt, isCurrent } = device;
  return (
    <View style={styles.device}>
      <View accessible>
        <Text style={styles.model}>{model}</Text>
        {location ? <Body muted>{t('devices.near', { location })}</Body> : null}
        <Body muted>{t('devices.signedIn', { time: formatDateTime(signedInAt) })}</Body>
        <Body muted>
          {isCurrent
            ? t('devices.current')
            : t('devices.lastActive', { time: formatDateTime(lastActiveAt) })}
        </Body>
      </View>
      {isCurrent ? null : isAsking ? (
        <>
          <Notice tone="danger" text={t('devices.warning', { model })} />
          {signOut.error ? <Notice tone="danger" text={errorText(t, signOut.error)} /> : null}
          <Button
            variant="danger"
            label={t('devices.confirm')}
            onPress={() => signOut.mutate(id)}
            busy={signOut.isPending}
          />
          <Button
            label={t('devices.keep')}
            onPress={() => setIsAsking(false)}
            disabled={signOut.isPending}
          />
        </>
      ) : (
        <Button
          variant="secondary"
          label={t('devices.signOut', { model })}
          onPress={() => setIsAsking(true)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  device: {
    gap: 8,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  model: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.text },
});
