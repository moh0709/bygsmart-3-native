import { useRouter, type Href } from 'expo-router';
import { QuotesScreen } from '../src/screens/QuotesScreen';

// app-shell route → the quote list. Navigation lives here so expo-router stays out of screens.
export default function Quotes() {
  const router = useRouter();
  return <QuotesScreen onOpenQuote={(id) => router.navigate(`/quote/${id}` as Href)} />;
}
