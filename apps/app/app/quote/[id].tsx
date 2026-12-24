import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { QuoteDetailScreen } from '../../src/screens/QuoteDetailScreen';

// app-shell dynamic route → one quote. "Back" always means the list, also when the page
// was opened directly and there is no history to go back to.
export default function QuoteDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  return (
    <QuoteDetailScreen
      key={String(id)}
      quoteId={String(id)}
      onBack={() => router.navigate('/quotes' as Href)}
      onOpenCompany={(companyId) => router.navigate(`/company?id=${companyId}` as Href)}
    />
  );
}
