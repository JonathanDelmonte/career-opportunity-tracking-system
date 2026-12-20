"use client";

import { ErrorMessage, type ErrorPageProps } from "@/components/shell/error-message";

export default function AppError(props: ErrorPageProps) {
  return <ErrorMessage {...props} />;
}
