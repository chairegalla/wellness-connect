import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { EmergencyCallButton } from '@/components/EmergencyCallButton';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { ListRow } from '@/components/ui/ListRow';
import { Body, Screen } from '@/components/ui/Screen';
import { useBranches } from '@/features/auth/authApi';
import { shortBranchName } from '@/features/doctors/filters';
import { colors, TOUCH_SIZE } from '@/lib/theme';

const QUESTIONS = ['book', 'change', 'report', 'bill', 'family', 'reminders', 'pin'] as const;

export default function HelpScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <Screen footer={<EmergencyCallButton />}>
      <View>
        <Heading>{t('help.questions')}</Heading>
        {QUESTIONS.map((name) => (
          <Question
            key={name}
            question={t(`help.faq.${name}.question`)}
            answer={t(`help.faq.${name}.answer`)}
          />
        ))}
      </View>
      <Branches />
      <Button
        variant="secondary"
        label={t('problem.title')}
        onPress={() => router.push('/report-problem')}
      />
      <Button
        variant="secondary"
        label={t('grievance.title')}
        onPress={() => router.push('/grievance')}
      />
    </Screen>
  );
}

function Question({ question, answer }: { question: string; answer: string }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <View style={styles.question}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={question}
        accessibilityState={{ expanded: isOpen }}
        onPress={() => setIsOpen(!isOpen)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <Text style={styles.text}>{question}</Text>
        <Ionicons
          name={isOpen ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={colors.muted}
          accessible={false}
        />
      </Pressable>
      {isOpen ? <Body>{answer}</Body> : null}
    </View>
  );
}

/** The number is on the screen too, for a phone that has no dialer. */
function Branches() {
  const { t } = useTranslation();
  const branches = useBranches();
  return (
    <View>
      <Heading>{t('help.callBranch')}</Heading>
      {branches.data ? (
        branches.data.map(({ branchId, name, phone }) => (
          <ListRow
            key={branchId}
            title={shortBranchName(name)}
            details={[phone]}
            onPress={() => void Linking.openURL(`tel:${phone}`).catch(() => undefined)}
          />
        ))
      ) : (
        <QueryStatus query={branches} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  question: {
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  row: { minHeight: TOUCH_SIZE, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pressed: { opacity: 0.7 },
  text: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text },
});
