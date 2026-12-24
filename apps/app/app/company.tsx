import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { CompanyScreen } from '../src/screens/CompanyScreen';

// app-shell route → the company's details (from Mere: all of the user's; from a quote:
// ?id= the one that sends it). "Back" returns to whichever it was; opened directly there
// is no history, so it goes to Mere.
export default function Company() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  return (
    <CompanyScreen
      companyId={id}
      onBack={() => (router.canGoBack() ? router.back() : router.navigate('/more' as Href))}
    />
  );
}
