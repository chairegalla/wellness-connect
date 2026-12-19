import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { requestCode, signIn, verifyCode } from '@/features/auth/authApi';
import { CodeForm } from '@/features/auth/CodeForm';
import { useRegistrationStore } from '@/features/auth/registration';
import { errorCode } from '@/lib/api';

export default function VerifyScreen() {
  // Kept from the first render: signing in clears the store just before this screen closes.
  const [mobile] = useState(() => useRegistrationStore.getState().mobile);
  return mobile ? <VerifyForm mobile={mobile} /> : <Redirect href="/sign-in" />;
}

function VerifyForm({ mobile }: { mobile: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const isVerified = useRegistrationStore((state) => state.verificationToken !== null);

  const confirm = async (code: string) => {
    // A code works once. If signing in failed after it was accepted, only that part is repeated.
    const store = useRegistrationStore.getState();
    const token = store.verificationToken ?? (await verifyCode(mobile, code));
    store.setVerificationToken(token);
    try {
      // With an account, the app moves to the home screen by itself: there is a session now.
      if (!(await signIn(token))) router.replace('/details');
    } catch (error) {
      if (errorCode(error) === 'VERIFICATION_EXPIRED') store.setVerificationToken(null);
      throw error;
    }
  };

  return (
    <CodeForm
      mobile={mobile}
      submitLabel={t('verify.submit')}
      sendCode={() => requestCode(mobile)}
      confirm={confirm}
      isVerified={isVerified}
    />
  );
}
