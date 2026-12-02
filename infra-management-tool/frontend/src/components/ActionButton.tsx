import { ButtonHTMLAttributes } from 'react';

interface ActionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  loadingText?: string;
}

export function ActionButton({
  loading = false,
  loadingText,
  disabled,
  children,
  ...rest
}: ActionButtonProps) {
  return (
    <button disabled={Boolean(disabled || loading)} {...rest}>
      {loading && <span className="spinner" aria-hidden="true" />}
      {loading && loadingText ? loadingText : children}
    </button>
  );
}
