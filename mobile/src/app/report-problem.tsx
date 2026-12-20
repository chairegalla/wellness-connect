import { PROBLEM_KINDS, PROBLEM_TOPICS } from '@wellness/contracts';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import { useReportProblem, type ProblemChoice } from '@/features/help/helpApi';

/** There is no field to type in: patients would write about their health in it. */
export default function ReportProblemScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  // The same ID for every try, so that the problem is never reported twice.
  const [id] = useState(() => Crypto.randomUUID());
  const [topic, setTopic] = useState<ProblemChoice['topic'] | null>(null);
  const [kind, setKind] = useState<ProblemChoice['kind'] | null>(null);
  const report = useReportProblem(id);

  if (report.data) {
    const { reference } = report.data;
    return (
      <Screen footer={<Button label={t('problem.done')} onPress={() => router.back()} />}>
        <Title>{t('problem.thanks')}</Title>
        <Notice tone="info" text={t('problem.reference', { reference })} />
        <Body muted>{t('problem.next')}</Body>
      </Screen>
    );
  }
  return (
    <Screen
      footer={
        <>
          {report.error ? <Notice tone="danger" text={errorText(t, report.error)} /> : null}
          <Button
            label={t('problem.send')}
            onPress={() => topic && kind && report.mutate({ topic, kind })}
            disabled={!topic || !kind}
            busy={report.isPending}
          />
        </>
      }
    >
      <View accessibilityRole="radiogroup">
        <Heading>{t('problem.topic')}</Heading>
        {PROBLEM_TOPICS.map((value) => (
          <Choice
            key={value}
            kind="radio"
            label={t(`problem.topics.${value}`)}
            checked={topic === value}
            onPress={() => setTopic(value)}
          />
        ))}
      </View>
      <View accessibilityRole="radiogroup">
        <Heading>{t('problem.kind')}</Heading>
        {PROBLEM_KINDS.map((value) => (
          <Choice
            key={value}
            kind="radio"
            label={t(`problem.kinds.${value}`)}
            checked={kind === value}
            onPress={() => setKind(value)}
          />
        ))}
      </View>
      <Body muted>{t('problem.whatIsSent')}</Body>
    </Screen>
  );
}
