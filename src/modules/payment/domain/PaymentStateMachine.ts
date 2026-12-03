import { PaymentStatus as S } from './PaymentStatus';

// transicoes permitidas: qualquer outra e rejeitada (409 PAYMENT_INVALID_TRANSITION)
const TRANSITIONS: Record<S, readonly S[]> = {
  [S.CREATED]: [S.PROCESSING, S.PARKED, S.CANCELLED],
  [S.PROCESSING]: [S.PENDING, S.APPROVED, S.DECLINED, S.FAILED, S.RETRYING, S.PARKED],
  // depois de um envio o gateway pode ter cobrado: aceita o resultado tardio (worker ou webhook)
  [S.RETRYING]: [S.PROCESSING, S.PARKED, S.FAILED, S.CANCELLED, S.PENDING, S.APPROVED, S.DECLINED],
  [S.PARKED]: [S.RETRYING, S.FAILED, S.CANCELLED, S.PENDING, S.APPROVED, S.DECLINED],
  [S.PENDING]: [S.APPROVED, S.DECLINED, S.EXPIRED, S.CANCELLING, S.CANCELLED, S.FAILED],
  // CANCELLING -> PENDING: o gateway recusou o cancelamento (rollback da reserva)
  [S.CANCELLING]: [S.CANCELLED, S.PENDING, S.APPROVED],
  [S.APPROVED]: [S.REFUNDING, S.REFUNDED],
  // REFUNDING -> APPROVED: o gateway recusou o estorno (rollback da reserva)
  [S.REFUNDING]: [S.REFUNDED, S.APPROVED],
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
