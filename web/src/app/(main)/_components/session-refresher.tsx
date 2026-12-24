'use client';

import { useEffect } from 'react';

import { authClient } from '@/lib/auth-client';

const SessionRefresher = () => {
  useEffect(() => {
    void authClient.getSession();
  }, []);
  return null;
};

export default SessionRefresher;
