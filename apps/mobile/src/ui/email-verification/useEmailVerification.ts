import type { EmailVerificationResultDto, EmailVerificationStatusDto } from '@academia/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface EmailVerificationActions {
  status: () => Promise<EmailVerificationStatusDto>;
  request: () => Promise<EmailVerificationStatusDto>;
  confirm: (code: string) => Promise<EmailVerificationResultDto>;
}

interface Update {
  status: EmailVerificationStatusDto;
  result?: EmailVerificationResultDto['result'];
}

export function useEmailVerification(actions: EmailVerificationActions) {
  const [status, setStatus] = useState<EmailVerificationStatusDto>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<'actionError' | 'invalidCode'>();
  const [code, setCode] = useState('');
  const operation = useRef(0);

  const run = useCallback(async (update: () => Promise<Update>) => {
    const id = operation.current + 1;
    operation.current = id;
    setBusy(true);
    setError(undefined);
    try {
      const next = await update();
      if (id !== operation.current) return;
      setStatus(next.status);
      if (next.result === 'invalid-code' && next.status.state !== 'attempts-exhausted') setError('invalidCode');
      else setCode('');
    } catch {
      if (id === operation.current) setError('actionError');
    } finally {
      if (id === operation.current) setBusy(false);
    }
  }, []);

  const load = useCallback(() => run(async () => ({ status: await actions.status() })), [actions, run]);
  useEffect(() => {
    void load();
    return () => { operation.current += 1; };
  }, [load]);

  return {
    status, busy, error, code, setCode, load,
    request: () => run(async () => ({ status: await actions.request() })),
    confirm: () => run(() => actions.confirm(code.trim())),
  };
}
