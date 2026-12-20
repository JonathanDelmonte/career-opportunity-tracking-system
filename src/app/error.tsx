"use client";

import { ErrorMessage, type ErrorPageProps } from "@/components/shell/error-message";

/** Também vale para falhas no menu, que fica fora do alcance do `error.tsx` das páginas. */
export default function RootError(props: ErrorPageProps) {
  return <ErrorMessage {...props} isFullPage />;
}
