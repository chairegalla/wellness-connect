import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, Text, View } from 'react-native';
import {
  CameraRefusedError,
  FILE_SOURCES,
  FileTooLargeError,
  pickFile,
  removePicked,
  type FileSource,
  type PickedFile,
} from '@/lib/pickFile';
import { colors } from '@/lib/theme';
import { Button } from './ui/Button';
import { FieldError } from './ui/TextField';

type Props = {
  label: string;
  value: PickedFile | null;
  onChange: (file: PickedFile) => void;
  error?: string;
};

/** A photo or a PDF. The patient sees the photo, to check that it can be read. */
export function FileField({ label, value, onChange, error }: Props) {
  const { t } = useTranslation();
  const [isChoosing, setIsChoosing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isPhoto = value?.type.startsWith('image/');

  const pick = async (source: FileSource) => {
    setProblem(null);
    try {
      const file = await pickFile(source);
      if (!file) return;
      removePicked(value);
      onChange(file);
      setIsChoosing(false);
    } catch (caught) {
      if (caught instanceof CameraRefusedError) setProblem(t('files.cameraRefused'));
      else if (caught instanceof FileTooLargeError) setProblem(t('errors.FILE_TOO_LARGE'));
      else setProblem(t('errors.generic'));
    }
  };
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {value && isPhoto ? (
        <Image
          source={{ uri: value.uri }}
          style={styles.photo}
          resizeMode="contain"
          accessible
          accessibilityLabel={t('files.photoOf', { name: label })}
          accessibilityIgnoresInvertColors
        />
      ) : null}
      {value && !isPhoto ? <Text style={styles.text}>{t('files.pdfAdded')}</Text> : null}
      {isChoosing ? (
        FILE_SOURCES.map((source) => (
          <Button
            key={source}
            variant="secondary"
            label={t(`files.${source}`)}
            onPress={() => void pick(source)}
          />
        ))
      ) : (
        <Button
          variant="secondary"
          label={t(value ? 'files.change' : 'files.add', { name: label })}
          onPress={() => setIsChoosing(true)}
        />
      )}
      <FieldError text={problem ?? error} />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  text: { fontSize: 15, lineHeight: 22, color: colors.text },
  photo: { width: '100%', height: 180, borderRadius: 10, backgroundColor: colors.accentBackground },
});
