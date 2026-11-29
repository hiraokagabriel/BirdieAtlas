/** Código público do atleta: 6 dígitos, nunca começa com 0. */
export const ATHLETE_CODE_MIN = 100000;
export const ATHLETE_CODE_MAX = 999999;

export const isAthleteCode = (value: string): boolean => /^[1-9]\d{5}$/.test(value);
