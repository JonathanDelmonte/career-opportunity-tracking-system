/**
 * Regras de senha compartilhadas entre o servidor e os formulários. Sem dependências nativas,
 * para poder ser importado por componentes de cliente.
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_HINT = `Mínimo de ${PASSWORD_MIN_LENGTH} caracteres, com letras, números ou símbolos. Frases longas são ótimas.`;
