import type { Claim } from '@wellness/contracts';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { FileField } from '@/components/FileField';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { DetailRow, Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { errorText } from '@/features/auth/errorText';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { claimState, claimTitle } from '@/features/insurance/describe';
import { useClaim, useSendClaimDocument } from '@/features/insurance/insuranceApi';
import { formatDayOf } from '@/lib/dates';
import { formatRupees } from '@/lib/money';
import type { PickedFile } from '@/lib/pickFile';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSecureScreen } from '@/lib/useSecureScreen';

const LONGEST_NAME = 100;

export default function ClaimScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const claim = useClaim(id);
  useRefetchOnFocus(claim.refetch);
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>{claim.data ? <Details claim={claim.data} /> : <QueryStatus query={claim} />}</Screen>
    </>
  );
}

function Details({ claim }: { claim: Claim }) {
  const { t } = useTranslation();
  const { query, documents, approvedPaise, insurer, branch } = claim;
  return (
    <>
      <View>
        <Title>{claimTitle(t, claim)}</Title>
        <Body muted>{t(`claim.types.${claim.type}`)}</Body>
      </View>
      {query ? <Notice tone="danger" text={t('claim.query', { message: query.message })} /> : null}
      <View>
        <DetailRow label={t('claim.status')} value={claimState(t, claim).text} />
        <DetailRow label={t('claim.claimed')} value={formatRupees(claim.claimedPaise)} />
        {approvedPaise === null ? null : (
          <DetailRow label={t('claim.approved')} value={formatRupees(approvedPaise)} />
        )}
        <DetailRow
          label={t('claim.insurer')}
          value={[
            insurer?.name ?? t('insurance.unknownInsurer'),
            t('insurance.numberEnds', { ending: claim.policyNumberEnding }),
          ].join(' · ')}
        />
        {branch ? <DetailRow label={t('claim.branch')} value={branch.name} /> : null}
      </View>
      <Timeline claim={claim} />
      {documents.length ? (
        <View>
          <Heading>{t('claim.sent')}</Heading>
          {documents.map(({ documentId, documentType, uploadedAt }) => (
            <DetailRow key={documentId} label={formatDayOf(uploadedAt)} value={documentType} />
          ))}
        </View>
      ) : null}
      {claim.canUpload ? (
        // A new form after every document.
        <Upload key={documents.length} claim={claim} />
      ) : (
        <Body muted>{t('claim.closed')}</Body>
      )}
    </>
  );
}

/** The moments that are known. The insurer does not tell when it decided, only the last change. */
function Timeline({ claim }: { claim: Claim }) {
  const { t } = useTranslation();
  const { status, query, submittedAt, updatedAt } = claim;
  const steps = [{ name: t('claim.statuses.submitted'), at: submittedAt }];
  if (query) steps.push({ name: t('claim.statuses.query-raised'), at: query.raisedAt });
  else if (status !== 'submitted') {
    steps.push({ name: t(`claim.statuses.${status}`), at: updatedAt });
  }
  return (
    <View>
      <Heading>{t('claim.timeline')}</Heading>
      {steps.map(({ name, at }) => (
        <DetailRow key={name} label={formatDayOf(at)} value={name} />
      ))}
    </View>
  );
}

/** What the insurer asked for can be chosen. Anything else gets a name from the patient. */
function Upload({ claim }: { claim: Claim }) {
  const { t } = useTranslation();
  const asked = claim.query?.requestedDocuments ?? [];
  // The same ID for every try, so that a document is never added twice.
  const [id] = useState(() => Crypto.randomUUID());
  const [chosen, setChosen] = useState<string | null>(asked[0] ?? null);
  const [name, setName] = useState('');
  const [file, setFile] = useState<PickedFile | null>(null);
  const send = useSendClaimDocument(claim.claimId);
  const documentType = chosen ?? name.trim();
  return (
    <View style={{ gap: 16 }}>
      <View accessibilityRole="radiogroup">
        <Heading>{t('claim.upload')}</Heading>
        {asked.map((document) => (
          <Choice
            key={document}
            kind="radio"
            label={document}
            checked={chosen === document}
            onPress={() => setChosen(document)}
          />
        ))}
        {asked.length ? (
          <Choice
            kind="radio"
            label={t('claim.other')}
            checked={chosen === null}
            onPress={() => setChosen(null)}
          />
        ) : null}
      </View>
      {chosen === null ? (
        <TextField
          label={t('claim.documentName')}
          placeholder={t('claim.documentExample')}
          value={name}
          onChangeText={setName}
          maxLength={LONGEST_NAME}
        />
      ) : null}
      <FileField label={t('claim.document')} value={file} onChange={setFile} />
      {send.error ? <Notice tone="danger" text={errorText(t, send.error)} /> : null}
      <Button
        label={t('claim.send')}
        onPress={() => file && send.mutate({ id, documentType, file })}
        disabled={!file || !documentType}
        busy={send.isPending}
      />
      <Body muted>{t('claim.whoSees')}</Body>
    </View>
  );
}
