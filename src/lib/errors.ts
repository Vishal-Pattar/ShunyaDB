import type { ErrorDiagnosis, ErrorPayload } from "@/bindings";

export interface UiError {
  code?: ErrorPayload["code"];
  message: string;
  retryable?: boolean;
  diagnosis?: ErrorDiagnosis | null;
}

export function toUiError(err: unknown): UiError {
  if (typeof err === "object" && err !== null && "code" in err && "message" in err) {
    const payload = err as ErrorPayload;
    return {
      code: payload.code,
      message: payload.message,
      retryable: payload.retryable,
      diagnosis: payload.diagnosis ?? null,
    };
  }
  if (err instanceof Error) {
    return { message: err.message };
  }
  if (typeof err === "string") {
    return { message: err };
  }
  return { message: "Unexpected error" };
}

export function formatError(err: unknown): string {
  const uiErr = toUiError(err);
  return uiErr.code ? `${uiErr.code}: ${uiErr.message}` : uiErr.message;
}
