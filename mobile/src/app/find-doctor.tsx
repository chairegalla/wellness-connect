import type { DoctorSearchResult } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmergencyCallButton } from '@/components/EmergencyCallButton';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { useBranches } from '@/features/auth/authApi';
import { DoctorRow } from '@/features/doctors/DoctorRow';
import { FilterSheet } from '@/features/doctors/FilterSheet';
import { useDoctorSearch } from '@/features/doctors/doctorsApi';
import { mayBeEmergency } from '@/features/doctors/emergencyTerms';
import { describeFilters, type Filters } from '@/features/doctors/filters';
import { colors } from '@/lib/theme';
import { useDebounced } from '@/lib/useDebounced';

const TYPING_PAUSE_MS = 400;

export default function FindDoctorScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [filters, setFilters] = useState<Filters>({});
  const [isFiltering, setIsFiltering] = useState(false);
  const branches = useBranches();
  const settledText = useDebounced(text, TYPING_PAUSE_MS);
  // Emptying the field or choosing a suggestion needs no pause.
  const searchedText = text === '' ? '' : settledText;
  const search = useDoctorSearch(searchedText, filters);
  const chosen = describeFilters(t, filters, branches.data ?? []);
  const { data } = search;

  const chooseSpecialty = (specialty: string) => {
    setText('');
    setFilters({ ...(data?.suggestionsFitFilters ? filters : {}), specialty });
  };

  return (
    <View style={styles.screen}>
      <FlatList
        data={data?.doctors ?? []}
        keyExtractor={(doctor) => doctor.doctorId}
        renderItem={({ item }) => (
          <DoctorRow
            doctor={item}
            onPress={() => router.push({ pathname: '/doctor', params: { id: item.doctorId } })}
          />
        )}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: 20 + insets.bottom }]}
        ListHeaderComponent={
          <View style={styles.header}>
            <TextField
              label={t('doctors.searchLabel')}
              value={text}
              onChangeText={setText}
              maxLength={100}
              autoCorrect={false}
              returnKeyType="search"
            />
            {mayBeEmergency(text) ? (
              <>
                <Notice tone="danger" text={t('emergency.searchWarning')} />
                <EmergencyCallButton />
              </>
            ) : null}
            <Button
              variant="secondary"
              label={
                chosen.length
                  ? t('doctors.filtersChosen', { count: chosen.length })
                  : t('doctors.filters')
              }
              onPress={() => setIsFiltering(true)}
              disabled={!data}
            />
            {chosen.length ? (
              <>
                <Body>{chosen.join(' · ')}</Body>
                <Button variant="link" label={t('doctors.clear')} onPress={() => setFilters({})} />
              </>
            ) : null}
            {data ? (
              <Summary
                result={data}
                isSearching={search.isPlaceholderData}
                isOneBranch={filters.branchId !== undefined}
              />
            ) : (
              <QueryStatus query={search} loadingText={t('doctors.searching')} />
            )}
          </View>
        }
        ListEmptyComponent={
          data && !search.isPlaceholderData ? (
            <NoResults
              result={data}
              text={searchedText.trim()}
              isFiltered={chosen.length > 0}
              onChoose={chooseSpecialty}
            />
          ) : undefined
        }
      />
      {isFiltering && data ? (
        <FilterSheet
          text={searchedText}
          filters={filters}
          options={data.options}
          onApply={(changed) => {
            setFilters(changed);
            setIsFiltering(false);
          }}
          onClose={() => setIsFiltering(false)}
        />
      ) : null}
    </View>
  );
}

type SummaryProps = { result: DoctorSearchResult; isSearching: boolean; isOneBranch: boolean };

function Summary({ result, isSearching, isOneBranch }: SummaryProps) {
  const { t } = useTranslation();
  if (isSearching) return <Body muted>{t('doctors.searching')}</Body>;
  const { doctors } = result;
  if (doctors.length === 0) return null;
  // The doctors may work elsewhere too, but the patient asked for one branch.
  if (isOneBranch) return <Body muted>{t('doctors.foundHere', { count: doctors.length })}</Body>;
  const branchIds = doctors.flatMap(({ branches }) => branches.map(({ branchId }) => branchId));
  return (
    <Body muted>
      {t('doctors.found', {
        count: doctors.length,
        branches: t('doctors.branchCount', { count: new Set(branchIds).size }),
      })}
    </Body>
  );
}

type NoResultsProps = {
  result: DoctorSearchResult;
  text: string;
  isFiltered: boolean;
  onChoose: (specialty: string) => void;
};

function NoResults({ result, text, isFiltered, onChoose }: NoResultsProps) {
  const { t } = useTranslation();
  const { suggestions, suggestionsFitFilters } = result;
  const found = text ? t('doctors.noneFor', { text }) : t('doctors.none');
  return (
    <View style={styles.none}>
      <Body>{isFiltered ? `${found} ${t('doctors.noneFiltered')}` : found}</Body>
      {suggestions.length ? (
        <>
          <Body>{t(suggestionsFitFilters ? 'doctors.related' : 'doctors.relatedUnfiltered')}</Body>
          {suggestions.map(({ specialty, doctorCount }) => (
            <Button
              key={specialty}
              variant="secondary"
              label={t('doctors.suggestion', { specialty, count: doctorCount })}
              onPress={() => onChoose(specialty)}
            />
          ))}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 20, paddingTop: 20 },
  header: { gap: 12 },
  none: { gap: 12, paddingTop: 12 },
});
