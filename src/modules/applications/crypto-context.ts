/** Contexto (AAD) de cada campo criptografado das candidaturas: um valor não serve em outro lugar. */
export const answerContext = (applicationId: string, key: string) => `ApplicationAnswer.answer:${applicationId}:${key}`;
export const emailDraftContext = (applicationId: string) => `Application.emailDraft:${applicationId}`;
export const submissionEmailContext = (applicationId: string) => `ApplicationSubmission.email:${applicationId}`;
export const submissionAnswersContext = (applicationId: string) => `ApplicationSubmission.answers:${applicationId}`;
export const senderSecretContext = (profileId: string) => `EmailSender.secret:${profileId}`;
