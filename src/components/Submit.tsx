'use client';

import { useFormStatus } from 'react-dom';
import type { ReactNode } from 'react';

/** Кнопка отправки формы: блокируется на время выполнения server action (защита от двойного клика). */
export default function Submit({
  children,
  className = 'btn primary block',
  pendingText = 'Подождите…',
  confirm,
  formAction,
}: {
  children: ReactNode;
  className?: string;
  pendingText?: string;
  confirm?: string;
  formAction?: (fd: FormData) => void | Promise<void>;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={className}
      formAction={formAction}
      disabled={pending}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending ? pendingText : children}
    </button>
  );
}