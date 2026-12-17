import { useTranslation } from 'react-i18next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';

export default function RecordsScreen() {
  const { t } = useTranslation();
  return <PlaceholderScreen title={t('tabs.records')} description={t('placeholder.records')} />;
}
