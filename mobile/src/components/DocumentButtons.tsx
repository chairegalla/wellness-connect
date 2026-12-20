import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { errorText } from '@/features/auth/errorText';
import {
  hideShareWarning,
  isShareWarningHidden,
  NoViewerError,
  openDocument,
  shareDocument,
  type Document,
} from '@/lib/documents';
import { Button } from './ui/Button';
import { Choice } from './ui/Choice';
import { Notice } from './ui/Notice';

type Props = { document: Document; openLabel?: string };

/** Opens a PDF, or shares it after saying that the copy is no longer protected. */
export function DocumentButtons({ document, openLabel }: Props) {
  const { t } = useTranslation();
  const [isWarning, setIsWarning] = useState(false);
  const [isLastWarning, setIsLastWarning] = useState(false);
  const open = useMutation({ mutationFn: () => openDocument(document) });
  const share = useMutation({ mutationFn: () => shareDocument(document) });
  const ask = useMutation({
    mutationFn: isShareWarningHidden,
    onSuccess: (isHidden) => (isHidden ? share.mutate() : setIsWarning(true)),
  });
  const isBusy = open.isPending || share.isPending || ask.isPending;
  const error = open.error ?? share.error;

  if (isWarning) {
    return (
      <>
        <Notice tone="info" text={t('documents.warning')} />
        <Choice
          kind="checkbox"
          label={t('documents.hideWarning')}
          checked={isLastWarning}
          onPress={() => setIsLastWarning(!isLastWarning)}
        />
        <Button
          label={t('documents.share')}
          onPress={() => {
            setIsWarning(false);
            if (isLastWarning) void hideShareWarning();
            open.reset();
            share.mutate();
          }}
        />
        <Button variant="link" label={t('common.cancel')} onPress={() => setIsWarning(false)} />
      </>
    );
  }
  return (
    <>
      {error ? (
        <Notice
          tone="danger"
          text={error instanceof NoViewerError ? t('documents.noViewer') : errorText(t, error)}
        />
      ) : null}
      <Button
        variant="secondary"
        label={openLabel ?? t('documents.open')}
        onPress={() => {
          share.reset();
          open.mutate();
        }}
        busy={open.isPending}
        disabled={isBusy && !open.isPending}
      />
      <Button
        variant="secondary"
        label={t('documents.share')}
        onPress={() => ask.mutate()}
        busy={share.isPending}
        disabled={isBusy && !share.isPending}
      />
    </>
  );
}
