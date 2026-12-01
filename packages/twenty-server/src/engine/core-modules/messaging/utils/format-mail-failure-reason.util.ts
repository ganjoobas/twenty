const EMAIL_ADDRESS_PATTERN = /\S+@\S+/g;

// Mail logs never carry addresses: a server's error text may quote one
export const formatMailFailureReason = (error: unknown): string => {
  const { code, name, message } = (error ?? {}) as {
    code?: string;
    name?: string;
    message?: string;
  };

  return `${code ?? name ?? 'Error'}: ${String(message ?? '')}`
    .replace(EMAIL_ADDRESS_PATTERN, '<address>')
    .slice(0, 200);
};
