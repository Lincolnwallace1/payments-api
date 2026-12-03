import { PaymentStatus as S } from './PaymentStatus';

// transicoes permitidas: qualquer outra e rejeitada (409 PAYMENT_INVALID_TRANSITION)
const TRANSITIONS: Record<S, readonly S[]> = {
  [S.CREATED]: [S.PROCESSING, S.CANCELLED, S.FAILED],
  // PROCESSING -> CREATED: volta para a fila quando o gateway falha de forma transitoria
  [S.PROCESSING]: [S.PENDING, S.APPROVED, S.DECLINED, S.FAILED, S.CREATED],
  [S.PENDING]: [S.APPROVED, S.DECLINED, S.EXPIRED, S.CANCELLED, S.FAILED],
  [S.APPROVED]: [S.REFUNDED],
  [S.DECLINED]: [],
  [S.FAILED]: [],
  [S.CANCELLED]: [],
  [S.EXPIRED]: [],
  [S.REFUNDED]: [],
};

export const TERMINAL_STATUSES: readonly S[] = (Object.keys(TRANSITIONS) as S[]).filter(
  (s) => TRANSITIONS[s].length === 0,
);

export const canTransition = (from: S, to: S): boolean => TRANSITIONS[from].includes(to);

export const isTerminal = (status: S): boolean => TERMINAL_STATUSES.includes(status);

export const allowedTransitions = (from: S): readonly S[] => TRANSITIONS[from];
