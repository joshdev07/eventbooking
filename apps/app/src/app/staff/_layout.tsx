import { Stack } from 'expo-router';
import { StaffProvider } from '@/features/staff/StaffProvider';

/** Team area: one shared session and day for overview, scanner and search. */
export default function StaffLayout() {
  return (
    <StaffProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </StaffProvider>
  );
}
