import { useTranslation } from 'react-i18next';
import { errorText } from '@/features/auth/errorText';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';
import { Body } from './ui/Screen';

type Props = {
  query: { isPending: boolean; isFetching: boolean; error: unknown; refetch: () => unknown };
  loadingText?: string;
};

/** Stands in for content that is still loading, or that could not be loaded. */
export function QueryStatus({ query, loadingText }: Props) {
  const { t } = useTranslation();
  if (query.isPending) return <Body muted>{loadingText ?? t('common.loading')}</Body>;
  return (
    <>
      <Notice tone="danger" text={errorText(t, query.error)} />
      <Button
        variant="secondary"
        label={t('common.tryAgain')}
        onPress={() => void query.refetch()}
        busy={query.isFetching}
      />
    </>
  );
}
