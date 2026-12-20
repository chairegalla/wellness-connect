import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { errorText } from '@/features/auth/errorText';
import {
  hideShareWarning,
  isShareWarningHidden,
  NoViewerError,
  openDocument,
  opensInShareSheet,
  shareDocument,
  type Document,
} from '@/lib/documents';
import { Button } from './ui/Button';
import { Choice } from './ui/Choice';
import { Notice } from './ui/Notice';

type Props = { document: Document; openLabel?: string };

type Action = 'open' | 'share';

/** Opens or shares a PDF, after saying that a shared copy is no longer protected. */
export function DocumentButtons({ document, openLabel }: Props) {
  const { t } = useTranslation();
  /** What the patient wants to do, while the warning is there. */
  const [warned, setWarned] = useState<Action | null>(null);
  const [isLastWarning, setIsLastWarning] = useState(false);
  const open = useMutation({ mutationFn: () => openDocument(document) });
  const share = useMutation({ mutationFn: () => shareDocument(document) });
  const ask = useMutation({
    mutationFn: (_action: Action) => isShareWarningHidden(),
    onSuccess: (isHidden, action) => (isHidden ? run(action) : setWarned(action)),
  });
  const run = (action: Action) => {
    open.reset();
    share.reset();
    (action === 'open' ? open : share).mutate();
  };
  const openText = openLabel ?? t('documents.open');
  const isBusy = open.isPending || share.isPending || ask.isPending;
  const error = open.error ?? share.error;

  if (warned) {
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
          label={warned === 'open' ? openText : t('documents.share')}
          onPress={() => {
            setWarned(null);
            if (isLastWarning) void hideShareWarning();
            run(warned);
          }}
        />
        <Button variant="link" label={t('common.cancel')} onPress={() => setWarned(null)} />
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
        label={openText}
        onPress={() => (opensInShareSheet() ? ask.mutate('open') : run('open'))}
        busy={open.isPending}
        disabled={isBusy && !open.isPending}
      />
      <Button
        variant="secondary"
        label={t('documents.share')}
        onPress={() => ask.mutate('share')}
        busy={share.isPending}
        disabled={isBusy && !share.isPending}
      />
    </>
  );
}
