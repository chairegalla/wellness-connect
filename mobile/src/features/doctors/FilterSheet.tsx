import type { DoctorSearchResult } from '@wellness/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/Button';
import { Chips } from '@/components/ui/Chips';
import { Title } from '@/components/ui/Screen';
import { useAppConfigStore, useFeature } from '@/features/app-config/appConfigStore';
import { useBranches } from '@/features/auth/authApi';
import { useLockStore } from '@/features/lock/lockStore';
import { colors } from '@/lib/theme';
import { useDoctorSearch } from './doctorsApi';
import { FEE_BANDS, shortBranchName, type Filters } from './filters';

type Props = {
  text: string;
  filters: Filters;
  options: DoctorSearchResult['options'];
  onApply: (filters: Filters) => void;
  onClose: () => void;
};

/** Nothing changes behind the sheet until the patient applies the filters. */
export function FilterSheet({ text, filters, options, onApply, onClose }: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const branches = useBranches();
  const [draft, setDraft] = useState(filters);
  const preview = useDoctorSearch(text, draft);
  const hasVideo = useFeature('telehealth');
  // A modal lies above everything, so it would also cover the lock and maintenance screens.
  const isUnlocked = useLockStore((state) => state.status === 'unlocked' && !state.isCovered);
  const isOpen = useAppConfigStore((state) => state.gate === null) && isUnlocked;
  const change = (changes: Filters) => setDraft((current) => ({ ...current, ...changes }));

  const any = { value: undefined, label: t('doctors.any') };
  const asOptions = (values: string[]) => [
    any,
    ...values.map((value) => ({ value, label: value })),
  ];
  const count = preview.isPlaceholderData ? undefined : preview.data?.doctors.length;

  return (
    <Modal
      visible={isOpen}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View
          style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]}
          accessibilityViewIsModal
        >
          <ScrollView contentContainerStyle={styles.content}>
            <Title>{t('doctors.filters')}</Title>
            {branches.data ? (
              <Chips
                label={t('doctors.branch')}
                options={[
                  any,
                  ...branches.data.map(({ branchId, name }) => ({
                    value: branchId,
                    label: shortBranchName(name),
                  })),
                ]}
                value={draft.branchId}
                onChange={(branchId) => change({ branchId })}
              />
            ) : null}
            {hasVideo ? (
              <Chips
                label={t('doctors.mode')}
                options={[
                  any,
                  { value: 'in-person', label: t('doctors.modes.in-person') },
                  { value: 'video', label: t('doctors.modes.video') },
                ]}
                value={draft.mode}
                onChange={(mode) => change({ mode })}
              />
            ) : null}
            <Chips
              label={t('doctors.specialty')}
              options={asOptions(options.specialties)}
              value={draft.specialty}
              onChange={(specialty) => change({ specialty })}
            />
            <Chips
              label={t('doctors.language')}
              options={asOptions(options.languages)}
              value={draft.language}
              onChange={(language) => change({ language })}
            />
            <Chips
              label={t('doctors.gender')}
              options={[
                any,
                { value: 'female', label: t('details.female') },
                { value: 'male', label: t('details.male') },
              ]}
              value={draft.gender}
              onChange={(gender) => change({ gender })}
            />
            <Chips
              label={t('doctors.fee')}
              options={[
                any,
                ...FEE_BANDS.map((value) => ({ value, label: t(`doctors.fees.${value}`) })),
              ]}
              value={draft.fee}
              onChange={(fee) => change({ fee })}
            />
          </ScrollView>
          <View style={styles.footer}>
            <Button
              label={count === undefined ? t('doctors.show') : t('doctors.showCount', { count })}
              onPress={() => onApply(draft)}
            />
            <Button variant="link" label={t('doctors.clear')} onPress={() => setDraft({})} />
            <Button variant="link" label={t('doctors.cancel')} onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.4)' },
  sheet: {
    maxHeight: '90%',
    backgroundColor: colors.background,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  content: { padding: 20, gap: 20 },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
});
